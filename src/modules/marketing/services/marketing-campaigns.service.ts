import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Domain } from '@modules/domains/entities/domain.entity';
import { CreateMarketingCampaignDto } from '../dto/create-marketing-campaign.dto';
import { MarketingAudienceFilterDto } from '../dto/marketing-audience-filter.dto';
import {
  MarketingCampaign,
  MarketingCampaignStatus,
} from '../entities/marketing-campaign.entity';
import { MarketingCampaignRecipient } from '../entities/marketing-campaign-recipient.entity';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingTemplate, MarketingTemplateStatus } from '../entities/marketing-template.entity';
import { MarketingTemplateVersion } from '../entities/marketing-template-version.entity';

export const ELIGIBLE_MARKETING_PERMISSIONS: ReadonlyArray<MarketingConsentState> = [
  MarketingConsentState.CONSENTED,
  MarketingConsentState.EXISTING_CUSTOMER_BASIS,
];

export const OPTED_OUT_MARKETING_PERMISSIONS: ReadonlyArray<MarketingConsentState> = [
  MarketingConsentState.UNSUBSCRIBED,
  MarketingConsentState.OBJECTED,
];

interface CampaignStoreScope {
  domainId: number | null;
  shopDomain: string | null;
}

@Injectable()
export class MarketingCampaignsService {
  constructor(
    @InjectRepository(MarketingCampaign)
    private readonly campaignRepository: Repository<MarketingCampaign>,
    @InjectRepository(MarketingCampaignRecipient)
    private readonly recipientRepository: Repository<MarketingCampaignRecipient>,
    @InjectRepository(MarketingTemplate)
    private readonly templateRepository: Repository<MarketingTemplate>,
    @InjectRepository(MarketingTemplateVersion)
    private readonly versionRepository: Repository<MarketingTemplateVersion>,
    private readonly dataSource: DataSource,
    @Optional()
    @InjectRepository(Domain)
    private readonly domainRepository?: Repository<Domain>,
  ) {}

  findAll(): Promise<MarketingCampaign[]> {
    return this.campaignRepository.find({
      relations: ['template', 'templateVersion'],
      order: { updatedAt: 'DESC' },
    });
  }

  async findOne(id: number): Promise<MarketingCampaign> {
    const campaign = await this.campaignRepository.findOne({
      where: { id },
      relations: ['template', 'templateVersion'],
    });
    if (!campaign) throw new NotFoundException(`Marketing campaign ${id} not found`);
    return campaign;
  }

  async create(
    dto: CreateMarketingCampaignDto,
    createdBy: string,
  ): Promise<MarketingCampaign> {
    const template = await this.templateRepository.findOne({
      where: { id: dto.templateId },
    });
    if (
      !template
      || template.status !== MarketingTemplateStatus.ACTIVE
      || template.currentVersion < 1
    ) {
      throw new ConflictException('Campaigns require an active published template.');
    }

    const version = await this.versionRepository.findOne({
      where: { templateId: template.id, version: template.currentVersion },
    });
    if (!version) {
      throw new ConflictException('Published template version could not be resolved.');
    }

    const requestedDomainId = dto.domainId ?? template.domainId ?? null;
    let resolvedDomainId: number | null = null;
    let resolvedShopDomain: string | null = null;
    if (requestedDomainId) {
      if (this.domainRepository) {
        const domain = await this.domainRepository.findOne({
          where: { id: Number(requestedDomainId), is_active: true },
        });
        if (!domain) {
          throw new BadRequestException('Selected store domain is invalid or inactive.');
        }
        resolvedDomainId = Number(domain.id);
        resolvedShopDomain = domain.domain_name.trim().toLowerCase();
      } else {
        resolvedDomainId = Number(requestedDomainId);
      }
    }

    const campaign = await this.campaignRepository.save(this.campaignRepository.create({
      name: dto.name.trim(),
      status: MarketingCampaignStatus.DRAFT,
      domainId: resolvedDomainId,
      shopDomain: resolvedShopDomain,
      templateId: template.id,
      templateVersionId: version.id,
      templateChecksum: version.checksum,
      audienceFilter: null,
      createdBy: createdBy.trim().toLowerCase(),
    }));
    return this.findOne(campaign.id);
  }

