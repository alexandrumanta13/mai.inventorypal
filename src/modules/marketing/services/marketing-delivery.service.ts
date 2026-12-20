import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { shouldRunWorkers } from '../../../config/process-role';
import {
  ProcessCampaignBatchDto,
  ScheduleMarketingCampaignDto,
  UpdateDomainWarmupDto,
} from '../dto/marketing-delivery.dto';
import {
  MarketingCampaign,
  MarketingCampaignStatus,
} from '../entities/marketing-campaign.entity';
import {
  MarketingCampaignRecipient,
  MarketingCampaignRecipientStatus,
} from '../entities/marketing-campaign-recipient.entity';
import {
  MarketingDomainWarmupState,
  WARMUP_STAGE_CAPS,
} from '../entities/marketing-domain-warmup-state.entity';
import { MarketingTemplateVersion } from '../entities/marketing-template-version.entity';
import { SesMarketingProvider } from '../providers/ses-marketing.provider';
import { buildRecentRealDeliveryPredicate } from './marketing-audience-sql.helper';
import { getBrandKitByDomainId, STORE_BRAND_KITS } from './marketing-brand-kits';
import {
  evaluateCampaignCircuitBreaker,
  selectDilutedBatch,
} from './marketing-circuit-breaker.helper';
import {
  MarketingTemplateContentService,
  sanitizePersonNameValue,
} from './marketing-template-content.service';
import { MarketingTrackingService } from './marketing-tracking.service';

@Injectable()
export class MarketingDeliveryService {
  private readonly logger = new Logger(MarketingDeliveryService.name);
  private processingTick = false;

  constructor(
    @InjectRepository(MarketingCampaign)
    private readonly campaignRepository: Repository<MarketingCampaign>,
    @InjectRepository(MarketingCampaignRecipient)
    private readonly recipientRepository: Repository<MarketingCampaignRecipient>,
    @InjectRepository(MarketingTemplateVersion)
    private readonly versionRepository: Repository<MarketingTemplateVersion>,
    @InjectRepository(MarketingDomainWarmupState)
    private readonly warmupRepository: Repository<MarketingDomainWarmupState>,
    private readonly dataSource: DataSource,
    private readonly sesProvider: SesMarketingProvider,
    private readonly contentService: MarketingTemplateContentService,
    private readonly trackingService: MarketingTrackingService,
    @Optional()
    private readonly configService?: ConfigService,
  ) {}

  async listWarmupStates(): Promise<MarketingDomainWarmupState[]> {
    await this.ensureWarmupRowsSeeded();
    const today = this.bucharestDateString();
    const states = await this.warmupRepository.find({ order: { domainId: 'ASC' } });
    return states.map((s) => ({
      ...s,
      sentTodayCount: s.sentTodayDate === today ? Number(s.sentTodayCount || 0) : 0,
      sentTodayUnengagedCount:
        s.sentTodayDate === today ? Number(s.sentTodayUnengagedCount || 0) : 0,
    }));
  }

  async updateWarmupState(
    domainId: number,
    dto: UpdateDomainWarmupDto,
  ): Promise<MarketingDomainWarmupState> {
    await this.ensureWarmupRowsSeeded();
    const state = await this.warmupRepository.findOne({ where: { domainId: Number(domainId) } });
    if (!state) {
      throw new NotFoundException(`Warm-up state for domain ${domainId} not found.`);
    }

    if (dto.warmupStage !== undefined) {
      state.warmupStage = dto.warmupStage;
      if (dto.dailyCap === undefined) {
        state.dailyCap = WARMUP_STAGE_CAPS[dto.warmupStage - 1] || state.dailyCap;
      }
    }
    if (dto.dailyCap !== undefined) {
      state.dailyCap = dto.dailyCap;
    }
    if (dto.maxUnengagedSharePercent !== undefined) {
      state.maxUnengagedSharePercent = dto.maxUnengagedSharePercent;
    }
    if (dto.autoAdvanceEnabled !== undefined) {
      state.autoAdvanceEnabled = dto.autoAdvanceEnabled;
    }
    if (dto.resetCircuitBreaker) {
      state.circuitTrippedAt = null;
      state.circuitTrippedReason = null;
    }

    return this.warmupRepository.save(state);
  }

