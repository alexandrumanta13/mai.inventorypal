import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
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

    const campaign = await this.campaignRepository.save(this.campaignRepository.create({
      name: dto.name.trim(),
      status: MarketingCampaignStatus.DRAFT,
      templateId: template.id,
      templateVersionId: version.id,
      templateChecksum: version.checksum,
      audienceFilter: null,
      createdBy: createdBy.trim().toLowerCase(),
    }));
    return this.findOne(campaign.id);
  }

  async preview(id: number, filter: MarketingAudienceFilterDto) {
    await this.findOne(id);
    const { clause, parameters } = this.buildAudienceWhere(filter);
    const rows = await this.dataSource.query(`
      SELECT
        e.sendEligibility AS eligibility,
        COALESCE(consent.state, 'unknown') AS permission,
        COUNT(*) AS count
      FROM emails e
      LEFT JOIN marketing_consent_states consent ON consent.emailId = e.id
      ${clause}
      GROUP BY e.sendEligibility, COALESCE(consent.state, 'unknown')
    `, parameters);
    return this.buildPreviewResult(rows, filter);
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

      const normalizedFilter = this.normalizeFilter(filter);
      const { clause, parameters } = this.buildAudienceWhere(filter, true);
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
          COALESCE(consent.state, 'unknown'), consent.source,
          consent.legalBasis, consent.evidenceAt, 'eligible',
          NULL, SHA2(CONCAT(?, ':', e.id, ':', ?), 256), UTC_TIMESTAMP()
        FROM emails e
        LEFT JOIN marketing_consent_states consent ON consent.emailId = e.id
        ${clause}
        ORDER BY e.id
        LIMIT ?
      `, [campaign.id, campaign.id, campaign.templateVersionId, ...parameters, limit]);

      const [snapshotCountRow] = await manager.query(
        'SELECT COUNT(*) AS count FROM marketing_campaign_recipients WHERE campaignId = ?',
        [campaign.id],
      );
      const preview = await this.previewWithManager(manager, filter);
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

      if (requireConsentGate) {
        await manager.query(`
          UPDATE marketing_campaign_recipients recipient
          LEFT JOIN emails email ON email.id = recipient.emailId
          LEFT JOIN marketing_consent_states consent ON consent.emailId = recipient.emailId
          SET recipient.status = 'suppressed',
              recipient.currentSuppressionReason = CASE
                WHEN email.id IS NULL THEN 'email_removed_after_snapshot'
                WHEN email.sendEligibility <> 'safe_to_send' THEN COALESCE(email.doNotSendReason, CONCAT('eligibility_', email.sendEligibility))
                ELSE CONCAT('permission_', COALESCE(consent.state, 'unknown'))
              END
          WHERE recipient.campaignId = ?
            AND recipient.status IN ('eligible', 'simulated')
            AND (
              email.id IS NULL
              OR email.sendEligibility <> 'safe_to_send'
              OR COALESCE(consent.state, 'unknown') NOT IN ('consented', 'existing_customer_basis')
            )
        `, [campaign.id]);
      } else {
        await manager.query(`
          UPDATE marketing_campaign_recipients recipient
          LEFT JOIN emails email ON email.id = recipient.emailId
          SET recipient.status = 'suppressed',
              recipient.currentSuppressionReason = CASE
                WHEN email.id IS NULL THEN 'email_removed_after_snapshot'
                ELSE COALESCE(email.doNotSendReason, CONCAT('eligibility_', email.sendEligibility))
              END
          WHERE recipient.campaignId = ?
            AND recipient.status IN ('eligible', 'simulated')
            AND (email.id IS NULL OR email.sendEligibility <> 'safe_to_send')
        `, [campaign.id]);
      }

      const consentJoin = requireConsentGate
        ? 'INNER JOIN marketing_consent_states consent ON consent.emailId = recipient.emailId'
        : '';
      const consentCondition = requireConsentGate
        ? "AND consent.state IN ('consented', 'existing_customer_basis')"
        : '';

      const insertResult = await manager.query(`
        INSERT IGNORE INTO marketing_delivery_attempts (
          campaignId, recipientId, provider, status, idempotencyKey, metadata, createdAt
        )
        SELECT
          recipient.campaignId, recipient.id, 'noop', 'simulated',
          SHA2(CONCAT('dry-run:', recipient.campaignId, ':', recipient.id, ':', ?), 256),
          JSON_OBJECT('delivered', false, 'templateChecksum', ?), UTC_TIMESTAMP()
        FROM marketing_campaign_recipients recipient
        INNER JOIN emails email ON email.id = recipient.emailId
        ${consentJoin}
        WHERE recipient.campaignId = ?
          AND recipient.status = 'eligible'
          AND email.sendEligibility = 'safe_to_send'
          ${consentCondition}
      `, [campaign.templateVersionId, campaign.templateChecksum, campaign.id]);

      await manager.query(`
        UPDATE marketing_campaign_recipients recipient
        INNER JOIN emails email ON email.id = recipient.emailId
        ${consentJoin}
        SET recipient.status = 'simulated', recipient.currentSuppressionReason = NULL
        WHERE recipient.campaignId = ?
          AND recipient.status = 'eligible'
          AND email.sendEligibility = 'safe_to_send'
          ${consentCondition}
      `, [campaign.id]);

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

  private buildAudienceWhere(
    filter: MarketingAudienceFilterDto,
    eligibleOnly = false,
  ): { clause: string; parameters: unknown[] } {
    const conditions: string[] = [];
    const parameters: unknown[] = [];
    const requireConsentGate = this.isConsentGateRequired();
    if (eligibleOnly) {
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
      if (requireConsentGate) {
        conditions.push("consent.state IN ('consented', 'existing_customer_basis')");
      }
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
    if (filter.customerOnly) conditions.push('e.customer_id IS NOT NULL');
    if (filter.marketingPermission) {
      conditions.push("COALESCE(consent.state, 'unknown') = ?");
      parameters.push(filter.marketingPermission);
    }

    return {
      clause: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
      parameters,
    };
  }

  private normalizeFilter(filter: MarketingAudienceFilterDto) {
    return {
      emailDomain: filter.emailDomain?.trim().toLowerCase() || null,
      acquisitionSource: filter.acquisitionSource?.trim() || null,
      minQualityScore: filter.minQualityScore ?? 0,
      customerOnly: Boolean(filter.customerOnly),
      marketingPermission: filter.marketingPermission || null,
      limit: filter.limit || 1000,
    };
  }

  private async previewWithManager(
    manager: EntityManager,
    filter: MarketingAudienceFilterDto,
  ) {
    const { clause, parameters } = this.buildAudienceWhere(filter);
    const rows = await manager.query(`
      SELECT
        e.sendEligibility AS eligibility,
        COALESCE(consent.state, 'unknown') AS permission,
        COUNT(*) AS count
      FROM emails e
      LEFT JOIN marketing_consent_states consent ON consent.emailId = e.id
      ${clause}
      GROUP BY e.sendEligibility, COALESCE(consent.state, 'unknown')
    `, parameters);
    return this.buildPreviewResult(rows, filter);
  }

  private buildPreviewResult(
    rows: Array<{ eligibility: string; permission: string; count: string | number }>,
    filter: MarketingAudienceFilterDto,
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
    for (const row of rows) {
      const count = Number(row.count);
      if (row.eligibility in byEligibility) byEligibility[row.eligibility] += count;
      byPermission[row.permission] = (byPermission[row.permission] || 0) + count;
      if (
        row.eligibility === 'safe_to_send'
        && ELIGIBLE_MARKETING_PERMISSIONS.includes(row.permission as MarketingConsentState)
      ) {
        consentedEligible += count;
      }
    }
    const eligible = requireConsentGate ? consentedEligible : byEligibility.safe_to_send;
    const total = Object.values(byEligibility).reduce((sum, count) => sum + count, 0);
    const limit = filter.limit || 1000;
    return {
      filter: this.normalizeFilter(filter),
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