  async preview(id: number, filter: MarketingAudienceFilterDto) {
    const campaign = await this.findOne(id);
    const store = await this.resolveCampaignStore(campaign, filter);
    const consentSql = this.buildConsentJoinSql(store.shopDomain, 'e.id');
    const { clause, parameters } = this.buildAudienceWhere(filter, false, store, consentSql.permissionExpr);
    const rows = await this.dataSource.query(`
      SELECT
        e.sendEligibility AS eligibility,
        ${consentSql.permissionExpr} AS permission,
        COUNT(*) AS count
      FROM emails e
      ${consentSql.joins}
      ${clause}
      GROUP BY e.sendEligibility, ${consentSql.permissionExpr}
    `, [...consentSql.joinParams, ...parameters]);
    return this.buildPreviewResult(rows, filter, store);
  }

  async snapshot(id: number, filter: MarketingAudienceFilterDto) {
    const result = await this.dataSource.transaction(async (manager) => {
      const campaignRepository = manager.getRepository(MarketingCampaign);
      const campaign = await campaignRepository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!campaign) throw new NotFoundException(`Marketing campaign ${id} not found`);
      if (campaign.snapshotAt) {
        throw new ConflictException('Audience snapshot already exists for this campaign.');
      }

      const store = await this.resolveCampaignStore(campaign, filter, manager);
      const normalizedFilter = this.normalizeFilter(filter, store);
      const consentSql = this.buildConsentJoinSql(store.shopDomain, 'e.id');
      const { clause, parameters } = this.buildAudienceWhere(filter, true, store, consentSql.permissionExpr);
      const limit = normalizedFilter.limit;

      await manager.query(`
        INSERT INTO marketing_campaign_recipients (
          campaignId, emailId, recipientEmail, customerId, emailDomain,
          acquisitionSource, verificationStatus, qualityScore,
          sendEligibilityAtSnapshot, doNotSendReasonAtSnapshot,
          lastValidationSource, lastValidationAt,
          marketingPermissionAtSnapshot, marketingPermissionSource,
          marketingPermissionBasis, marketingPermissionAt, status,
          currentSuppressionReason, idempotencyKey, snapshotAt
        )
        SELECT
          ?, e.id, e.email, e.customer_id, e.email_domain,
          e.acquisitionSource, e.verificationStatus, e.qualityScore,
          e.sendEligibility, e.doNotSendReason,
          e.lastValidationSource, e.lastValidationAt,
          ${consentSql.permissionExpr}, ${consentSql.sourceExpr},
          ${consentSql.basisExpr}, ${consentSql.atExpr}, 'eligible',
          NULL, SHA2(CONCAT(?, ':', e.id, ':', ?), 256), UTC_TIMESTAMP()
        FROM emails e
        ${consentSql.joins}
        ${clause}
        ORDER BY e.id
        LIMIT ?
      `, [
        campaign.id,
        campaign.id,
        campaign.templateVersionId,
        ...consentSql.joinParams,
        ...parameters,
        limit,
      ]);

      const [snapshotCountRow] = await manager.query(
        'SELECT COUNT(*) AS count FROM marketing_campaign_recipients WHERE campaignId = ?',
        [campaign.id],
      );
      const preview = await this.previewWithManager(manager, filter, store);
      if (store.domainId && !campaign.domainId) campaign.domainId = store.domainId;
      if (store.shopDomain && !campaign.shopDomain) campaign.shopDomain = store.shopDomain;
      campaign.audienceFilter = normalizedFilter;
      campaign.snapshotAt = new Date();
      campaign.snapshotCount = Number(snapshotCountRow.count);
      campaign.snapshotExcludedCount = preview.excluded;
      campaign.status = MarketingCampaignStatus.READY;
      campaign.revision += 1;
      await campaignRepository.save(campaign);

      return {
        campaignId: campaign.id,
        preview,
        snapshotCount: campaign.snapshotCount,
      };
    });