  async scheduleCampaign(id: number, dto: ScheduleMarketingCampaignDto) {
    const campaign = await this.campaignRepository.findOne({ where: { id } });
    if (!campaign) throw new NotFoundException(`Marketing campaign ${id} not found.`);
    if (!campaign.snapshotAt) {
      throw new ConflictException('Freeze the campaign audience snapshot before scheduling.');
    }
    if (
      ![
        MarketingCampaignStatus.READY,
        MarketingCampaignStatus.PAUSED,
        MarketingCampaignStatus.SCHEDULED,
      ].includes(campaign.status)
    ) {
      throw new ConflictException(`Campaign in status "${campaign.status}" cannot be scheduled.`);
    }

    const isRehearsal = Boolean(dto.rehearsal);
    if (!isRehearsal && !this.sesProvider.isSendEnabled()) {
      throw new ConflictException(
        'Real Amazon SES delivery is disabled (MARKETING_SES_SEND_ENABLED=false). Pass rehearsal=true to rehearse scheduling, warm-up & tracking safely.',
      );
    }

    const scheduledAt = dto.scheduledAt ? new Date(dto.scheduledAt) : new Date();
    if (Number.isNaN(scheduledAt.getTime())) {
      throw new BadRequestException('Invalid scheduledAt ISO timestamp.');
    }

    if (isRehearsal) {
      if (dto.scheduledAt && scheduledAt.getTime() > Date.now() + 60_000) {
        throw new BadRequestException(
          'Proba (rehearsal) rulează doar pe loc și nu poate fi programată pentru o dată viitoare.',
        );
      }

      campaign.isRehearsal = true;
      campaign.scheduledAt = null;
      campaign.scheduleTimezone = dto.scheduleTimezone?.trim() || 'Europe/Bucharest';
      campaign.batchSize = dto.batchSize || campaign.batchSize || 250;
      campaign.batchIntervalSeconds = dto.batchIntervalSeconds || campaign.batchIntervalSeconds || 60;
      campaign.pausedReason = null;
      campaign.status = MarketingCampaignStatus.READY;
      campaign.revision += 1;
      await this.campaignRepository.save(campaign);

      const batchResult = await this.processNextBatch(campaign.id, {
        limit: campaign.batchSize,
        rehearsal: true,
      });
      return {
        campaign: await this.campaignRepository.findOne({
          where: { id: campaign.id },
          relations: ['template', 'templateVersion'],
        }),
        rehearsalBatch: batchResult,
      };
    }

    campaign.isRehearsal = false;
    campaign.scheduledAt = scheduledAt;
    campaign.scheduleTimezone = dto.scheduleTimezone?.trim() || 'Europe/Bucharest';
    campaign.batchSize = dto.batchSize || campaign.batchSize || 250;
    campaign.batchIntervalSeconds = dto.batchIntervalSeconds || campaign.batchIntervalSeconds || 60;
    campaign.pausedReason = null;
    campaign.status = MarketingCampaignStatus.SCHEDULED;
    campaign.revision += 1;
    await this.campaignRepository.save(campaign);

    return {
      campaign: await this.campaignRepository.findOne({
        where: { id: campaign.id },
        relations: ['template', 'templateVersion'],
      }),
    };
  }

  async pauseCampaign(id: number, reason = 'manual_pause') {
    const campaign = await this.campaignRepository.findOne({ where: { id } });
    if (!campaign) throw new NotFoundException(`Marketing campaign ${id} not found.`);
    if (
      ![
        MarketingCampaignStatus.SCHEDULED,
        MarketingCampaignStatus.SENDING,
        MarketingCampaignStatus.READY,
      ].includes(campaign.status)
    ) {
      throw new ConflictException(`Campaign in status "${campaign.status}" cannot be paused.`);
    }
    campaign.status = MarketingCampaignStatus.PAUSED;
    campaign.pausedReason = reason;
    campaign.revision += 1;
    await this.campaignRepository.save(campaign);
    return campaign;
  }

