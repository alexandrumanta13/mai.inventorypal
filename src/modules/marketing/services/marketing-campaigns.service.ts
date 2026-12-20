import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Domain } from '@modules/domains/entities/domain.entity';
import { CreateMarketingCampaignDto } from '../dto/create-marketing-campaign.dto';
import { MarketingAudienceFilterDto } from '../dto/marketing-audience-filter.dto';
import { UpdateMarketingCampaignDto } from '../dto/update-marketing-campaign.dto';
import {
  MarketingCampaign,
  MarketingCampaignStatus,
} from '../entities/marketing-campaign.entity';
import { MarketingCampaignRecipient } from '../entities/marketing-campaign-recipient.entity';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingSegment } from '../entities/marketing-segment.entity';
import { MarketingTemplate, MarketingTemplateStatus } from '../entities/marketing-template.entity';
import { MarketingTemplateVersion } from '../entities/marketing-template-version.entity';
import {
  AudienceCrmAliases,
  buildCrmOrderMetricExpressions,
  buildRecentRealDeliveryPredicate,
  buildSavedSegmentPredicate,
  buildSingleConditionPredicate,
  CAMPAIGN_RECENCY_ORDERING,
  detectRiskySegmentName,
} from './marketing-audience-sql.helper';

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

interface ResolvedCampaignSegments {
  included: MarketingSegment[];
  excluded: MarketingSegment[];
  riskyIncluded: Array<{ segmentId: number; name: string; sourceLabel: string | null }>;
}