    return {
      campaign: await this.findOne(result.campaignId),
      preview: result.preview,
      snapshotCount: result.snapshotCount,
    };
  }

  async recipients(id: number, page = 1, limit = 50) {
    await this.findOne(id);
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const [rows, total] = await this.recipientRepository.findAndCount({
      where: { campaignId: id },
      order: { id: 'ASC' },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });
    return { rows, total, page: safePage, limit: safeLimit };
  }

  private isConsentGateRequired(): boolean {
    return process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT === 'true';
  }

  async dryRun(id: number) {
    const requireConsentGate = this.isConsentGateRequired();
    return this.dataSource.transaction(async (manager) => {
      const campaignRepository = manager.getRepository(MarketingCampaign);
      const campaign = await campaignRepository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!campaign) throw new NotFoundException(`Marketing campaign ${id} not found`);
      if (!campaign.snapshotAt) {
        throw new ConflictException('Create an audience snapshot before dry-run.');
      }

      const store = await this.resolveCampaignStore(campaign, undefined, manager);
      const consentSql = this.buildConsentJoinSql(store.shopDomain, 'recipient.emailId');
      const permissionSuppressionCondition = requireConsentGate
        ? `${consentSql.permissionExpr} NOT IN ('consented', 'existing_customer_basis')`
        : `${consentSql.permissionExpr} IN ('unsubscribed', 'objected')`;
      const permissionAllowCondition = requireConsentGate
        ? `AND ${consentSql.permissionExpr} IN ('consented', 'existing_customer_basis')`
        : `AND ${consentSql.permissionExpr} NOT IN ('unsubscribed', 'objected')`;

      await manager.query(`
        UPDATE marketing_campaign_recipients recipient
        LEFT JOIN emails email ON email.id = recipient.emailId
        ${consentSql.joins}
        SET recipient.status = 'suppressed',
            recipient.currentSuppressionReason = CASE
              WHEN email.id IS NULL THEN 'email_removed_after_snapshot'
              WHEN email.sendEligibility <> 'safe_to_send' THEN COALESCE(email.doNotSendReason, CONCAT('eligibility_', email.sendEligibility))
              ELSE CONCAT('permission_', ${consentSql.permissionExpr})
            END
        WHERE recipient.campaignId = ?
          AND recipient.status IN ('eligible', 'simulated')
          AND (
            email.id IS NULL
            OR email.sendEligibility <> 'safe_to_send'
            OR ${permissionSuppressionCondition}
          )
      `, [...consentSql.joinParams, campaign.id]);

      const insertResult = await manager.query(`
        INSERT IGNORE INTO marketing_delivery_attempts (
          campaignId, recipientId, provider, status, idempotencyKey, metadata, createdAt
        )
        SELECT
          recipient.campaignId, recipient.id, 'noop', 'simulated',
          SHA2(CONCAT('dry-run:', recipient.campaignId, ':', recipient.id, ':', ?), 256),
          JSON_OBJECT('delivered', false, 'templateChecksum', ?, 'shopDomain', ?), UTC_TIMESTAMP()
        FROM marketing_campaign_recipients recipient
        INNER JOIN emails email ON email.id = recipient.emailId
        ${consentSql.joins}
        WHERE recipient.campaignId = ?
          AND recipient.status = 'eligible'
          AND email.sendEligibility = 'safe_to_send'
          ${permissionAllowCondition}
      `, [
        campaign.templateVersionId,
        campaign.templateChecksum,
        store.shopDomain,
        ...consentSql.joinParams,
        campaign.id,
      ]);

      await manager.query(`
        UPDATE marketing_campaign_recipients recipient
        INNER JOIN emails email ON email.id = recipient.emailId
        ${consentSql.joins}
        SET recipient.status = 'simulated', recipient.currentSuppressionReason = NULL
        WHERE recipient.campaignId = ?
          AND recipient.status = 'eligible'
          AND email.sendEligibility = 'safe_to_send'
          ${permissionAllowCondition}
      `, [...consentSql.joinParams, campaign.id]);

      const statusRows = await manager.query(`
        SELECT status, COUNT(*) AS count
        FROM marketing_campaign_recipients
        WHERE campaignId = ?
        GROUP BY status
      `, [campaign.id]);
      const counts: Record<string, number> = {
        eligible: 0,
        simulated: 0,
        suppressed: 0,
      };
      for (const row of statusRows) {
        if (row.status in counts) counts[row.status] = Number(row.count);
      }

      campaign.dryRunAt = new Date();
      campaign.dryRunEligibleCount = counts.simulated;
      campaign.dryRunSuppressedCount = counts.suppressed;
      campaign.revision += 1;
      await campaignRepository.save(campaign);

      return {
        provider: 'noop',
        delivered: 0,
        attemptedNow: Number(insertResult.affectedRows || 0),
        ...counts,
      };
    });
  }

  private async resolveCampaignStore(
    campaign: MarketingCampaign | null,
    filter?: MarketingAudienceFilterDto,
    manager?: EntityManager,
  ): Promise<CampaignStoreScope> {
    const filterShop = filter?.shopDomain?.trim().toLowerCase() || null;
    const campaignShop = campaign?.shopDomain?.trim().toLowerCase() || null;
    const rawDomainId = filter?.domainId ?? campaign?.domainId ?? null;
    const rawShop = filterShop || campaignShop || null;

    const domainRepo = manager
      ? (typeof manager.getRepository === 'function' ? manager.getRepository(Domain) : undefined)
      : this.domainRepository;

    if (domainRepo?.findOne && (rawDomainId || rawShop)) {
      const domain = rawDomainId
        ? await domainRepo.findOne({ where: { id: Number(rawDomainId) } })
        : await domainRepo.findOne({ where: { domain_name: rawShop } });
      if (domain) {
        return {
          domainId: Number(domain.id),
          shopDomain: domain.domain_name.trim().toLowerCase(),
        };
      }
    }

    return {
      domainId: rawDomainId ? Number(rawDomainId) : null,
      shopDomain: rawShop,
    };
  }

  private buildConsentJoinSql(shopDomain: string | null, emailIdColumn = 'e.id') {
    const normalizedShop = shopDomain && shopDomain !== 'global'
      ? shopDomain.trim().toLowerCase()
      : null;

    if (normalizedShop) {
      return {
        joins: `
          LEFT JOIN marketing_consent_states shop_consent
            ON shop_consent.emailId = ${emailIdColumn} AND shop_consent.shopDomain = ?
          LEFT JOIN marketing_consent_states global_consent
            ON global_consent.emailId = ${emailIdColumn} AND global_consent.shopDomain = 'global'
        `,
        joinParams: [normalizedShop],
        permissionExpr: "CASE WHEN global_consent.state IN ('unsubscribed', 'objected') THEN global_consent.state ELSE COALESCE(shop_consent.state, 'unknown') END",
        sourceExpr: "CASE WHEN global_consent.state IN ('unsubscribed', 'objected') THEN global_consent.source ELSE shop_consent.source END",
        basisExpr: "CASE WHEN global_consent.state IN ('unsubscribed', 'objected') THEN global_consent.legalBasis ELSE shop_consent.legalBasis END",
        atExpr: "CASE WHEN global_consent.state IN ('unsubscribed', 'objected') THEN global_consent.evidenceAt ELSE shop_consent.evidenceAt END",
      };
    }

    return {
      joins: `
        LEFT JOIN marketing_consent_states global_consent
          ON global_consent.emailId = ${emailIdColumn} AND global_consent.shopDomain = 'global'
      `,
      joinParams: [] as unknown[],
      permissionExpr: "COALESCE(global_consent.state, 'unknown')",
      sourceExpr: 'global_consent.source',
      basisExpr: 'global_consent.legalBasis',
      atExpr: 'global_consent.evidenceAt',
    };
  }

  private buildAudienceWhere(
    filter: MarketingAudienceFilterDto,
    eligibleOnly = false,
    store: CampaignStoreScope = { domainId: null, shopDomain: null },
    permissionExpr = "COALESCE(consent.state, 'unknown')",
  ): { clause: string; parameters: unknown[] } {
    const conditions: string[] = [];
    const parameters: unknown[] = [];
    const requireConsentGate = this.isConsentGateRequired();
    const effectiveDomainId = store.domainId ?? (filter.domainId ? Number(filter.domainId) : null);

    if (eligibleOnly) {
      if (
        filter.marketingPermission
        && OPTED_OUT_MARKETING_PERMISSIONS.includes(filter.marketingPermission)
      ) {
        throw new BadRequestException(
          'Opted-out recipients (unsubscribed or objected) cannot be snapshotted for sending.',
        );
      }
      if (
        requireConsentGate
        && filter.marketingPermission
        && !ELIGIBLE_MARKETING_PERMISSIONS.includes(filter.marketingPermission)
      ) {
        throw new BadRequestException(
          'Campaign snapshots require an eligible marketing permission (consented or existing_customer_basis).',
        );
      }
      conditions.push("e.sendEligibility = 'safe_to_send'");
      conditions.push(`${permissionExpr} NOT IN ('unsubscribed', 'objected')`);
      if (requireConsentGate) {
        conditions.push(`${permissionExpr} IN ('consented', 'existing_customer_basis')`);
      }
    }
    if (effectiveDomainId) {
      conditions.push(
        '(EXISTS (SELECT 1 FROM customer_domains cd WHERE cd.customer_id = e.customer_id AND cd.domain_id = ?) OR EXISTS (SELECT 1 FROM customers c WHERE c.id = e.customer_id AND c.primary_domain_id = ?))',
      );
      parameters.push(effectiveDomainId, effectiveDomainId);
    }
    if (filter.emailDomain?.trim()) {
      conditions.push('e.email_domain = ?');
      parameters.push(filter.emailDomain.trim().toLowerCase());
    }
    if (filter.acquisitionSource?.trim()) {
      conditions.push('e.acquisitionSource = ?');
      parameters.push(filter.acquisitionSource.trim());
    }
    if (filter.minQualityScore !== undefined) {
      conditions.push('e.qualityScore >= ?');
      parameters.push(filter.minQualityScore);
    }
    if (filter.customerOnly || effectiveDomainId) conditions.push('e.customer_id IS NOT NULL');
    if (filter.marketingPermission) {
      conditions.push(`${permissionExpr} = ?`);
      parameters.push(filter.marketingPermission);
    }

    return {
      clause: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
      parameters,
    };
  }

  private normalizeFilter(
    filter: MarketingAudienceFilterDto,
    store: CampaignStoreScope = { domainId: null, shopDomain: null },
  ) {
    return {
      domainId: store.domainId ?? (filter.domainId ? Number(filter.domainId) : null),
      shopDomain: store.shopDomain || filter.shopDomain?.trim().toLowerCase() || null,
      emailDomain: filter.emailDomain?.trim().toLowerCase() || null,
      acquisitionSource: filter.acquisitionSource?.trim() || null,
      minQualityScore: filter.minQualityScore ?? 0,
      customerOnly: Boolean(filter.customerOnly || store.domainId || filter.domainId),
      marketingPermission: filter.marketingPermission || null,
      limit: filter.limit || 1000,
    };
  }

  private async previewWithManager(
    manager: EntityManager,
    filter: MarketingAudienceFilterDto,
    store: CampaignStoreScope = { domainId: null, shopDomain: null },
  ) {
    const consentSql = this.buildConsentJoinSql(store.shopDomain, 'e.id');
    const { clause, parameters } = this.buildAudienceWhere(filter, false, store, consentSql.permissionExpr);
    const rows = await manager.query(`
      SELECT
        e.sendEligibility AS eligibility,
        ${consentSql.permissionExpr} AS permission,
        COUNT(*) AS count
      FROM emails e
      ${consentSql.joins}
      ${clause}
      GROUP BY e.sendEligibility, ${consentSql.permissionExpr}
    `, [...consentSql.joinParams, ...parameters]);
    return this.buildPreviewResult(rows, filter, store);
  }

  private buildPreviewResult(
    rows: Array<{ eligibility: string; permission: string; count: string | number }>,
    filter: MarketingAudienceFilterDto,
    store: CampaignStoreScope = { domainId: null, shopDomain: null },
  ) {
    const byEligibility: Record<string, number> = {
      safe_to_send: 0,
      review: 0,
      pending: 0,
      do_not_send: 0,
    };
    const byPermission: Record<string, number> = {};
    const requireConsentGate = this.isConsentGateRequired();
    let consentedEligible = 0;
    let optOutClearSafe = 0;
    for (const row of rows) {
      const count = Number(row.count);
      if (row.eligibility in byEligibility) byEligibility[row.eligibility] += count;
      byPermission[row.permission] = (byPermission[row.permission] || 0) + count;
      const isOptedOut = OPTED_OUT_MARKETING_PERMISSIONS.includes(
        row.permission as MarketingConsentState,
      );
      if (row.eligibility === 'safe_to_send' && !isOptedOut) {
        optOutClearSafe += count;
        if (ELIGIBLE_MARKETING_PERMISSIONS.includes(row.permission as MarketingConsentState)) {
          consentedEligible += count;
        }
      }
    }
    const eligible = requireConsentGate ? consentedEligible : optOutClearSafe;
    const total = Object.values(byEligibility).reduce((sum, count) => sum + count, 0);
    const limit = filter.limit || 1000;
    return {
      filter: this.normalizeFilter(filter, store),
      total,
      eligible,
      technicallySafe: byEligibility.safe_to_send,
      excluded: total - eligible,
      snapshotSize: Math.min(eligible, limit),
      byEligibility,
      byPermission,
      permissionMarked: total - (byPermission.unknown || 0),
    };
  }
}