  async cancelCampaign(id: number) {
    const campaign = await this.campaignRepository.findOne({ where: { id } });
    if (!campaign) throw new NotFoundException(`Marketing campaign ${id} not found.`);
    if (campaign.status === MarketingCampaignStatus.COMPLETED) {
      throw new ConflictException('Completed campaigns cannot be cancelled.');
    }
    campaign.status = MarketingCampaignStatus.CANCELLED;
    campaign.pausedReason = 'cancelled_by_operator';
    campaign.revision += 1;
    await this.campaignRepository.save(campaign);
    return campaign;
  }

  @Cron('*/1 * * * *')
  async handleScheduledDeliveryTick(): Promise<void> {
    if (!shouldRunWorkers() || !this.sesProvider.isSendEnabled() || this.processingTick) {
      return;
    }
    this.processingTick = true;
    try {
      const dueCampaigns = await this.campaignRepository
        .createQueryBuilder('c')
        .where('c.status IN (:...statuses)', {
          statuses: [MarketingCampaignStatus.SCHEDULED, MarketingCampaignStatus.SENDING],
        })
        .andWhere('(c.isRehearsal IS NULL OR c.isRehearsal = :falseVal)', { falseVal: false })
        .andWhere('(c.scheduledAt IS NULL OR c.scheduledAt <= UTC_TIMESTAMP())')
        .orderBy('c.scheduledAt', 'ASC')
        .take(4)
        .getMany();

      for (const campaign of dueCampaigns) {
        try {
          await this.processNextBatch(campaign.id, {
            limit: campaign.batchSize || 250,
            rehearsal: false,
          });
        } catch (err: any) {
          this.logger.error(
            `Scheduled batch for campaign ${campaign.id} failed: ${err?.message || err}`,
          );
        }
      }
    } finally {
      this.processingTick = false;
    }
  }