export interface SegmentBreakdownItem {
  segmentId: number;
  name: string;
  total: number;
  unique: number;
  isRiskyName: boolean;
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
    @Optional()
    @InjectRepository(MarketingSegment)
    private readonly segmentRepository?: Repository<MarketingSegment>,
  ) {}

  findAll(): Promise<MarketingCampaign[]> {
    if (typeof this.campaignRepository.createQueryBuilder === 'function') {
      return this.campaignRepository
        .createQueryBuilder('campaign')
        .leftJoin('campaign.template', 'template')
        .addSelect([
          'template.id',
          'template.name',
          'template.description',
          'template.status',
          'template.domainId',
          'template.subject',
          'template.preheader',
          'template.currentVersion',
          'template.revision',
          'template.createdAt',
          'template.updatedAt',
        ])
        .leftJoin('campaign.templateVersion', 'templateVersion')
        .addSelect([
          'templateVersion.id',
          'templateVersion.templateId',
          'templateVersion.version',
          'templateVersion.subject',
          'templateVersion.preheader',
          'templateVersion.mjmlSource',
          'templateVersion.checksum',
          'templateVersion.createdAt',
        ])
        .orderBy('campaign.updatedAt', 'DESC')
        .getMany();
    }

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
    const { template, version } = await this.resolveActiveTemplateAndVersion(dto.templateId);
    const requestedDomainId =
      dto.domainId ?? dto.audienceFilter?.domainId ?? template.domainId ?? null;
    const resolvedStore = await this.validateAndResolveDomain(requestedDomainId);
    const actor = createdBy.trim().toLowerCase();

    let normalizedAudience: Record<string, unknown> | null = null;
    if (dto.audienceFilter) {
      await this.resolveSegments(dto.audienceFilter);
      normalizedAudience = this.normalizeFilter(dto.audienceFilter, resolvedStore);
    }

    const confirmedRisky =
      dto.confirmRiskySegments === true || dto.audienceFilter?.confirmRiskySegments === true;

    const campaign = await this.campaignRepository.save(this.campaignRepository.create({
      name: dto.name.trim(),
      status: MarketingCampaignStatus.DRAFT,
      domainId: resolvedStore.domainId,
      shopDomain: resolvedStore.shopDomain,
      templateId: template.id,
      templateVersionId: version.id,
      templateChecksum: version.checksum,
      audienceFilter: normalizedAudience,
      snapshotSummary: null,
      riskySegmentsConfirmedBy: confirmedRisky ? actor : null,
      riskySegmentsConfirmedAt: confirmedRisky ? new Date() : null,
      createdBy: actor,
    }));
    return this.findOne(campaign.id);
  }

  async updateDraft(
    id: number,
    dto: UpdateMarketingCampaignDto,
    actorEmail = 'system',
  ): Promise<MarketingCampaign> {
    const campaign = await this.campaignRepository.findOne({ where: { id } });
    if (!campaign) throw new NotFoundException(`Marketing campaign ${id} not found`);
    if (campaign.snapshotAt) {
      throw new ConflictException(
        'Audience snapshot already exists; draft settings can no longer be modified.',
      );
    }
    if (Number(dto.revision) !== Number(campaign.revision)) {
      throw new ConflictException(
        'Campaign revision mismatch. Reload the campaign and try again.',
      );
    }

    if (dto.name !== undefined) {
      campaign.name = dto.name.trim();
    }

    if (dto.templateId !== undefined && Number(dto.templateId) !== Number(campaign.templateId)) {
      const { template, version } = await this.resolveActiveTemplateAndVersion(dto.templateId);
      campaign.templateId = template.id;
      campaign.templateVersionId = version.id;
      campaign.templateChecksum = version.checksum;
      if (dto.domainId === undefined && template.domainId && !campaign.domainId) {
        const templateStore = await this.validateAndResolveDomain(template.domainId);
        campaign.domainId = templateStore.domainId;
        campaign.shopDomain = templateStore.shopDomain;
      }
    }

    if (dto.domainId !== undefined) {
      const store = await this.validateAndResolveDomain(dto.domainId);
      campaign.domainId = store.domainId;
      campaign.shopDomain = store.shopDomain;
    }

    if (dto.audienceFilter !== undefined) {
      if (dto.audienceFilter === null) {
        campaign.audienceFilter = null;
      } else {
        const store = await this.resolveCampaignStore(campaign, dto.audienceFilter);
        await this.resolveSegments(dto.audienceFilter);
        if (store.domainId && dto.domainId === undefined && dto.audienceFilter.domainId) {
          const validated = await this.validateAndResolveDomain(store.domainId);
          campaign.domainId = validated.domainId;
          campaign.shopDomain = validated.shopDomain;
        }
        campaign.audienceFilter = this.normalizeFilter(dto.audienceFilter, store);
      }
    }

    if (dto.confirmRiskySegments === true || dto.audienceFilter?.confirmRiskySegments === true) {
      campaign.riskySegmentsConfirmedBy = actorEmail.trim().toLowerCase();
      campaign.riskySegmentsConfirmedAt = new Date();
    } else if (dto.confirmRiskySegments === false) {
      campaign.riskySegmentsConfirmedBy = null;
      campaign.riskySegmentsConfirmedAt = null;
    }

    campaign.revision += 1;
    await this.campaignRepository.save(campaign);
    return this.findOne(campaign.id);
  }

  async preview(id: number, filter: MarketingAudienceFilterDto) {
    const campaign = await this.findOne(id);
    const store = await this.resolveCampaignStore(campaign, filter);
    return this.executePreviewQuery(this.dataSource, filter, store);
  }

  async snapshot(
    id: number,
    filter: MarketingAudienceFilterDto,
    actorEmail = 'system',
  ) {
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
      const segments = await this.resolveSegments(filter, manager);
      if (segments.riskyIncluded.length > 0) {
        const confirmed = Boolean(
          filter.confirmRiskySegments || campaign.riskySegmentsConfirmedAt,
        );
        if (!confirmed) {
          const names = segments.riskyIncluded.map((s) => `"${s.name}"`).join(', ');
          throw new ConflictException(
            `Included segments (${names}) suggest opted-out or bounced contacts. Remove them or confirm explicitly with confirmRiskySegments=true.`,
          );
        }
        if (filter.confirmRiskySegments) {
          campaign.riskySegmentsConfirmedBy = actorEmail.trim().toLowerCase();
          campaign.riskySegmentsConfirmedAt = new Date();
        }
      }

      const normalizedFilter = this.normalizeFilter(filter, store);
      const crmSql = this.buildCrmJoinSql(store, true);
      const consentSql = this.buildConsentJoinSql(store.shopDomain, 'e.id');
      const { clause, parameters } = this.buildAudienceWhere(
        filter,
        true,
        store,
        consentSql.permissionExpr,
        segments,
      );
      const limit = normalizedFilter.limit;
      const orderBySql = this.buildRecencyOrderBySql(store);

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
        ${crmSql.joins}
        ${consentSql.joins}
        ${clause}
        ORDER BY ${orderBySql}
        LIMIT ?
      `, [
        campaign.id,
        campaign.id,
        campaign.templateVersionId,
        ...crmSql.joinParams,
        ...consentSql.joinParams,
        ...parameters,
        limit,
      ]);

      const [snapshotCountRow] = await manager.query(
        'SELECT COUNT(*) AS count FROM marketing_campaign_recipients WHERE campaignId = ?',
        [campaign.id],
      );
      const preview = await this.executePreviewQuery(manager, filter, store, segments);
      const snapshotCount = Number(snapshotCountRow.count);

      if (store.domainId && !campaign.domainId) campaign.domainId = store.domainId;
      if (store.shopDomain && !campaign.shopDomain) campaign.shopDomain = store.shopDomain;
      campaign.audienceFilter = normalizedFilter;
      campaign.snapshotAt = new Date();
      campaign.snapshotCount = snapshotCount;
      campaign.snapshotExcludedCount = preview.excluded;
      campaign.snapshotSummary = {
        ordering: CAMPAIGN_RECENCY_ORDERING,
        total: preview.total,
        technicallySafe: preview.technicallySafe,
        eligible: preview.eligible,
        snapshotSize: snapshotCount,
        byEligibility: preview.byEligibility,
        byPermission: preview.byPermission,
        withoutPermissionCount: preview.withoutPermissionCount,
        skippedRecentEmailCount: preview.skippedRecentEmailCount,
        excludedBySegmentsCount: preview.excludedBySegmentsCount,
        overLimitCount: Math.max(0, preview.eligible - snapshotCount),
        segmentBreakdown: preview.segmentBreakdown,
        riskySegments: preview.riskySegments,
      };
      campaign.status = MarketingCampaignStatus.READY;
      campaign.revision += 1;
      await campaignRepository.save(campaign);

      return {
        campaignId: campaign.id,
        preview,
        snapshotCount,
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

      const skipDays = Number((campaign.audienceFilter as any)?.skipEmailedWithinDays || 0);
      const recentDelivery = skipDays > 0
        ? buildRecentRealDeliveryPredicate('recipient.emailId', skipDays)
        : null;
      const recentSuppressCaseSql = recentDelivery
        ? `WHEN ${recentDelivery.sql} THEN 'skipped_recent_email'`
        : '';
      const recentSuppressOrSql = recentDelivery
        ? `OR ${recentDelivery.sql}`
        : '';
      const recentAllowAndSql = recentDelivery
        ? `AND NOT ${recentDelivery.sql}`
        : '';

      await manager.query(`
        UPDATE marketing_campaign_recipients recipient
        LEFT JOIN emails email ON email.id = recipient.emailId
        ${consentSql.joins}
        SET recipient.status = 'suppressed',
            recipient.currentSuppressionReason = CASE
              WHEN email.id IS NULL THEN 'email_removed_after_snapshot'
              WHEN email.sendEligibility <> 'safe_to_send' THEN COALESCE(email.doNotSendReason, CONCAT('eligibility_', email.sendEligibility))
              WHEN ${permissionSuppressionCondition} THEN CONCAT('permission_', ${consentSql.permissionExpr})
              ${recentSuppressCaseSql}
              ELSE 'suppressed_before_delivery'
            END
        WHERE recipient.campaignId = ?
          AND recipient.status IN ('eligible', 'simulated')
          AND (
            email.id IS NULL
            OR email.sendEligibility <> 'safe_to_send'
            OR ${permissionSuppressionCondition}
            ${recentSuppressOrSql}
          )
      `, [
        ...consentSql.joinParams,
        ...(recentDelivery ? recentDelivery.params : []),
        campaign.id,
        ...(recentDelivery ? recentDelivery.params : []),
      ]);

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
          ${recentAllowAndSql}
      `, [
        campaign.templateVersionId,
        campaign.templateChecksum,
        store.shopDomain,
        ...consentSql.joinParams,
        campaign.id,
        ...(recentDelivery ? recentDelivery.params : []),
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
          ${recentAllowAndSql}
      `, [
        ...consentSql.joinParams,
        campaign.id,
        ...(recentDelivery ? recentDelivery.params : []),
      ]);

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

  private async resolveActiveTemplateAndVersion(templateId: number): Promise<{
    template: MarketingTemplate;
    version: MarketingTemplateVersion;
  }> {
    const template = await this.templateRepository.findOne({
      where: { id: Number(templateId) },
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
    return { template, version };
  }

  private async validateAndResolveDomain(
    requestedDomainId?: number | null,
  ): Promise<CampaignStoreScope> {
    if (!requestedDomainId) {
      return { domainId: null, shopDomain: null };
    }
    if (this.domainRepository?.findOne) {
      const domain = await this.domainRepository.findOne({
        where: { id: Number(requestedDomainId), is_active: true },
      });
      if (!domain) {
        throw new BadRequestException('Selected store domain is invalid or inactive.');
      }
      return {
        domainId: Number(domain.id),
        shopDomain: domain.domain_name.trim().toLowerCase(),
      };
    }
    return {
      domainId: Number(requestedDomainId),
      shopDomain: null,
    };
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

  private async resolveSegments(
    filter: MarketingAudienceFilterDto,
    manager?: EntityManager,
  ): Promise<ResolvedCampaignSegments> {
    const includeIds = Array.from(
      new Set((filter?.includeSegmentIds || []).map(Number).filter((n) => n > 0)),
    );
    const excludeIds = Array.from(
      new Set((filter?.excludeSegmentIds || []).map(Number).filter((n) => n > 0)),
    );
    const allIds = Array.from(new Set([...includeIds, ...excludeIds]));
    if (!allIds.length) {
      return { included: [], excluded: [], riskyIncluded: [] };
    }

    const segRepo = manager
      ? (typeof manager.getRepository === 'function' ? manager.getRepository(MarketingSegment) : undefined)
      : this.segmentRepository;
    if (!segRepo?.find) {
      throw new BadRequestException('Saved segments repository is not available.');
    }

    const loaded = await segRepo.find({ where: { id: In(allIds) } });
    const byId = new Map<number, MarketingSegment>(loaded.map((seg) => [Number(seg.id), seg]));
    const missing = allIds.filter((segId) => !byId.has(segId));
    if (missing.length) {
      throw new BadRequestException(`Marketing segments not found: ${missing.join(', ')}`);
    }

    const included = includeIds.map((segId) => byId.get(segId)!);
    const excluded = excludeIds.map((segId) => byId.get(segId)!);
    const riskyIncluded = included
      .filter((seg) => seg.isRiskyName || detectRiskySegmentName(seg.name, seg.sourceLabel))
      .map((seg) => ({
        segmentId: Number(seg.id),
        name: seg.name,
        sourceLabel: seg.sourceLabel || null,
      }));

    return { included, excluded, riskyIncluded };
  }

  private buildCrmJoinSql(store: CampaignStoreScope, includeEngagementOrderJoin = false) {
    const joins: string[] = ['LEFT JOIN customers cust ON cust.id = e.customer_id'];
    const joinParams: unknown[] = [];

    if (store.domainId) {
      joins.push(
        'LEFT JOIN customer_domains store_cd ON store_cd.customer_id = e.customer_id AND store_cd.domain_id = ?',
      );
      joinParams.push(store.domainId);
    }

    if (includeEngagementOrderJoin) {
      joins.push(`
        LEFT JOIN (
          SELECT emailId, DATE(MAX(occurredAt)) AS last_engaged_date
          FROM marketing_events
          WHERE emailId IS NOT NULL AND eventType IN ('open', 'click')
          GROUP BY emailId
        ) eng ON eng.emailId = e.id
      `);
    }

    return {
      joins: joins.join('\n'),
      joinParams,
    };
  }

  private buildRecencyOrderBySql(store: CampaignStoreScope): string {
    const lastOrderExpr = store.domainId ? 'store_cd.last_order_date' : 'cust.last_order_date';
    const orderCountExpr = store.domainId ? 'store_cd.order_count' : 'cust.total_orders';
    return [
      `GREATEST(COALESCE(${lastOrderExpr}, '1970-01-01'), COALESCE(eng.last_engaged_date, '1970-01-01')) DESC`,
      `COALESCE(${orderCountExpr}, 0) DESC`,
      'COALESCE(e.qualityScore, 0) DESC',
      'e.id DESC',
    ].join(', ');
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
    segments: ResolvedCampaignSegments = { included: [], excluded: [], riskyIncluded: [] },
    applyExcludedSegments = true,
  ): { clause: string; parameters: unknown[] } {
    const conditions: string[] = [];
    const parameters: unknown[] = [];
    const requireConsentGate = this.isConsentGateRequired();
    const effectiveDomainId = store.domainId ?? (filter.domainId ? Number(filter.domainId) : null);

    const aliases: AudienceCrmAliases = {
      emailAlias: 'e',
      customerAlias: 'cust',
      storeCdAlias: effectiveDomainId ? 'store_cd' : null,
      permissionExpr,
    };
    const metrics = buildCrmOrderMetricExpressions(aliases);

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
      if (filter.skipEmailedWithinDays && Number(filter.skipEmailedWithinDays) > 0) {
        const recent = buildRecentRealDeliveryPredicate('e.id', Number(filter.skipEmailedWithinDays));
        conditions.push(`NOT ${recent.sql}`);
        parameters.push(...recent.params);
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

    // CRM order & engagement filters
    if (filter.orderedWithinDays !== undefined) {
      const built = buildSingleConditionPredicate(
        { field: 'ordered_within_days', value: Number(filter.orderedWithinDays) },
        aliases,
      );
      conditions.push(built.sql);
      parameters.push(...built.params);
    }
    if (filter.notOrderedWithinDays !== undefined) {
      const built = buildSingleConditionPredicate(
        { field: 'not_ordered_within_days', value: Number(filter.notOrderedWithinDays) },
        aliases,
      );
      conditions.push(built.sql);
      parameters.push(...built.params);
    }
    if (filter.minOrders !== undefined) {
      conditions.push(`(${metrics.orderCountExpr} >= ?)`);
      parameters.push(Number(filter.minOrders));
    }
    if (filter.maxOrders !== undefined) {
      conditions.push(`(${metrics.orderCountExpr} <= ?)`);
      parameters.push(Number(filter.maxOrders));
    }
    if (filter.minTotalSpent !== undefined) {
      conditions.push(`(${metrics.totalSpentExpr} >= ?)`);
      parameters.push(Number(filter.minTotalSpent));
    }
    if (filter.maxTotalSpent !== undefined) {
      conditions.push(`(${metrics.totalSpentExpr} <= ?)`);
      parameters.push(Number(filter.maxTotalSpent));
    }
    if (filter.minAverageOrderValue !== undefined) {
      const built = buildSingleConditionPredicate(
        { field: 'average_order_value', operator: 'gte', value: Number(filter.minAverageOrderValue) },
        aliases,
      );
      conditions.push(built.sql);
      parameters.push(...built.params);
    }
    if (filter.openedWithinDays !== undefined) {
      const built = buildSingleConditionPredicate(
        { field: 'opened_within_days', value: Number(filter.openedWithinDays) },
        aliases,
      );
      conditions.push(built.sql);
      parameters.push(...built.params);
    }
    if (filter.clickedWithinDays !== undefined) {
      const built = buildSingleConditionPredicate(
        { field: 'clicked_within_days', value: Number(filter.clickedWithinDays) },
        aliases,
      );
      conditions.push(built.sql);
      parameters.push(...built.params);
    }
    if (filter.city?.trim()) {
      conditions.push('(LOWER(cust.city) = LOWER(?))');
      parameters.push(filter.city.trim());
    }
    if (filter.state?.trim()) {
      conditions.push('(LOWER(cust.state) = LOWER(?))');
      parameters.push(filter.state.trim());
    }

    if (segments.included.length > 0) {
      const incParts: string[] = [];
      for (const seg of segments.included) {
        const pred = buildSavedSegmentPredicate(seg, aliases, effectiveDomainId);
        incParts.push(pred.sql);
        parameters.push(...pred.params);
      }
      conditions.push(incParts.length === 1 ? incParts[0] : `(${incParts.join(' OR ')})`);
    }

    if (applyExcludedSegments && segments.excluded.length > 0) {
      for (const seg of segments.excluded) {
        const pred = buildSavedSegmentPredicate(seg, aliases, effectiveDomainId);
        conditions.push(`NOT (${pred.sql})`);
        parameters.push(...pred.params);
      }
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
    const includeSegmentIds = Array.from(
      new Set((filter.includeSegmentIds || []).map(Number).filter((n) => n > 0)),
    );
    const excludeSegmentIds = Array.from(
      new Set((filter.excludeSegmentIds || []).map(Number).filter((n) => n > 0)),
    );

    return {
      domainId: store.domainId ?? (filter.domainId ? Number(filter.domainId) : null),
      shopDomain: store.shopDomain || filter.shopDomain?.trim().toLowerCase() || null,
      emailDomain: filter.emailDomain?.trim().toLowerCase() || null,
      acquisitionSource: filter.acquisitionSource?.trim() || null,
      minQualityScore: filter.minQualityScore ?? 0,
      customerOnly: Boolean(filter.customerOnly || store.domainId || filter.domainId),
      marketingPermission: filter.marketingPermission || null,
      orderedWithinDays: filter.orderedWithinDays ?? null,
      notOrderedWithinDays: filter.notOrderedWithinDays ?? null,
      minOrders: filter.minOrders ?? null,
      maxOrders: filter.maxOrders ?? null,
      minTotalSpent: filter.minTotalSpent ?? null,
      maxTotalSpent: filter.maxTotalSpent ?? null,
      minAverageOrderValue: filter.minAverageOrderValue ?? null,
      openedWithinDays: filter.openedWithinDays ?? null,
      clickedWithinDays: filter.clickedWithinDays ?? null,
      city: filter.city?.trim() || null,
      state: filter.state?.trim() || null,
      includeSegmentIds,
      excludeSegmentIds,
      skipEmailedWithinDays: filter.skipEmailedWithinDays ?? null,
      confirmRiskySegments: Boolean(filter.confirmRiskySegments),
      limit: filter.limit || 1000,
    };
  }

  private async executePreviewQuery(
    runner: DataSource | EntityManager,
    filter: MarketingAudienceFilterDto,
    store: CampaignStoreScope = { domainId: null, shopDomain: null },
    preResolvedSegments?: ResolvedCampaignSegments,
  ) {
    const manager = runner instanceof DataSource ? undefined : runner;
    const segments = preResolvedSegments || (await this.resolveSegments(filter, manager));
    const crmSql = this.buildCrmJoinSql(store, false);
    const consentSql = this.buildConsentJoinSql(store.shopDomain, 'e.id');
    const { clause, parameters } = this.buildAudienceWhere(
      filter,
      false,
      store,
      consentSql.permissionExpr,
      segments,
      true,
    );

    const skipDays = Number(filter.skipEmailedWithinDays || 0);
    const recentPred = skipDays > 0 ? buildRecentRealDeliveryPredicate('e.id', skipDays) : null;
    const recentSelectExpr = recentPred ? `CASE WHEN ${recentPred.sql} THEN 1 ELSE 0 END` : '0';
    const recentGroupBySql = recentPred ? `, ${recentSelectExpr}` : '';

    const rows = await runner.query(
      `
        SELECT
          e.sendEligibility AS eligibility,
          ${consentSql.permissionExpr} AS permission,
          ${recentSelectExpr} AS recentlyEmailed,
          COUNT(*) AS count
        FROM emails e
        ${crmSql.joins}
        ${consentSql.joins}
        ${clause}
        GROUP BY e.sendEligibility, ${consentSql.permissionExpr}${recentGroupBySql}
      `,
      [
        ...(recentPred ? recentPred.params : []),
        ...crmSql.joinParams,
        ...consentSql.joinParams,
        ...parameters,
        ...(recentPred ? recentPred.params : []),
      ],
    );

    let excludedBySegmentsCount = 0;
    if (segments.excluded.length > 0) {
      const preExclusionWhere = this.buildAudienceWhere(
        filter,
        false,
        store,
        consentSql.permissionExpr,
        segments,
        false,
      );
      const [preRow] = await runner.query(
        `
          SELECT COUNT(*) AS cnt
          FROM emails e
          ${crmSql.joins}
          ${consentSql.joins}
          ${preExclusionWhere.clause}
        `,
        [...crmSql.joinParams, ...consentSql.joinParams, ...preExclusionWhere.parameters],
      );
      const totalAfterExclusion = rows.reduce((acc: number, r: any) => acc + Number(r.count || 0), 0);
      excludedBySegmentsCount = Math.max(0, Number(preRow?.cnt || 0) - totalAfterExclusion);
    }

    const segmentBreakdown = await this.computeSegmentBreakdown(
      runner,
      segments,
      store,
      crmSql,
      consentSql,
      clause,
      parameters,
    );

    return this.buildPreviewResult(rows, filter, store, {
      excludedBySegmentsCount,
      segmentBreakdown,
      riskySegments: segments.riskyIncluded,
    });
  }

  private async computeSegmentBreakdown(
    runner: DataSource | EntityManager,
    segments: ResolvedCampaignSegments,
    store: CampaignStoreScope,
    crmSql: { joins: string; joinParams: unknown[] },
    consentSql: { joins: string; joinParams: unknown[]; permissionExpr: string },
    whereClause: string,
    whereParameters: unknown[],
  ): Promise<SegmentBreakdownItem[]> {
    if (!segments.included.length) return [];

    const effectiveDomainId = store.domainId;
    const aliases: AudienceCrmAliases = {
      emailAlias: 'e',
      customerAlias: 'cust',
      storeCdAlias: effectiveDomainId ? 'store_cd' : null,
      permissionExpr: consentSql.permissionExpr,
    };

    const segPreds = segments.included.map((seg) =>
      buildSavedSegmentPredicate(seg, aliases, effectiveDomainId),
    );

    // Single segment shortcut: total === unique across the filtered audience
    if (segments.included.length === 1) {
      const seg = segments.included[0];
      const [row] = await runner.query(
        `
          SELECT COUNT(*) AS total
          FROM emails e
          ${crmSql.joins}
          ${consentSql.joins}
          ${whereClause}
        `,
        [...crmSql.joinParams, ...consentSql.joinParams, ...whereParameters],
      );
      const count = Number(row?.total || 0);
      return [
        {
          segmentId: Number(seg.id),
          name: seg.name,
          total: count,
          unique: count,
          isRiskyName: Boolean(seg.isRiskyName || detectRiskySegmentName(seg.name, seg.sourceLabel)),
        },
      ];
    }

    // Multi-segment overlap: compute total_i and unique_i (matched by Si and no other included Sj) in 1 query
    const selectCols: string[] = [];
    const selectParams: unknown[] = [];

    segments.included.forEach((_, idx) => {
      const predI = segPreds[idx];
      selectCols.push(`COALESCE(SUM(CASE WHEN (${predI.sql}) THEN 1 ELSE 0 END), 0) AS total_${idx}`);
      selectParams.push(...predI.params);

      const others = segPreds.filter((__, j) => j !== idx);
      const othersOrSql = others.map((p) => `(${p.sql})`).join(' OR ');
      selectCols.push(
        `COALESCE(SUM(CASE WHEN (${predI.sql}) AND NOT (${othersOrSql}) THEN 1 ELSE 0 END), 0) AS unique_${idx}`,
      );
      selectParams.push(...predI.params);
      for (const other of others) {
        selectParams.push(...other.params);
      }
    });

    const [aggRow] = await runner.query(
      `
        SELECT ${selectCols.join(', ')}
        FROM emails e
        ${crmSql.joins}
        ${consentSql.joins}
        ${whereClause}
      `,
      [...selectParams, ...crmSql.joinParams, ...consentSql.joinParams, ...whereParameters],
    );

    return segments.included.map((seg, idx) => ({
      segmentId: Number(seg.id),
      name: seg.name,
      total: Number(aggRow?.[`total_${idx}`] || 0),
      unique: Number(aggRow?.[`unique_${idx}`] || 0),
      isRiskyName: Boolean(seg.isRiskyName || detectRiskySegmentName(seg.name, seg.sourceLabel)),
    }));
  }

  private buildPreviewResult(
    rows: Array<{
      eligibility: string;
      permission: string;
      count: string | number;
      recentlyEmailed?: string | number;
    }>,
    filter: MarketingAudienceFilterDto,
    store: CampaignStoreScope = { domainId: null, shopDomain: null },
    extras: {
      excludedBySegmentsCount?: number;
      segmentBreakdown?: SegmentBreakdownItem[];
      riskySegments?: Array<{ segmentId: number; name: string; sourceLabel: string | null }>;
    } = {},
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
    let skippedRecentConsented = 0;
    let skippedRecentOptOutClear = 0;

    for (const row of rows) {
      const count = Number(row.count);
      const isRecent = Number(row.recentlyEmailed || 0) === 1;
      if (row.eligibility in byEligibility) byEligibility[row.eligibility] += count;
      byPermission[row.permission] = (byPermission[row.permission] || 0) + count;
      const isOptedOut = OPTED_OUT_MARKETING_PERMISSIONS.includes(
        row.permission as MarketingConsentState,
      );
      const isConsented = ELIGIBLE_MARKETING_PERMISSIONS.includes(
        row.permission as MarketingConsentState,
      );
      if (row.eligibility === 'safe_to_send' && !isOptedOut) {
        if (isRecent) {
          skippedRecentOptOutClear += count;
          if (isConsented) skippedRecentConsented += count;
        } else {
          optOutClearSafe += count;
          if (isConsented) consentedEligible += count;
        }
      }
    }

    const eligible = requireConsentGate ? consentedEligible : optOutClearSafe;
    const skippedRecentEmailCount = requireConsentGate
      ? skippedRecentConsented
      : skippedRecentOptOutClear;
    const permittedSafeTotal = eligible + skippedRecentEmailCount;
    const withoutPermissionCount = Math.max(0, byEligibility.safe_to_send - permittedSafeTotal);
    const total = Object.values(byEligibility).reduce((sum, count) => sum + count, 0);
    const limit = filter.limit || 1000;
    const riskySegments = extras.riskySegments || [];

    return {
      filter: this.normalizeFilter(filter, store),
      ordering: CAMPAIGN_RECENCY_ORDERING,
      total,
      eligible,
      technicallySafe: byEligibility.safe_to_send,
      excluded: total - eligible,
      snapshotSize: Math.min(eligible, limit),
      overLimitCount: Math.max(0, eligible - limit),
      withoutPermissionCount,
      skippedRecentEmailCount,
      excludedBySegmentsCount: extras.excludedBySegmentsCount || 0,
      byEligibility,
      byPermission,
      permissionMarked: total - (byPermission.unknown || 0),
      segmentBreakdown: extras.segmentBreakdown || [],
      hasRiskySegments: riskySegments.length > 0,
      riskySegments,
    };
  }
}