  async processNextBatch(id: number, dto: ProcessCampaignBatchDto = {}) {
    const isRehearsal = Boolean(dto.rehearsal);
    if (!isRehearsal && !this.sesProvider.isSendEnabled()) {
      throw new ConflictException(
        'Real Amazon SES delivery is disabled (MARKETING_SES_SEND_ENABLED=false). Pass rehearsal=true to simulate batch execution.',
      );
    }

    await this.ensureWarmupRowsSeeded();
    const campaign = await this.campaignRepository.findOne({ where: { id } });
    if (!campaign) throw new NotFoundException(`Marketing campaign ${id} not found.`);
    if (!campaign.snapshotAt) {
      throw new ConflictException('Campaign snapshot is required before processing batches.');
    }
    if (
      [MarketingCampaignStatus.CANCELLED, MarketingCampaignStatus.COMPLETED].includes(
        campaign.status,
      )
    ) {
      throw new ConflictException(`Campaign is already ${campaign.status}.`);
    }

    // 1. Pre-batch Anti-Spam Circuit Breaker check
    const breaker = evaluateCampaignCircuitBreaker({
      sentCount: campaign.sentCount,
      hardBounceCount: campaign.hardBounceCount,
      complaintCount: campaign.complaintCount,
      maxHardBounceRate: Number(
        this.configService?.get('MARKETING_CIRCUIT_MAX_HARD_BOUNCE_RATE') || 0.03,
      ),
      maxComplaintRate: Number(
        this.configService?.get('MARKETING_CIRCUIT_MAX_COMPLAINT_RATE') || 0.0008,
      ),
    });
    if (breaker.tripped) {
      await this.tripCircuitBreaker(campaign, breaker.reason!);
      return {
        mode: isRehearsal ? 'rehearsal' : 'ses',
        pausedByCircuitBreaker: true,
        reason: breaker.reason,
        sentNow: 0,
      };
    }

    const domainId = Number(campaign.domainId || 1);
    const kit = getBrandKitByDomainId(domainId);
    const shopDomain = campaign.shopDomain?.trim().toLowerCase() || kit.shopDomain;

    // 2. Check Domain Warm-Up daily budget & circuit state
    const warmup = await this.getOrInitWarmupState(domainId, shopDomain);
    if (!isRehearsal && warmup.circuitTrippedAt) {
      await this.pauseCampaign(campaign.id, warmup.circuitTrippedReason || 'domain_circuit_tripped');
      return {
        mode: 'ses',
        pausedByCircuitBreaker: true,
        reason: warmup.circuitTrippedReason,
        sentNow: 0,
      };
    }

    const today = this.bucharestDateString();
    const sentToday = warmup.sentTodayDate === today ? Number(warmup.sentTodayCount || 0) : 0;
    const sentTodayUnengaged =
      warmup.sentTodayDate === today ? Number(warmup.sentTodayUnengagedCount || 0) : 0;
    const remainingDailyCap = Math.max(0, Number(warmup.dailyCap || 500) - sentToday);

    const requestedBatch = Math.min(
      dto.limit || campaign.batchSize || 250,
      remainingDailyCap,
    );
    if (requestedBatch <= 0) {
      return {
        mode: isRehearsal ? 'rehearsal' : 'ses',
        dailyCapReached: true,
        dailyCap: warmup.dailyCap,
        sentToday,
        sentNow: 0,
      };
    }

    // 3. Re-check live eligibility, per-store opt-out, skipEmailedWithinDays & 5-Campaign Auto-Sunset
    const suppressedNow = await this.recheckAndSuppressBeforeSend(campaign, shopDomain);

    // 4. Load remaining eligible recipients with engagement indicator for 80/20 dilution
    const candidateStatuses = isRehearsal ? ['eligible', 'simulated'] : ['eligible'];
    const candidates: Array<{
      id: number;
      emailId: number | null;
      recipientEmail: string;
      customerId: number | null;
      firstName: string | null;
      lastName: string | null;
      company: string | null;
      city: string | null;
      orderCount: number;
      totalSpent: number;
      lastOrderDate: string | null;
      isEngaged: number;
    }> = await this.dataSource.query(
      `
        SELECT
          r.id,
          r.emailId,
          r.recipientEmail,
          r.customerId,
          COALESCE(NULLIF(TRIM(cust.first_name), ''), NULLIF(TRIM(em.firstName), '')) AS firstName,
          COALESCE(NULLIF(TRIM(cust.last_name), ''), NULLIF(TRIM(em.lastName), '')) AS lastName,
          cust.company AS company,
          COALESCE(NULLIF(TRIM(cust.city), ''), NULLIF(TRIM(em.city), '')) AS city,
          COALESCE(store_cd.order_count, cust.total_orders, 0) AS orderCount,
          COALESCE(store_cd.total_spent, cust.total_spent, 0) AS totalSpent,
          COALESCE(store_cd.last_order_date, cust.last_order_date) AS lastOrderDate,
          CASE
            WHEN COALESCE(store_cd.last_order_date, cust.last_order_date) >= DATE_SUB(CURDATE(), INTERVAL 180 DAY) THEN 1
            WHEN EXISTS (
              SELECT 1 FROM marketing_events me_eng
              WHERE me_eng.emailId = r.emailId
                AND me_eng.eventType IN ('open', 'click')
                AND me_eng.occurredAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 DAY)
            ) THEN 1
            ELSE 0
          END AS isEngaged
        FROM marketing_campaign_recipients r
        LEFT JOIN emails em ON em.id = r.emailId
        LEFT JOIN customers cust ON cust.id = r.customerId
        LEFT JOIN customer_domains store_cd
          ON store_cd.customer_id = r.customerId AND store_cd.domain_id = ?
        WHERE r.campaignId = ?
          AND r.status IN (${candidateStatuses.map(() => '?').join(', ')})
        ORDER BY r.id ASC
        LIMIT ?
      `,
      [domainId, campaign.id, ...candidateStatuses, Math.max(requestedBatch * 3, 500)],
    );

    if (!candidates.length) {
      if (!isRehearsal) {
        campaign.status = MarketingCampaignStatus.COMPLETED;
        campaign.completedAt = new Date();
        campaign.revision += 1;
        await this.campaignRepository.save(campaign);
      }
      return {
        mode: isRehearsal ? 'rehearsal' : 'ses',
        completed: true,
        suppressedNow,
        sentNow: 0,
      };
    }

    const dilution = selectDilutedBatch(
      candidates.map((c) => ({ ...c, id: Number(c.id), isEngaged: Number(c.isEngaged) === 1 })),
      requestedBatch,
      Number(warmup.maxUnengagedSharePercent ?? 20),
      sentToday,
      sentTodayUnengaged,
    );

    const version = await this.versionRepository.findOne({
      where: { id: campaign.templateVersionId },
    });
    if (!version) {
      throw new ConflictException('Campaign template version could not be loaded.');
    }

    if (!isRehearsal && campaign.status !== MarketingCampaignStatus.SENDING) {
      campaign.status = MarketingCampaignStatus.SENDING;
      campaign.startedAt = campaign.startedAt || new Date();
      await this.campaignRepository.save(campaign);
    }

    let sentNow = 0;
    let failedNow = 0;
    let sampleTrackedPreview: {
      recipientEmail: string;
      subject: string;
      openPixelUrl: string | null;
      sampleClickUrl: string | null;
      unsubscribeUrl: string;
    } | null = null;

    for (const item of dilution.selected) {
      try {
        const prepared = await this.sesProvider.prepareRecipient(item.id, domainId);
        const cleanFirstName = sanitizePersonNameValue(item.firstName);
        const cleanLastName = sanitizePersonNameValue(item.lastName);
        const fullName = [cleanFirstName, cleanLastName].filter(Boolean).join(' ').trim();
        const mergeData: Record<string, string> = {
          ...prepared.mergeData,
          first_name: cleanFirstName,
          last_name: cleanLastName,
          full_name: fullName,
          company: item.company || '',
          city: item.city || '',
          total_orders: String(item.orderCount || 0),
          total_spent: `${Number(item.totalSpent || 0).toFixed(2).replace('.', ',')} lei`,
          last_order_date: item.lastOrderDate
            ? new Date(item.lastOrderDate).toLocaleDateString('ro-RO')
            : '',
        };

        const renderedSubject = this.contentService.render(version.subject, mergeData, domainId);
        const renderedHtmlRaw = this.contentService.render(
          version.compiledHtml,
          mergeData,
          domainId,
        );
        const trackedHtml = this.trackingService.instrumentCompiledHtml(renderedHtmlRaw, {
          campaignId: Number(campaign.id),
          recipientId: Number(item.id),
          emailId: item.emailId ? Number(item.emailId) : null,
          recipientEmail: item.recipientEmail,
        });

        if (!sampleTrackedPreview) {
          const openMatch = /https?:\/\/[^"']+\/api\/marketing\/track\/open\/[^"']+\.gif/i.exec(
            trackedHtml,
          );
          const clickMatch = /https?:\/\/[^"']+\/api\/marketing\/track\/click\/[^"']+/i.exec(
            trackedHtml,
          );
          sampleTrackedPreview = {
            recipientEmail: item.recipientEmail,
            subject: renderedSubject,
            openPixelUrl: openMatch ? openMatch[0] : null,
            sampleClickUrl: clickMatch ? clickMatch[0] : null,
            unsubscribeUrl: prepared.mergeData.unsubscribe_url,
          };
        }

        if (isRehearsal) {
          const idem = createHash('sha256')
            .update(`rehearsal:${campaign.id}:${item.id}:${campaign.templateVersionId}`)
            .digest('hex');
          await this.dataSource.query(
            `
              INSERT IGNORE INTO marketing_delivery_attempts (
                campaignId, recipientId, provider, status, idempotencyKey, metadata, createdAt
              ) VALUES (?, ?, 'noop', 'simulated', ?, ?, UTC_TIMESTAMP())
            `,
            [
              campaign.id,
              item.id,
              idem,
              JSON.stringify({
                rehearsal: true,
                delivered: false,
                shopDomain,
                fromEmail: prepared.fromEmail,
                replyToEmail: prepared.replyToEmail,
              }),
            ],
          );
          await this.recipientRepository.update(item.id, {
            status: MarketingCampaignRecipientStatus.SIMULATED,
            currentSuppressionReason: null,
          });
          sentNow++;
        } else {
          const sendRes = await this.sesProvider.send({
            ...prepared,
            campaignId: Number(campaign.id),
            shopDomain,
            subject: renderedSubject,
            html: trackedHtml,
          });
          const idem = createHash('sha256')
            .update(`ses:${campaign.id}:${item.id}:${campaign.templateVersionId}`)
            .digest('hex');
          await this.dataSource.query(
            `
              INSERT INTO marketing_delivery_attempts (
                campaignId, recipientId, provider, providerMessageId, status, idempotencyKey, metadata, createdAt
              ) VALUES (?, ?, 'ses', ?, 'sent', ?, ?, UTC_TIMESTAMP())
              ON DUPLICATE KEY UPDATE
                providerMessageId = VALUES(providerMessageId),
                status = 'sent',
                updatedAt = UTC_TIMESTAMP()
            `,
            [
              campaign.id,
              item.id,
              sendRes.providerMessageId || null,
              idem,
              JSON.stringify({
                delivered: true,
                shopDomain,
                fromEmail: prepared.fromEmail,
                replyToEmail: prepared.replyToEmail,
                isEngaged: item.isEngaged,
              }),
            ],
          );
          await this.recipientRepository.update(item.id, {
            status: MarketingCampaignRecipientStatus.SENT,
            currentSuppressionReason: null,
          });
          sentNow++;
        }
      } catch (err: any) {
        failedNow++;
        if (!isRehearsal) {
          await this.recipientRepository.update(item.id, {
            status: MarketingCampaignRecipientStatus.FAILED,
            currentSuppressionReason: String(err?.message || 'ses_send_failed').slice(0, 95),
          });
        }
      }
    }

    if (!isRehearsal && sentNow > 0) {
      warmup.sentTodayDate = today;
      warmup.sentTodayCount = sentToday + sentNow;
      warmup.sentTodayUnengagedCount = sentTodayUnengaged + dilution.unengagedSelected;
      await this.warmupRepository.save(warmup);

      const [remainingRow] = await this.dataSource.query(
        "SELECT COUNT(*) AS cnt FROM marketing_campaign_recipients WHERE campaignId = ? AND status = 'eligible'",
        [campaign.id],
      );
      const remainingEligible = Number(remainingRow?.cnt || 0);
      campaign.sentCount = Number(campaign.sentCount || 0) + sentNow;
      if (remainingEligible === 0) {
        campaign.status = MarketingCampaignStatus.COMPLETED;
        campaign.completedAt = new Date();
      }
      campaign.revision += 1;
      await this.campaignRepository.save(campaign);
    }

    return {
      mode: isRehearsal ? 'rehearsal' : 'ses',
      shopDomain,
      fromEmail: kit.senderEmail,
      replyToEmail: kit.replyToEmail,
      suppressedNow,
      sentNow,
      failedNow,
      engagedSelected: dilution.engagedSelected,
      unengagedSelected: dilution.unengagedSelected,
      heldByDilution8020: dilution.heldByDilution,
      dailyCap: warmup.dailyCap,
      remainingDailyCapAfterBatch: isRehearsal
        ? remainingDailyCap
        : Math.max(0, remainingDailyCap - sentNow),
      sampleTrackedPreview,
    };
  }

  async tripCircuitBreaker(campaign: MarketingCampaign, reason: string): Promise<void> {
    campaign.status = MarketingCampaignStatus.PAUSED;
    campaign.pausedReason = reason;
    campaign.revision += 1;
    await this.campaignRepository.save(campaign);

    if (campaign.domainId) {
      await this.warmupRepository.update(
        { domainId: Number(campaign.domainId) },
        {
          circuitTrippedAt: new Date(),
          circuitTrippedReason: `Campaign #${campaign.id}: ${reason}`.slice(0, 250),
        },
      );
    }
    this.logger.warn(`Anti-spam circuit breaker paused campaign #${campaign.id}: ${reason}`);
  }

  private async recheckAndSuppressBeforeSend(
    campaign: MarketingCampaign,
    shopDomain: string,
  ): Promise<number> {
    const requireConsentGate = process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT === 'true';
    const permissionExpr =
      "CASE WHEN global_consent.state IN ('unsubscribed', 'objected') THEN global_consent.state ELSE COALESCE(shop_consent.state, 'unknown') END";
    const permissionDenySql = requireConsentGate
      ? `${permissionExpr} NOT IN ('consented', 'existing_customer_basis')`
      : `${permissionExpr} IN ('unsubscribed', 'objected')`;

    const skipDays = Number((campaign.audienceFilter as any)?.skipEmailedWithinDays || 0);
    const recentDelivery =
      skipDays > 0 ? buildRecentRealDeliveryPredicate('recipient.emailId', skipDays) : null;

    const sunsetCampaignThreshold = Number(
      this.configService?.get('MARKETING_AUTO_SUNSET_CAMPAIGNS') || 5,
    );
    const sunsetSql =
      sunsetCampaignThreshold > 0
        ? `(
            (
              SELECT COUNT(DISTINCT mda_s.campaignId)
              FROM marketing_campaign_recipients mcr_s
              INNER JOIN marketing_delivery_attempts mda_s ON mda_s.recipientId = mcr_s.id
              WHERE mcr_s.emailId = recipient.emailId
                AND mda_s.provider <> 'noop'
                AND mda_s.status IN ('sent', 'delivered')
                AND mda_s.createdAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 DAY)
            ) >= ?
            AND NOT EXISTS (
              SELECT 1 FROM marketing_events me_s
              WHERE me_s.emailId = recipient.emailId
                AND me_s.eventType IN ('open', 'click')
                AND me_s.occurredAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 DAY)
            )
          )`
        : null;

    const updateRes = await this.dataSource.query(
      `
        UPDATE marketing_campaign_recipients recipient
        LEFT JOIN emails email ON email.id = recipient.emailId
        LEFT JOIN marketing_consent_states shop_consent
          ON shop_consent.emailId = recipient.emailId AND shop_consent.shopDomain = ?
        LEFT JOIN marketing_consent_states global_consent
          ON global_consent.emailId = recipient.emailId AND global_consent.shopDomain = 'global'
        SET recipient.status = 'suppressed',
            recipient.currentSuppressionReason = CASE
              WHEN email.id IS NULL THEN 'email_removed_after_snapshot'
              WHEN email.sendEligibility <> 'safe_to_send' THEN COALESCE(email.doNotSendReason, CONCAT('eligibility_', email.sendEligibility))
              WHEN ${permissionDenySql} THEN CONCAT('permission_', ${permissionExpr})
              ${recentDelivery ? `WHEN ${recentDelivery.sql} THEN 'skipped_recent_email'` : ''}
              ${sunsetSql ? `WHEN ${sunsetSql} THEN 'auto_sunset_unengaged'` : ''}
              ELSE 'suppressed_before_delivery'
            END
        WHERE recipient.campaignId = ?
          AND recipient.status = 'eligible'
          AND (
            email.id IS NULL
            OR email.sendEligibility <> 'safe_to_send'
            OR ${permissionDenySql}
            ${recentDelivery ? `OR ${recentDelivery.sql}` : ''}
            ${sunsetSql ? `OR ${sunsetSql}` : ''}
          )
      `,
      [
        shopDomain,
        ...(recentDelivery ? recentDelivery.params : []),
        ...(sunsetSql ? [sunsetCampaignThreshold] : []),
        campaign.id,
        ...(recentDelivery ? recentDelivery.params : []),
        ...(sunsetSql ? [sunsetCampaignThreshold] : []),
      ],
    );

    return Number(updateRes?.affectedRows || 0);
  }

  private async ensureWarmupRowsSeeded(): Promise<void> {
    if (typeof this.warmupRepository?.find !== 'function') return;
    const existing = await this.warmupRepository.find();
    const existingIds = new Set(existing.map((r) => Number(r.domainId)));
    for (const kit of STORE_BRAND_KITS) {
      if (!existingIds.has(kit.domainId)) {
        await this.warmupRepository.save(
          this.warmupRepository.create({
            domainId: kit.domainId,
            shopDomain: kit.shopDomain,
            warmupStage: 1,
            dailyCap: WARMUP_STAGE_CAPS[0],
            maxUnengagedSharePercent: 20,
            autoAdvanceEnabled: true,
          }),
        );
      }
    }
  }

  private async getOrInitWarmupState(
    domainId: number,
    shopDomain: string,
  ): Promise<MarketingDomainWarmupState> {
    let state = await this.warmupRepository.findOne({ where: { domainId } });
    if (!state) {
      state = await this.warmupRepository.save(
        this.warmupRepository.create({
          domainId,
          shopDomain,
          warmupStage: 1,
          dailyCap: WARMUP_STAGE_CAPS[0],
          maxUnengagedSharePercent: 20,
          autoAdvanceEnabled: true,
        }),
      );
    }
    return state;
  }

  private bucharestDateString(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Bucharest',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }
}
