import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { MarketingCustomerRecoveryService } from '@modules/marketing/services/marketing-customer-recovery.service';
import { MarketingConsentService } from '@modules/marketing/services/marketing-consent.service';
import {
  MarketingConsentAction,
  MarketingConsentLegalBasis,
  MarketingConsentSource,
} from '@modules/marketing/entities/marketing-consent-event.entity';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Job, Queue } from 'bullmq';
import { createConnection, Connection } from 'mysql2/promise';
import { In, Repository } from 'typeorm';
import { CustomersService } from '@modules/customers/services/customers.service';
import { PaymentMethod } from '@modules/customers/entities/customer.entity';
import { Domain } from '@modules/domains/entities/domain.entity';
import { Email } from '@modules/emails/entities/email.entity';
import { EmailSource } from '@modules/emails/entities/email-source.entity';
import { EmailsService, CreateEmailDto } from '@modules/emails/services/emails.service';
import { SendEligibilityService } from '@modules/emails/services/send-eligibility.service';
import { BounceRecoveryService } from '@modules/email-verification/services/bounce-recovery.service';
import { ValidationIntakeGateService } from '@modules/email-verification/services/validation-intake-gate.service';
import { ImportSourceType, ImportJobSourceType, ImportJobStatus } from '@shared/enums/import-source.enum';
import { VerificationStatus } from '@shared/enums/verification-status.enum';
import { ExternalValidationProvider, SendEligibility } from '@shared/enums/email-validation.enum';
import { shouldRunHttpApi } from '../../../config/process-role';
import { ImportJob } from '../entities/import-job.entity';
import { SyncState } from '../entities/sync-state.entity';
import {
  getInventoryPalQueueJobId,
  INVENTORYPAL_IMPORT_JOB,
  INVENTORYPAL_IMPORT_QUEUE,
  InventoryPalImportJobData,
  InventoryPalImportTrigger,
} from '../queues/inventorypal-import.queue';

interface SyncOrderRow {
  id: number;
  authorizedDomainId: number;
  storeUrl: string | null;
  storeName: string | null;
  platform?: string | null;
  woocommerceOrderId: number;
  orderNumber: string;
  status: string;
  total: string | number;
  orderCount?: number;
  totalSpent?: string | number;
  customerEmail: string;
  customerPhone: string | null;
  customerFirstName: string | null;
  customerLastName: string | null;
  paymentMethod: string | null;
  billingAddress: string | Record<string, unknown> | null;
  dateCreated: string | Date;
  firstOrderDate?: string | Date | null;
  lastOrderDate?: string | Date | null;
}

interface SyncConsentEventRow {
  orderId: number;
  authorizedDomainId: number;
  storeUrl: string | null;
  storeName: string | null;
  platform?: string | null;
  email: string;
  orderNumber: string;
  granted: boolean;
  policyVersion: string;
  noticeText: string;
  occurredAt: string | Date;
  ipAddress: string | null;
  userAgent: string | null;
  sourceEventId: string;
}

export interface SyncOverview {
  configured: boolean;
  autoImportEnabled: boolean;
  source: 'api' | 'database' | 'none';
  recentOrders: number;
  uniqueEmails: number;
  newestOrderDate: Date | null;
  syncState?: {
    status: string;
    lastAttemptedSyncAt: Date | null;
    lastSuccessfulSyncAt: Date | null;
    lastOrderDate: Date | null;
    lastJobId: number | null;
    overlapDays: number;
    maxRecoveryDays: number;
    nextDaysBack: number;
    lastErrorMessage: string | null;
  };
}

export interface RecoverableMissingEmailRow {
  orderId: number;
  authorizedDomainId: number;
  storeUrl: string | null;
  storeName: string | null;
  orderNumber: string;
  status: string;
  orderDate: Date | null;
  phone: string;
  normalizedPhone: string;
  customerName: string;
  candidateEmail: string;
  candidateName: string;
  candidateOrderId: number;
  candidateOrderDate: Date | null;
  candidateDomainId: number;
  candidateStoreUrl: string | null;
  candidateStoreName: string | null;
  confidence: 'high' | 'review';
  candidateEmailsForPhone: number;
  candidateOrdersForPhone: number;
  alreadyRecovered: boolean;
  candidateEmailInList: boolean;
  candidateEmailId?: number | null;
  candidateEmailStatus: string | null;
  candidateHasTypo?: boolean;
  candidateTypoSuggestion?: string | null;
  candidateTypoResolvedEmail?: string | null;
  candidateSendEligibility?: string | null;
  candidateDoNotSendReason?: string | null;
  candidateAcquisitionSource?: string | null;
  candidateTypoResolutionStatus?: string | null;
  candidateLastValidationSource?: string | null;
  candidateLastValidationAt?: Date | null;
  candidateLastVerifiedAt?: Date | null;
  candidateQualityScore?: number | null;
  candidateValidationTrace?: string | null;
  candidateSourceTrace?: string | null;
  candidateIsManualIgnored?: boolean;
  candidateNeedsExternalValidation?: boolean;
}

export interface RecoverableMissingEmailAudit {
  configured: boolean;
  source: 'api' | 'database' | 'none';
  daysBack: number;
  totalMissingEmailOrders: number;
  missingWithPhoneOrders: number;
  recoverableOrders: number;
  uniqueRecoverablePhones: number;
  ambiguousPhones: number;
  alreadyRecoveredOrders: number;
  rows: RecoverableMissingEmailRow[];
}

export interface RecoverableMissingEmailRecoveryResult {
  dryRun: boolean;
  daysBack: number;
  domainId: number;
  limit: number;
  candidates: number;
  skippedReview: number;
  skippedInvalid: number;
  skippedAlreadyRecovered: number;
  customersCreated: number;
  customersUpdated: number;
  emailsCreated: number;
  emailsLinked: number;
  sourcesCreated: number;
  duplicateSources: number;
}

@Injectable()
export class InventoryPalImportService {
  private readonly logger = new Logger(InventoryPalImportService.name);
  private readonly syncKey = 'supplikit_customer_orders';
  private readonly staleJobThresholdMinutes = 120;

  constructor(
    @InjectQueue(INVENTORYPAL_IMPORT_QUEUE)
    private readonly inventoryPalImportQueue: Queue<InventoryPalImportJobData>,
    @InjectRepository(ImportJob)
    private readonly importJobRepository: Repository<ImportJob>,
    @InjectRepository(SyncState)
    private readonly syncStateRepository: Repository<SyncState>,
    @InjectRepository(Email)
    private readonly emailRepository: Repository<Email>,
    @InjectRepository(EmailSource)
    private readonly emailSourceRepository: Repository<EmailSource>,
    @InjectRepository(Domain)
    private readonly domainRepository: Repository<Domain>,
    private readonly customersService: CustomersService,
    private readonly emailsService: EmailsService,
    private readonly sendEligibilityService: SendEligibilityService,
    private readonly validationIntakeGateService: ValidationIntakeGateService,
    private readonly marketingCustomerRecoveryService: MarketingCustomerRecoveryService,
    private readonly marketingConsentService: MarketingConsentService,
    private readonly configService: ConfigService,
    @Optional()
    private readonly bounceRecoveryService?: BounceRecoveryService,
  ) {}

  async getSyncOverview(daysBack = 7): Promise<SyncOverview> {
    const safeDaysBack = this.clampNumber(daysBack, 1, 365, 7);
    const syncState = await this.getSyncStateSummary(safeDaysBack);

    if (this.hasApiConfig()) {
      return {
        ...(await this.getApiOverview(safeDaysBack)),
        syncState,
      };
    }

    if (!this.hasConnectionConfig()) {
      return {
        configured: false,
        autoImportEnabled: this.isAutoImportEnabled(),
        source: 'none',
        recentOrders: 0,
        uniqueEmails: 0,
        newestOrderDate: null,
        syncState,
      };
    }

    const connection = await this.createSyncConnection();
    try {
      const [rows] = await connection.query(
        `
          SELECT
            COUNT(*) AS recentOrders,
            COUNT(DISTINCT LOWER(TRIM(o.customerEmail))) AS uniqueEmails,
            MAX(o.dateCreated) AS newestOrderDate
          FROM \`order\` o
          WHERE o.orderType = 'order'
            AND o.customerEmail IS NOT NULL
            AND o.customerEmail != ''
            AND o.dateCreated >= DATE_SUB(NOW(), INTERVAL ? DAY)
	        `,
        [safeDaysBack],
      );

      const row = (rows as any[])[0] || {};
      return {
        configured: true,
        autoImportEnabled: this.isAutoImportEnabled(),
        source: 'database',
        recentOrders: Number(row.recentOrders || 0),
        uniqueEmails: Number(row.uniqueEmails || 0),
        newestOrderDate: row.newestOrderDate ? new Date(row.newestOrderDate) : null,
        syncState,
      };
    } finally {
      await connection.end();
    }
  }

  async startInventoryPalImport(options: {
    daysBack?: number;
    limit?: number;
    trigger?: InventoryPalImportTrigger;
    delayMs?: number;
  } = {}): Promise<ImportJob> {
    await this.reconcileStaleImportJobs();

    const daysBack = await this.getReconciledDaysBack(
      this.clampNumber(options.daysBack, 1, 365, 7),
    );
    const job = await this.importJobRepository.save({
      sourceType: ImportJobSourceType.INVENTORYPAL,
      status: ImportJobStatus.PENDING,
    });

    const queueData: InventoryPalImportJobData = {
      importJobId: job.id,
      daysBack,
      limit: this.clampNumber(options.limit, 1, 50000, 5000),
      ...(options.trigger ? { trigger: options.trigger } : {}),
    };

    try {
      await this.inventoryPalImportQueue.add(INVENTORYPAL_IMPORT_JOB, queueData, {
        jobId: getInventoryPalQueueJobId(job.id),
        attempts: 3,
        ...(options.delayMs && options.delayMs > 0 ? { delay: options.delayMs } : {}),
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
        removeOnComplete: {
          age: 7 * 24 * 60 * 60,
          count: 1000,
        },
        removeOnFail: {
          age: 30 * 24 * 60 * 60,
          count: 1000,
        },
      });
    } catch (error) {
      await this.markSyncFailed(job.id, `Failed to enqueue InventoryPal import: ${error.message}`);
      await this.markJobFailed(job.id, `Failed to enqueue InventoryPal import: ${error.message}`);
      throw error;
    }

    this.logger.log(
      `InventoryPal import job ${job.id} queued durably as ${getInventoryPalQueueJobId(job.id)}`,
    );

    return job;
  }

  async triggerWebhookImport(): Promise<{
    accepted: boolean;
    skipped: boolean;
    reason?: string;
    jobId?: number;
    status?: ImportJobStatus;
  }> {
    await this.reconcileStaleImportJobs();

    if (!this.hasSyncSourceConfig()) {
      return {
        accepted: false,
        skipped: true,
        reason: 'inventorypal_source_not_configured',
      };
    }

    const lockedResult = await this.withWebhookEnqueueLock(async () => {
      const activeJob = await this.findActiveInventoryPalJob();
      if (activeJob) {
        return {
          accepted: true,
          skipped: true,
          reason: 'already_running',
          jobId: activeJob.id,
          status: activeJob.status,
        };
      }

      const daysBack = this.clampNumber(
        this.configService.get<string>('INVENTORYPAL_WEBHOOK_IMPORT_DAYS_BACK'),
        1,
        30,
        1,
      );
      const limit = this.clampNumber(
        this.configService.get<string>('INVENTORYPAL_WEBHOOK_IMPORT_LIMIT'),
        1,
        50000,
        5000,
      );
      const coalesceDelayMs = this.clampNumber(
        this.configService.get<string>('INVENTORYPAL_WEBHOOK_COALESCE_DELAY_MS'),
        0,
        60000,
        5000,
      );

      const job = await this.startInventoryPalImport({
        daysBack,
        limit,
        trigger: 'webhook',
        delayMs: coalesceDelayMs,
      });

      return {
        accepted: true,
        skipped: false,
        jobId: job.id,
        status: job.status,
      };
    });

    if (!lockedResult) {
      return {
        accepted: true,
        skipped: true,
        reason: 'enqueue_in_progress',
      };
    }

    return lockedResult;
  }

  async ingestSupportSignal(input: {
    signalType: 'hard_bounce' | 'unsubscribe' | 'abuse';
    email: string;
    sourceEventId: string;
    authorizedDomainId?: number;
    storeUrl?: string;
    storeName?: string;
    mailboxEmail?: string;
    reason?: string;
    occurredAt?: string;
    ticketReference?: string;
    actorEmail?: string;
  }) {
    if (!['hard_bounce', 'unsubscribe', 'abuse'].includes(input.signalType)) {
      throw new BadRequestException('signalType must be hard_bounce, unsubscribe, or abuse.');
    }
    const normalizedEmail = String(input.email || '').trim().toLowerCase();
    const sourceEventId = String(input.sourceEventId || '').trim();
    if (!normalizedEmail || !sourceEventId) {
      throw new BadRequestException('email and sourceEventId are required.');
    }

    if (
      !this.isImportableEmail(normalizedEmail)
      || /@(fabricadeasternuturi|fabrica-pucioasa|asternuturi-pucioasa|depozituldeasternuturi)\.ro$/i.test(normalizedEmail)
    ) {
      return {
        accepted: true,
        skipped: true,
        reason: 'ignored_internal_or_non_importable_email',
      };
    }

    const localDomains = (this.domainRepository?.find ? await this.domainRepository.find() : null) || [];
    const supplikitDomainNameById: Record<number, string> = {
      1: 'fabricadeasternuturi.ro',
      4: 'fabrica-pucioasa.ro',
      8: 'asternuturi-pucioasa.ro',
      9: 'depozituldeasternuturi.ro',
    };
    const mailboxHost = String(input.mailboxEmail || '').includes('@')
      ? String(input.mailboxEmail).trim().toLowerCase().split('@')[1]
      : '';
    const mappedHost = input.authorizedDomainId
      ? supplikitDomainNameById[Number(input.authorizedDomainId)] || ''
      : '';

    const localDomain =
      (typeof this.findLocalDomainBySource === 'function'
        ? this.findLocalDomainBySource(
          input.storeUrl || mailboxHost || mappedHost,
          input.storeName || mailboxHost || mappedHost,
          localDomains,
        )
        : null) || null;
    const shopDomain =
      localDomain?.domain_name?.trim().toLowerCase()
      || this.normalizeHost(input.storeUrl || mailboxHost || mappedHost)
      || null;
    const domainId = localDomain ? Number(localDomain.id) : null;
    const occurredAt = input.occurredAt && !Number.isNaN(new Date(input.occurredAt).getTime())
      ? new Date(input.occurredAt)
      : new Date();

    let email = await this.emailRepository.findOne({ where: { email: normalizedEmail } });

    if (input.signalType === 'hard_bounce') {
      const update: Partial<Email> = {
        verificationStatus: VerificationStatus.INVALID,
        qualityScore: 0,
        hasValidSmtp: false,
        smtpResultCode: 'support_transactional_hard_bounce',
        smtpErrorMessage: (input.reason || 'Transactional hard bounce reported by SuppliKit Support').slice(0, 255),
        gmailCategory: 'bounce' as any,
        lastGmailScanDate: occurredAt,
        lastVerifiedAt: occurredAt,
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: email?.verificationStatus === VerificationStatus.UNSUBSCRIBED
          ? 'bounce_after_unsubscribe'
          : 'support_transactional_hard_bounce',
      };

      if (email) {
        await this.emailRepository.update(email.id, update);
      } else {
        email = await this.emailRepository.save(this.emailRepository.create({
          email: normalizedEmail,
          emailDomain: normalizedEmail.split('@')[1] || null,
          acquisitionSource: 'supplikit_support_bounce',
          acquisitionDate: occurredAt,
          ...update,
        }));
      }

      if (this.bounceRecoveryService?.createCandidateFromBounce) {
        await this.bounceRecoveryService
          .createCandidateFromBounce(normalizedEmail, {
            bouncedAt: occurredAt,
            source: 'gmail_bounce',
          })
          .catch((err) => this.logger.warn(`Bounce recovery candidate skipped for ${normalizedEmail}: ${err.message}`));
      }

      return {
        accepted: true,
        skipped: false,
        signalType: input.signalType,
        scope: 'global',
        email: normalizedEmail,
        shopDomain,
        domainId,
      };
    }

    if (input.signalType === 'abuse') {
      const update: Partial<Email> = {
        verificationStatus: VerificationStatus.RISKY,
        qualityScore: 0,
        smtpErrorMessage: (input.reason || 'Abuse reported by SuppliKit Support').slice(0, 255),
        gmailCategory: 'abuse' as any,
        lastGmailScanDate: occurredAt,
        lastVerifiedAt: occurredAt,
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: 'abuse_detected',
      };
      if (email) {
        await this.emailRepository.update(email.id, update);
      } else {
        email = await this.emailRepository.save(this.emailRepository.create({
          email: normalizedEmail,
          emailDomain: normalizedEmail.split('@')[1] || null,
          acquisitionSource: 'supplikit_support_abuse',
          acquisitionDate: occurredAt,
          ...update,
        }));
      }

      return {
        accepted: true,
        skipped: false,
        signalType: input.signalType,
        scope: 'global',
        email: normalizedEmail,
        shopDomain,
        domainId,
      };
    }

    // Per-store commercial unsubscribe
    if (!email) {
      email = await this.emailRepository.save(this.emailRepository.create({
        email: normalizedEmail,
        emailDomain: normalizedEmail.split('@')[1] || null,
        acquisitionSource: 'supplikit_support_unsubscribe',
        acquisitionDate: occurredAt,
        qualityScore: 0,
        lastGmailScanDate: occurredAt,
      }));
    }

    const consentResult = await this.marketingConsentService.record(
      {
        email: normalizedEmail,
        action: MarketingConsentAction.UNSUBSCRIBED,
        source: MarketingConsentSource.ACCOUNT,
        sourceEventId,
        shopDomain: shopDomain || undefined,
        domainId: domainId || undefined,
        occurredAt: occurredAt.toISOString(),
        metadata: {
          transport: 'supplikit_support_signal',
          ticketReference: input.ticketReference || null,
          mailboxEmail: input.mailboxEmail || null,
          reason: input.reason || null,
        },
      },
      input.actorEmail || `supplikit-support:${shopDomain || 'global'}`,
    );

    return {
      accepted: true,
      skipped: false,
      duplicate: consentResult.duplicate,
      signalType: input.signalType,
      scope: shopDomain ? 'store' : 'global',
      email: normalizedEmail,
      shopDomain,
      domainId,
    };
  }

  async getRecoverableMissingEmails(options: {
    daysBack?: number;
    limit?: number;
    domainId?: number;
  } = {}): Promise<RecoverableMissingEmailAudit> {
    const query = {
      daysBack: this.clampNumber(options.daysBack, 1, 3650, 365),
      limit: this.clampNumber(options.limit, 1, 5000, 250),
      domainId: this.clampNumber(options.domainId, 0, 1_000_000, 0),
    };

    if (this.hasApiConfig()) {
      try {
        return await this.enrichRecoverableMissingEmailAudit(
          await this.getApiRecoverableMissingEmails(query),
        );
      } catch (error) {
        if (!this.hasConnectionConfig()) {
          throw error;
        }

        this.logger.warn(
          `SuppliKit recoverable missing email API unavailable, falling back to DB: ${error.message}`,
        );
      }
    }

    if (!this.hasConnectionConfig()) {
      return {
        configured: false,
        source: 'none',
        daysBack: query.daysBack,
        totalMissingEmailOrders: 0,
        missingWithPhoneOrders: 0,
        recoverableOrders: 0,
        uniqueRecoverablePhones: 0,
        ambiguousPhones: 0,
        alreadyRecoveredOrders: 0,
        rows: [],
      };
    }

    const connection = await this.createSyncConnection();
    try {
      return await this.enrichRecoverableMissingEmailAudit(
        await this.getDbRecoverableMissingEmails(connection, query),
      );
    } finally {
      await connection.end();
    }
  }

  async recoverMissingEmailsByPhone(options: {
    daysBack?: number;
    limit?: number;
    domainId?: number;
    dryRun?: boolean;
  } = {}): Promise<RecoverableMissingEmailRecoveryResult> {
    const query = {
      daysBack: this.clampNumber(options.daysBack, 1, 3650, 365),
      limit: this.clampNumber(options.limit, 1, 5000, 250),
      domainId: this.clampNumber(options.domainId, 0, 1_000_000, 0),
      dryRun: options.dryRun !== false,
    };
    const audit = await this.getRecoverableMissingEmails(query);
    const localDomains = await this.domainRepository.find();
    const result: RecoverableMissingEmailRecoveryResult = {
      dryRun: query.dryRun,
      daysBack: query.daysBack,
      domainId: query.domainId,
      limit: query.limit,
      candidates: 0,
      skippedReview: 0,
      skippedInvalid: 0,
      skippedAlreadyRecovered: 0,
      customersCreated: 0,
      customersUpdated: 0,
      emailsCreated: 0,
      emailsLinked: 0,
      sourcesCreated: 0,
      duplicateSources: 0,
    };

    for (const row of audit.rows) {
      if (row.confidence !== 'high') {
        result.skippedReview++;
        continue;
      }

      await this.recoverSingleRow(row, result, query.dryRun, localDomains, true);
    }

    if (!query.dryRun) {
      this.logger.log(
        `Recovered ${result.candidates} high-confidence missing emails by phone (domain=${query.domainId || 'all'})`,
      );
    }

    return result;
  }

  async recoverMissingEmailByPhoneReview(options: {
    orderId: number;
    candidateEmail: string;
    daysBack?: number;
    domainId?: number;
    dryRun?: boolean;
  }): Promise<RecoverableMissingEmailRecoveryResult> {
    const query = {
      daysBack: this.clampNumber(options.daysBack, 1, 3650, 365),
      limit: 5000,
      domainId: this.clampNumber(options.domainId, 0, 1_000_000, 0),
      dryRun: options.dryRun !== false,
    };
    const audit = await this.getRecoverableMissingEmails(query);
    const localDomains = await this.domainRepository.find();
    const result = this.createRecoveryResult(query);
    const candidateEmail = String(options.candidateEmail || '').trim().toLowerCase();
    const row = audit.rows.find(
      (candidate) =>
        candidate.orderId === Number(options.orderId) &&
        candidate.candidateEmail?.trim().toLowerCase() === candidateEmail,
    );

    if (!row) {
      result.skippedInvalid++;
      return result;
    }

    const rowsToRecover = audit.rows.filter(
      (candidate) =>
        candidate.normalizedPhone === row.normalizedPhone &&
        candidate.candidateEmail?.trim().toLowerCase() === candidateEmail,
    );

    for (const candidate of rowsToRecover) {
      await this.recoverSingleRow(candidate, result, query.dryRun, localDomains, false);
    }

    return result;
  }

  @Cron('*/15 * * * *', {
    name: 'inventorypal-supplikit-customer-import',
    timeZone: 'Europe/Bucharest',
  })
  async handleScheduledInventoryPalImport(): Promise<void> {
    if (!shouldRunHttpApi()) {
      return;
    }

    // Reconcile webhook and manual jobs even when scheduled auto-import is off.
    await this.reconcileStaleImportJobs();

    if (!this.isAutoImportEnabled() || !this.hasSyncSourceConfig()) {
      return;
    }

    const activeJob = await this.findActiveInventoryPalJob();
    if (activeJob) {
      this.logger.warn(
        `Skipping scheduled InventoryPal import because job ${activeJob.id} is ${activeJob.status}`,
      );
      return;
    }

    const daysBack = this.clampNumber(
      this.configService.get<string>('INVENTORYPAL_AUTO_IMPORT_DAYS_BACK'),
      1,
      30,
      1,
    );
    const limit = this.clampNumber(
      this.configService.get<string>('INVENTORYPAL_AUTO_IMPORT_LIMIT'),
      1,
      50000,
      5000,
    );

    try {
      const job = await this.startInventoryPalImport({
        daysBack,
        limit,
        trigger: 'scheduled',
      });
      this.logger.log(`Scheduled InventoryPal import job ${job.id} queued`);
    } catch (error) {
      this.logger.error(`Failed to queue scheduled InventoryPal import: ${error.message}`, error.stack);
    }
  }

  async processInventoryPalImport(
    jobId: number,
    options: { daysBack: number; limit: number; trigger?: InventoryPalImportTrigger },
  ): Promise<void> {
    if (!this.hasSyncSourceConfig()) {
      throw new Error('InventoryPal SuppliKit API or DB configuration is missing');
    }

    await this.importJobRepository.update(jobId, {
      status: ImportJobStatus.RUNNING,
      startedAt: new Date(),
    });
    await this.markSyncRunning(jobId, options);

    const { rows, domainMap } = await this.loadSyncRows(options);
    const localDomains = await this.domainRepository.find();

    await this.importJobRepository.update(jobId, {
      totalFiles: 1,
      processedFiles: 0,
      totalRecords: rows.length,
    });

    const seenEmailDomains = new Set<string>();
    let processedRecords = 0;
    let importedEmails = 0;
    let duplicateEmails = 0;
    let invalidEmails = 0;
    let customersImported = 0;
    let customersUpdated = 0;
    let emailsLinked = 0;

    for (const row of rows) {
      processedRecords++;

      const rawEmail = row.customerEmail?.trim().toLowerCase();
      const sourceIdentifier = `supplikit_order_${row.id}`;
      const intakeDecision = await this.validationIntakeGateService.prepareImportCandidate(
        {
          email: rawEmail || '',
          firstName: row.customerFirstName || undefined,
          lastName: row.customerLastName || undefined,
          phone: row.customerPhone || undefined,
          acquisitionSource: 'supplikit_orders',
          acquisitionDate: row.dateCreated ? new Date(row.dateCreated) : new Date(),
          funnelStage: row.status || undefined,
        },
        ImportSourceType.INVENTORYPAL_ORDER,
        sourceIdentifier,
      );
      const email = intakeDecision.normalizedEmail || rawEmail;

      if (!this.isImportableEmail(email) || !intakeDecision.accepted) {
        invalidEmails++;
        continue;
      }

      if (rawEmail && email !== rawEmail) {
        await this.customersService.migrateCustomerEmailIfAvailable(rawEmail, email);
      }

      const rowDomainKey = `${email}:${row.authorizedDomainId || this.normalizeHost(row.storeUrl || '') || 'unknown'}`;
      if (seenEmailDomains.has(rowDomainKey)) {
        duplicateEmails++;
        continue;
      }

      seenEmailDomains.add(rowDomainKey);

      const existingCustomer = await this.customersService.findByEmail(email);
      const existingEmailBeforeOrder = await this.emailRepository.findOne({ where: { email } });
      if (existingCustomer) {
        customersUpdated++;
      } else {
        customersImported++;
      }

      const address = this.parseAddress(row.billingAddress);
      const localDomain = this.findLocalDomain(row, domainMap, localDomains);
      const paymentMethod = this.mapPaymentMethod(row.paymentMethod);

      const customer = await this.customersService.upsert({
        email,
        firstName: row.customerFirstName || this.readString(address, 'firstName') || this.readString(address, 'first_name'),
        lastName: row.customerLastName || this.readString(address, 'lastName') || this.readString(address, 'last_name'),
        phone: row.customerPhone || this.readString(address, 'phone'),
        company: this.readString(address, 'company'),
        address_1: this.readString(address, 'address1') || this.readString(address, 'address_1'),
        address_2: this.readString(address, 'address2') || this.readString(address, 'address_2'),
        city: this.readString(address, 'city'),
        state: this.readString(address, 'state'),
        postcode: this.readString(address, 'postcode'),
        country: this.readString(address, 'country'),
        preferredPaymentMethod: paymentMethod,
        primaryDomainId: existingCustomer?.primary_domain_id || localDomain?.id,
        woocommerceCustomerId: row.woocommerceOrderId?.toString(),
      });

      if (localDomain) {
        const existingOrderSource = this.emailSourceRepository?.findOne
          ? await this.emailSourceRepository.findOne({
            where: {
              sourceType: ImportSourceType.INVENTORYPAL_ORDER,
              sourceIdentifier,
            },
          })
          : null;
        await this.customersService.associateWithDomain(customer.id, localDomain.id, {
          woocommerceCustomerId: row.woocommerceOrderId?.toString(),
          orderCount: Number(row.orderCount || 1),
          totalSpent: Number(row.totalSpent ?? row.total ?? 0),
          firstOrderDate: this.toDate(row.firstOrderDate || row.dateCreated),
          lastOrderDate: this.toDate(row.lastOrderDate || row.dateCreated),
          isNewOrderIncrement: !existingOrderSource,
          singleOrderTotal: Number(row.total ?? 0),
        });
      }

      const emailResult = await this.emailsService.bulkCreate(
        [this.toEmailDto(row, email, localDomain?.domain_name)],
        ImportSourceType.INVENTORYPAL_ORDER,
        sourceIdentifier,
      );

      importedEmails += emailResult.imported;
      duplicateEmails += emailResult.duplicates;
      invalidEmails += emailResult.errors;

      const updateResult = await this.emailRepository.update({ email }, { customerId: customer.id });
      emailsLinked += updateResult.affected || 0;
      if (existingEmailBeforeOrder && !existingEmailBeforeOrder.customerId) {
        await this.markCustomerRecovered({
          email: existingEmailBeforeOrder,
          customerId: customer.id,
          sourceIdentifier,
          orderReference: row.id,
          shopDomain: localDomain?.domain_name || this.normalizeHost(row.storeUrl || ''),
          occurredAt: row.dateCreated,
          metadata: {
            authorizedDomainId: row.authorizedDomainId || null,
            woocommerceOrderId: row.woocommerceOrderId || null,
            importJobId: jobId,
          },
        });
      }
      await this.validationIntakeGateService.queueValidation(email, {
        trigger: 'supplikit_order_import',
      });

      if (processedRecords % 100 === 0) {
        await this.importJobRepository.update(jobId, {
          processedRecords,
          importedEmails,
          duplicateEmails,
          invalidEmails,
        });
      }
    }

    const consentResult = await this.reconcileMarketingConsentEvents(options);

    await this.importJobRepository.update(jobId, {
      status: ImportJobStatus.COMPLETED,
      completedAt: new Date(),
      processedFiles: 1,
      processedRecords,
      importedEmails,
      duplicateEmails,
      invalidEmails,
    });
    await this.markSyncSucceeded(jobId, rows, {
      processedRecords,
      importedEmails,
      duplicateEmails,
      invalidEmails,
      options,
    });

    this.logger.log(
      `InventoryPal import job ${jobId} completed: ${customersImported} customers created, ${customersUpdated} updated, ${importedEmails} emails created, ${emailsLinked} linked, ${consentResult.recorded} consent events recorded, ${consentResult.duplicates} duplicate consent events, ${consentResult.skipped} consent events skipped`,
    );

    if (options.trigger !== 'webhook') {
      await this.runAutomaticRecoverableEmailGate(jobId, options);
    }
  }

  async handleQueuedImportFailure(
    jobId: number,
    errorMessage: string,
    finalAttempt: boolean,
  ): Promise<void> {
    if (finalAttempt) {
      await this.markSyncFailed(jobId, errorMessage);
      await this.markJobFailed(jobId, errorMessage);
      return;
    }

    await this.importJobRepository.update(jobId, {
      status: ImportJobStatus.PENDING,
      completedAt: null,
      errorMessage: `Retry scheduled after worker error: ${errorMessage}`,
    });
  }

  async reconcileStaleImportJobs(thresholdMinutes = this.staleJobThresholdMinutes): Promise<number> {
    const cutoff = new Date(Date.now() - thresholdMinutes * 60 * 1000);
    const candidates = await this.importJobRepository
      .createQueryBuilder()
      .select()
      .where('status IN (:...statuses)', {
        statuses: [ImportJobStatus.PENDING, ImportJobStatus.RUNNING],
      })
      .andWhere('sourceType = :sourceType', {
        sourceType: ImportJobSourceType.INVENTORYPAL,
      })
      .andWhere('COALESCE(startedAt, createdAt) < :cutoff', { cutoff })
      .andWhere('completedAt IS NULL')
      .getMany();

    if (candidates.length === 0) {
      return 0;
    }

    const staleJobIds: number[] = [];
    for (const candidate of candidates) {
      if (!(await this.hasDurableQueueWork(candidate.id))) {
        staleJobIds.push(candidate.id);
      }
    }

    if (staleJobIds.length === 0) {
      this.logger.warn(
        `Kept ${candidates.length} old InventoryPal job(s) active because Redis still owns their work`,
      );
      return 0;
    }

    const result = await this.importJobRepository
      .createQueryBuilder()
      .update(ImportJob)
      .set({
        status: ImportJobStatus.FAILED,
        completedAt: new Date(),
        errorMessage: `Marked failed automatically: stale import job exceeded ${thresholdMinutes} minutes without durable queue work.`,
      })
      .whereInIds(staleJobIds)
      .andWhere('status IN (:...statuses)', {
        statuses: [ImportJobStatus.PENDING, ImportJobStatus.RUNNING],
      })
      .andWhere('sourceType = :sourceType', {
        sourceType: ImportJobSourceType.INVENTORYPAL,
      })
      .andWhere('completedAt IS NULL')
      .execute();

    const affected = result.affected || 0;
    if (affected > 0) {
      this.logger.warn(`Marked ${affected} stale import job(s) as failed`);
      await this.markSyncFailed(
        undefined,
        `Marked ${affected} stale import job(s) as failed after exceeding ${thresholdMinutes} minutes`,
      );
    }

    return affected;
  }

  private async hasDurableQueueWork(importJobId: number): Promise<boolean> {
    let queueJob: Job<InventoryPalImportJobData> | undefined;

    try {
      queueJob = await this.inventoryPalImportQueue.getJob(
        getInventoryPalQueueJobId(importJobId),
      );
    } catch (error) {
      this.logger.warn(
        `Could not inspect durable queue state for InventoryPal import ${importJobId}: ${error.message}`,
      );
      return true;
    }

    if (!queueJob) {
      return false;
    }

    try {
      const state = await queueJob.getState();
      return ['active', 'waiting', 'delayed', 'prioritized', 'waiting-children'].includes(state);
    } catch (error) {
      this.logger.warn(
        `Could not read durable queue job state for InventoryPal import ${importJobId}: ${error.message}`,
      );
      return true;
    }
  }

  private async getOrCreateSyncState(): Promise<SyncState> {
    const existing = await this.syncStateRepository.findOne({
      where: { syncKey: this.syncKey },
    });

    if (existing) {
      return existing;
    }

    const latestCompletedJob = await this.importJobRepository.findOne({
      where: {
        sourceType: ImportJobSourceType.INVENTORYPAL,
        status: ImportJobStatus.COMPLETED,
      },
      order: { completedAt: 'DESC', createdAt: 'DESC' },
    });

    return this.syncStateRepository.save(
      this.syncStateRepository.create({
        syncKey: this.syncKey,
        sourceType: ImportJobSourceType.INVENTORYPAL,
        status: 'idle',
        lastAttemptedSyncAt: latestCompletedJob?.startedAt || null,
        lastSuccessfulSyncAt: latestCompletedJob?.completedAt || null,
        lastCompletedAt: latestCompletedJob?.completedAt || null,
        lastJobId: latestCompletedJob?.id || null,
        lastRowsSeen: latestCompletedJob?.totalRecords || 0,
        lastImportedEmails: latestCompletedJob?.importedEmails || 0,
        lastDuplicateEmails: latestCompletedJob?.duplicateEmails || 0,
        lastInvalidEmails: latestCompletedJob?.invalidEmails || 0,
        overlapDays: this.getReconciliationOverlapDays(),
        maxRecoveryDays: this.getReconciliationMaxDays(),
        metadata: latestCompletedJob
          ? { bootstrappedFromImportJobId: latestCompletedJob.id }
          : null,
      }),
    );
  }

  private getReconciliationOverlapDays(): number {
    return this.clampNumber(
      this.configService.get<string>('INVENTORYPAL_RECONCILIATION_OVERLAP_DAYS'),
      1,
      30,
      7,
    );
  }

  private getReconciliationMaxDays(): number {
    return this.clampNumber(
      this.configService.get<string>('INVENTORYPAL_RECONCILIATION_MAX_DAYS'),
      7,
      3650,
      365,
    );
  }

  private async getReconciledDaysBack(requestedDaysBack: number): Promise<number> {
    const state = await this.getOrCreateSyncState();
    const overlapDays = this.getReconciliationOverlapDays();
    const maxRecoveryDays = this.getReconciliationMaxDays();
    const safeRequestedDaysBack = this.clampNumber(
      requestedDaysBack,
      1,
      maxRecoveryDays,
      requestedDaysBack,
    );

    if (!state.lastSuccessfulSyncAt) {
      return safeRequestedDaysBack;
    }

    const msPerDay = 24 * 60 * 60 * 1000;
    const elapsedMs = Math.max(0, Date.now() - new Date(state.lastSuccessfulSyncAt).getTime());
    if (elapsedMs <= safeRequestedDaysBack * msPerDay) {
      return safeRequestedDaysBack;
    }

    const elapsedDays = Math.ceil(elapsedMs / msPerDay);

    return this.clampNumber(
      Math.max(safeRequestedDaysBack, elapsedDays + overlapDays),
      1,
      maxRecoveryDays,
      safeRequestedDaysBack,
    );
  }

  private async getSyncStateSummary(requestedDaysBack: number): Promise<SyncOverview['syncState']> {
    const state = await this.syncStateRepository.findOne({ where: { syncKey: this.syncKey } });
    const nextDaysBack = await this.getReconciledDaysBack(requestedDaysBack);

    if (!state) {
      return {
        status: 'idle',
        lastAttemptedSyncAt: null,
        lastSuccessfulSyncAt: null,
        lastOrderDate: null,
        lastJobId: null,
        overlapDays: this.getReconciliationOverlapDays(),
        maxRecoveryDays: this.getReconciliationMaxDays(),
        nextDaysBack,
        lastErrorMessage: null,
      };
    }

    return {
      status: state.status,
      lastAttemptedSyncAt: state.lastAttemptedSyncAt || null,
      lastSuccessfulSyncAt: state.lastSuccessfulSyncAt || null,
      lastOrderDate: state.lastOrderDate || null,
      lastJobId: state.lastJobId || null,
      overlapDays: state.overlapDays || this.getReconciliationOverlapDays(),
      maxRecoveryDays: state.maxRecoveryDays || this.getReconciliationMaxDays(),
      nextDaysBack,
      lastErrorMessage: state.lastErrorMessage || null,
    };
  }

  private async markSyncRunning(
    jobId: number,
    options: { daysBack: number; limit: number },
  ): Promise<void> {
    const state = await this.getOrCreateSyncState();
    await this.syncStateRepository.update(state.id, {
      status: 'running',
      lastAttemptedSyncAt: new Date(),
      lastJobId: jobId,
      overlapDays: this.getReconciliationOverlapDays(),
      maxRecoveryDays: this.getReconciliationMaxDays(),
      lastErrorMessage: null,
      metadata: {
        ...(state.metadata || {}),
        lastRequestedDaysBack: options.daysBack,
        lastRequestedLimit: options.limit,
      },
    });
  }

  private async markSyncSucceeded(
    jobId: number,
    rows: SyncOrderRow[],
    result: {
      processedRecords: number;
      importedEmails: number;
      duplicateEmails: number;
      invalidEmails: number;
      options: { daysBack: number; limit: number };
    },
  ): Promise<void> {
    const state = await this.getOrCreateSyncState();
    const newest = rows.reduce<SyncOrderRow | null>((current, row) => {
      if (!current) {
        return row;
      }

      const currentDate = this.toDate(current.lastOrderDate || current.dateCreated)?.getTime() || 0;
      const rowDate = this.toDate(row.lastOrderDate || row.dateCreated)?.getTime() || 0;

      if (rowDate > currentDate) {
        return row;
      }

      if (rowDate === currentDate && Number(row.id || 0) > Number(current.id || 0)) {
        return row;
      }

      return current;
    }, null);
    const now = new Date();

    await this.syncStateRepository.update(state.id, {
      status: 'idle',
      lastSuccessfulSyncAt: now,
      lastCompletedAt: now,
      lastOrderDate: newest
        ? this.toDate(newest.lastOrderDate || newest.dateCreated) || state.lastOrderDate
        : state.lastOrderDate,
      lastOrderId: newest?.id || state.lastOrderId,
      lastJobId: jobId,
      lastRowsSeen: rows.length,
      lastImportedEmails: result.importedEmails,
      lastDuplicateEmails: result.duplicateEmails,
      lastInvalidEmails: result.invalidEmails,
      overlapDays: this.getReconciliationOverlapDays(),
      maxRecoveryDays: this.getReconciliationMaxDays(),
      lastErrorMessage: null,
      metadata: {
        ...(state.metadata || {}),
        processedRecords: result.processedRecords,
        effectiveDaysBack: result.options.daysBack,
        effectiveLimit: result.options.limit,
      },
    });
  }

  private async markSyncFailed(jobId: number | undefined, errorMessage: string): Promise<void> {
    const state = await this.getOrCreateSyncState();
    await this.syncStateRepository.update(state.id, {
      status: 'failed',
      lastCompletedAt: new Date(),
      lastJobId: jobId || state.lastJobId,
      lastErrorMessage: errorMessage,
      overlapDays: this.getReconciliationOverlapDays(),
      maxRecoveryDays: this.getReconciliationMaxDays(),
    });
  }

  private async runAutomaticRecoverableEmailGate(
    jobId: number,
    options: { daysBack: number; limit: number },
  ): Promise<void> {
    if (this.configService.get<string>('INVENTORYPAL_AUTO_RECOVER_MISSING_EMAILS') === 'false') {
      return;
    }

    try {
      const result = await this.recoverMissingEmailsByPhone({
        daysBack: options.daysBack,
        limit: Math.min(options.limit || 5000, 5000),
        dryRun: false,
      });

      this.logger.log(
        `InventoryPal import job ${jobId} quality gate: recovered ${result.candidates} high-confidence missing emails, skipped ${result.skippedReview} review, ${result.skippedInvalid} invalid/test, ${result.skippedAlreadyRecovered} already recovered`,
      );
    } catch (error) {
      this.logger.warn(
        `InventoryPal import job ${jobId} quality gate recovery skipped: ${error.message}`,
      );
    }
  }

  private createRecoveryResult(query: {
    dryRun: boolean;
    daysBack: number;
    domainId: number;
    limit: number;
  }): RecoverableMissingEmailRecoveryResult {
    return {
      dryRun: query.dryRun,
      daysBack: query.daysBack,
      domainId: query.domainId,
      limit: query.limit,
      candidates: 0,
      skippedReview: 0,
      skippedInvalid: 0,
      skippedAlreadyRecovered: 0,
      customersCreated: 0,
      customersUpdated: 0,
      emailsCreated: 0,
      emailsLinked: 0,
      sourcesCreated: 0,
      duplicateSources: 0,
    };
  }

  private async recoverSingleRow(
    row: RecoverableMissingEmailRow,
    result: RecoverableMissingEmailRecoveryResult,
    dryRun: boolean,
    localDomains: Domain[],
    requireSingleCandidateEmail: boolean,
  ): Promise<void> {
    if (row.alreadyRecovered) {
      result.skippedAlreadyRecovered++;
      return;
    }

    const originalEmail = row.candidateEmail?.trim().toLowerCase();
    const email = this.getEffectiveRecoverableEmail(row);
    const externallyValidatedOriginal = originalEmail && originalEmail !== email
      ? await this.emailRepository.findOne({ where: { email: originalEmail } })
      : null;
    const canInheritExternalValidation = this.canInheritRecoveredExternalValidation(
      externallyValidatedOriginal,
    );
    const name = this.splitName(row.customerName || row.candidateName);
    const sourceIdentifier = this.getRecoveredSourceIdentifier(row);

    const recoveredEmailData = {
      email: email || '',
      firstName: name.firstName,
      lastName: name.lastName,
      phone: row.phone || row.normalizedPhone,
      acquisitionSource: this.getRecoveredAcquisitionSource(row),
      acquisitionDate: row.orderDate || new Date(),
      funnelStage: row.status || undefined,
    };
    const intakeDecision = dryRun
      ? await this.validationIntakeGateService.evaluate(email)
      : await this.validationIntakeGateService.prepareImportCandidate(
          recoveredEmailData,
          ImportSourceType.INVENTORYPAL_ORDER,
          sourceIdentifier,
        );

    if (
      !this.isImportableEmail(email) ||
      (requireSingleCandidateEmail && row.candidateEmailsForPhone !== 1) ||
      !intakeDecision.accepted
    ) {
      result.skippedInvalid++;
      return;
    }

    result.candidates++;
    const existingCustomer = await this.customersService.findByEmail(email);
    const existingEmail = await this.emailRepository.findOne({ where: { email } });
    const localDomain = this.findLocalDomain(
      {
        authorizedDomainId: row.authorizedDomainId,
        storeUrl: row.storeUrl,
      } as SyncOrderRow,
      new Map([[row.authorizedDomainId, row.storeUrl || '']]),
      localDomains,
    );
    const existingSource = existingEmail
      ? await this.emailSourceRepository.findOne({
          where: {
            emailId: existingEmail.id,
            sourceType: ImportSourceType.INVENTORYPAL_ORDER,
            sourceIdentifier,
          },
        })
      : null;

    if (!existingCustomer) {
      result.customersCreated++;
    } else {
      result.customersUpdated++;
    }

    if (!existingEmail) {
      result.emailsCreated++;
    }

    if (!existingEmail?.customerId || existingEmail.customerId !== existingCustomer?.id) {
      result.emailsLinked++;
    }

    if (existingSource) {
      result.duplicateSources++;
    } else {
      result.sourcesCreated++;
    }

    if (dryRun) {
      return;
    }

    const customer = await this.customersService.upsert({
      email,
      firstName: name.firstName,
      lastName: name.lastName,
      phone: row.phone || row.normalizedPhone,
      primaryDomainId: existingCustomer?.primary_domain_id || localDomain?.id,
    });

    const savedEmail =
      existingEmail ||
      (await this.emailRepository.save(
        this.emailRepository.create({
          email,
          emailDomain: email.split('@')[1] || null,
          customerId: customer.id,
          firstName: name.firstName,
          lastName: name.lastName,
          phone: row.phone || row.normalizedPhone,
          acquisitionSource: this.getRecoveredAcquisitionSource(row),
          acquisitionDate: row.orderDate || new Date(),
          funnelStage: row.status || undefined,
          ...(canInheritExternalValidation
            ? {
                verificationStatus: VerificationStatus.VALID,
                qualityScore: Number(externallyValidatedOriginal.qualityScore || 95),
                hasValidSyntax: true,
                hasValidDns: true,
                hasValidSmtp: true,
                isDisposable: false,
                hasTypo: false,
                sendEligibility: SendEligibility.SAFE_TO_SEND,
                doNotSendReason: null,
                lastValidationSource: externallyValidatedOriginal.lastValidationSource,
                lastValidationAt: externallyValidatedOriginal.lastValidationAt || new Date(),
                lastVerifiedAt: externallyValidatedOriginal.lastVerifiedAt || new Date(),
                smtpErrorMessage: `Promoted from externally validated typo correction of ${originalEmail}`,
              }
            : this.sendEligibilityService.buildUpdate({
                email,
                verificationStatus: VerificationStatus.PENDING,
                qualityScore: 0,
              })),
        }),
      ));

    if (savedEmail.customerId !== customer.id) {
      await this.emailRepository.update(savedEmail.id, {
        customerId: customer.id,
        ...this.sendEligibilityService.buildUpdate({
          email: savedEmail.email,
          emailDomain: savedEmail.emailDomain,
          verificationStatus: savedEmail.verificationStatus,
          qualityScore: Number(savedEmail.qualityScore || 0),
          gmailCategory: savedEmail.gmailCategory,
          hasTypo: savedEmail.hasTypo,
          typoResolutionStatus: savedEmail.typoResolutionStatus,
          isDisposable: savedEmail.isDisposable,
          isRoleBased: savedEmail.isRoleBased,
          hasValidSyntax: savedEmail.hasValidSyntax,
          hasValidDns: savedEmail.hasValidDns,
          hasValidSmtp: savedEmail.hasValidSmtp,
        }),
      });
    }

    if (existingEmail && !existingEmail.customerId) {
      await this.markCustomerRecovered({
        email: existingEmail,
        customerId: customer.id,
        sourceIdentifier,
        orderReference: row.orderId,
        shopDomain: row.storeName || this.normalizeHost(row.storeUrl || ''),
        occurredAt: row.orderDate,
        metadata: {
          recoveryMethod: 'phone_order_match',
          candidateOrderId: row.candidateOrderId || null,
          authorizedDomainId: row.authorizedDomainId || null,
        },
      });
    }

    if (!existingSource) {
      await this.emailSourceRepository.save({
        emailId: savedEmail.id,
        sourceType: ImportSourceType.INVENTORYPAL_ORDER,
        sourceIdentifier,
        consentGiven: false,
        consentTimestamp: row.orderDate || new Date(),
      });
    }

    if (!canInheritExternalValidation) {
      await this.validationIntakeGateService.queueValidation(email, {
        trigger: 'supplikit_recovery',
      });
    }
  }

  private async loadSyncRows(options: { daysBack: number; limit: number }): Promise<{
    rows: SyncOrderRow[];
    domainMap: Map<number, string>;
  }> {
    if (this.hasApiConfig()) {
      const rows = await this.fetchRowsFromApi(options);
      return {
        rows,
        domainMap: new Map(rows.map((row) => [Number(row.authorizedDomainId), String(row.storeUrl || '')])),
      };
    }

    const connection = await this.createSyncConnection();
    try {
      return {
        rows: await this.fetchRecentOrders(connection, options),
        domainMap: await this.getDomainMap(connection),
      };
    } finally {
      await connection.end();
    }
  }

  private async reconcileMarketingConsentEvents(options: { daysBack: number; limit: number }) {
    const empty = { recorded: 0, duplicates: 0, skipped: 0 };
    if (this.configService.get<string>('INVENTORYPAL_CONSENT_IMPORT_ENABLED') !== 'true') {
      return empty;
    }

    try {
      const localDomains = (this.domainRepository?.find
        ? await this.domainRepository.find()
        : null) || [];
      const events = this.hasApiConfig()
        ? await this.fetchConsentEventsFromApi(options)
        : await this.fetchConsentEventsFromDatabase(options);
      const result = { ...empty };

      for (const event of events) {
        const rawEmail = event.email.trim().toLowerCase();
        const evaluated = this.validationIntakeGateService?.evaluate
          ? await this.validationIntakeGateService.evaluate(rawEmail)
          : null;
        const email =
          evaluated?.decision === 'auto_corrected_domain_typo' && evaluated.normalizedEmail
            ? evaluated.normalizedEmail
            : rawEmail;
        const localDomain = typeof this.findLocalDomainBySource === 'function'
          ? this.findLocalDomainBySource(
            event.storeUrl || '',
            event.storeName,
            localDomains,
          )
          : null;
        const shopDomain = localDomain?.domain_name?.trim().toLowerCase()
          || [event.storeUrl, event.storeName]
            .map((value) => this.normalizeHost(value || ''))
            .find((value) => value.includes('.') && !value.includes(' '))
          || '';
        if (
          !this.isImportableEmail(email)
          || !shopDomain
          || !event.policyVersion.trim()
          || !event.noticeText.trim()
        ) {
          result.skipped++;
          continue;
        }

        const platform = event.platform
          || (String(event.storeUrl || '').toLowerCase().includes('myshopify.com') ? 'shopify' : 'woocommerce');

        try {
          const recorded = await this.marketingConsentService.record({
            email,
            action: event.granted
              ? MarketingConsentAction.CONSENT_GRANTED
              : MarketingConsentAction.CONSENT_NOT_GRANTED,
            source: MarketingConsentSource.CHECKOUT,
            sourceEventId: event.sourceEventId,
            legalBasis: event.granted
              ? MarketingConsentLegalBasis.CONSENT
              : MarketingConsentLegalBasis.NONE,
            shopDomain,
            domainId: localDomain ? Number(localDomain.id) : undefined,
            orderReference: event.orderNumber || String(event.orderId),
            policyVersion: event.policyVersion,
            noticeText: event.noticeText,
            ipAddress: event.ipAddress || undefined,
            userAgent: event.userAgent || undefined,
            occurredAt: new Date(event.occurredAt).toISOString(),
            metadata: {
              platform,
              transport: 'supplikit_order_reconciliation',
              supplikitOrderId: event.orderId,
              authorizedDomainId: event.authorizedDomainId,
            },
          }, `supplikit:${shopDomain}`);
          if (recorded.duplicate) result.duplicates++;
          else result.recorded++;
        } catch (error) {
          result.skipped++;
          this.logger.warn(
            `SuppliKit consent event ${event.sourceEventId} skipped: ${error.message}`,
          );
        }
      }

      return result;
    } catch (error) {
      this.logger.warn(`SuppliKit consent reconciliation skipped: ${error.message}`);
      return empty;
    }
  }

  private async fetchConsentEventsFromApi(
    options: { daysBack: number; limit: number },
  ): Promise<SyncConsentEventRow[]> {
    const rows: SyncConsentEventRow[] = [];
    const pageSize = Math.min(1000, Math.max(1, options.limit));
    let offset = 0;
    let hasMore = true;

    while (rows.length < options.limit && hasMore) {
      const endpoint = new URL(`${this.getApiBaseUrl()}/consent-events`);
      endpoint.searchParams.set('daysBack', String(options.daysBack));
      endpoint.searchParams.set('limit', String(Math.min(pageSize, options.limit - rows.length)));
      endpoint.searchParams.set('offset', String(offset));
      const payload = await this.requestSuppliKitApi(endpoint);
      const batch = Array.isArray(payload.data) ? payload.data : [];
      rows.push(...batch.map((row) => this.mapConsentEventRow(row)));
      const pagination = payload.pagination || {};
      hasMore = Boolean(pagination.hasMore);
      offset = Number(pagination.nextOffset ?? offset + batch.length);
      if (!batch.length) hasMore = false;
    }

    return rows;
  }

  private async fetchConsentEventsFromDatabase(
    options: { daysBack: number; limit: number },
  ): Promise<SyncConsentEventRow[]> {
    const connection = await this.createSyncConnection();
    try {
      const [rows] = await connection.query(
        `
          SELECT
            o.id AS orderId,
            o.authorizedDomainId,
            ad.store_url AS storeUrl,
            ad.store_name AS storeName,
            ad.platform AS platform,
            o.customerEmail AS email,
            o.orderNumber,
            o.dateCreated AS occurredAt,
            o.rawData
          FROM \`order\` o
          LEFT JOIN authorized_domains ad ON ad.id = o.authorizedDomainId
          WHERE o.orderType = 'order'
            AND o.dateCreated >= DATE_SUB(NOW(), INTERVAL ? DAY)
            AND (
              CAST(o.rawData AS CHAR) LIKE '%_mailpal_marketing_consent%'
              OR CAST(o.rawData AS CHAR) LIKE '%buyer_accepts_marketing%'
              OR CAST(o.rawData AS CHAR) LIKE '%customerAcceptsMarketing%'
            )
          ORDER BY o.dateCreated ASC, o.id ASC
          LIMIT ?
        `,
        [options.daysBack, options.limit],
      );
      return (rows as any[])
        .map((row) => this.mapDatabaseConsentEventRow(row))
        .filter((row): row is SyncConsentEventRow => Boolean(row));
    } finally {
      await connection.end();
    }
  }

  private mapDatabaseConsentEventRow(row: any): SyncConsentEventRow | null {
    const rawData = this.parseAddress(row.rawData) || {};
    const meta = new Map<string, unknown>();
    for (const item of Array.isArray(rawData.meta_data) ? rawData.meta_data : []) {
      if (item?.key) meta.set(String(item.key), item.value);
    }
    const consent = meta.get('_mailpal_marketing_consent')
      ?? rawData._mailpal_marketing_consent
      ?? rawData.buyer_accepts_marketing
      ?? rawData.customerAcceptsMarketing;
    if (consent === undefined || consent === null || consent === '') return null;
    const isShopify = row.platform === 'shopify' || rawData.shopify_payload === true;
    return this.mapConsentEventRow({
      ...row,
      granted: consent === true || ['1', 'yes', 'true'].includes(String(consent).toLowerCase()),
      policyVersion: meta.get('_mailpal_consent_policy_version')
        ?? rawData._mailpal_consent_policy_version
        ?? (isShopify ? 'shopify-checkout-v1' : ''),
      noticeText: meta.get('_mailpal_consent_notice_text')
        ?? rawData._mailpal_consent_notice_text
        ?? (isShopify ? 'Shopify checkout email marketing consent (Trimite-mi noutăți și oferte pe e-mail)' : ''),
      ipAddress: rawData.customer_ip_address
        || rawData._customer_ip_address
        || meta.get('_shopify_client_browser_ip'),
      userAgent: rawData.customer_user_agent
        || rawData._customer_user_agent
        || meta.get('_shopify_client_user_agent'),
      sourceEventId: `supplikit-order-${row.orderId}-marketing-consent`,
    });
  }

  private mapConsentEventRow(row: any): SyncConsentEventRow {
    return {
      orderId: Number(row.orderId || row.id || 0),
      authorizedDomainId: Number(row.authorizedDomainId || row.domainId || 0),
      storeUrl: row.storeUrl || null,
      storeName: row.storeName || null,
      platform: row.platform || null,
      email: String(row.email || row.customerEmail || ''),
      orderNumber: String(row.orderNumber || ''),
      granted: row.granted === true || ['1', 'yes', 'true'].includes(String(row.granted).toLowerCase()),
      policyVersion: String(row.policyVersion || ''),
      noticeText: String(row.noticeText || ''),
      occurredAt: row.occurredAt || row.dateCreated || new Date(),
      ipAddress: row.ipAddress || null,
      userAgent: row.userAgent || null,
      sourceEventId: String(row.sourceEventId || `supplikit-order-${row.orderId || row.id}-marketing-consent`),
    };
  }

  private async fetchRecentOrders(
    connection: Connection,
    options: { daysBack: number; limit: number },
  ): Promise<SyncOrderRow[]> {
    const [rows] = await connection.query(
      `
        SELECT
          latest.id,
          latest.authorizedDomainId,
          ad.store_url AS storeUrl,
          ad.store_name AS storeName,
          ad.platform AS platform,
          latest.woocommerceOrderId,
          latest.orderNumber,
          latest.status,
          latest.total,
          aggregateRows.orderCount,
          aggregateRows.totalSpent,
          latest.customerEmail,
          latest.customerPhone,
          latest.customerFirstName,
          latest.customerLastName,
          latest.paymentMethod,
          latest.billingAddress,
          latest.dateCreated,
          aggregateRows.firstOrderDate,
          aggregateRows.lastOrderDate
        FROM (
          SELECT
            LOWER(TRIM(o.customerEmail)) AS normalizedEmail,
            o.authorizedDomainId,
            MAX(o.id) AS latestOrderId,
            COUNT(*) AS orderCount,
            SUM(CAST(o.total AS DECIMAL(12,2))) AS totalSpent,
            MIN(COALESCE(o.dateCreated, o.createdAt)) AS firstOrderDate,
            MAX(COALESCE(o.dateCreated, o.createdAt)) AS lastOrderDate
          FROM \`order\` o
          INNER JOIN (
            SELECT DISTINCT
              LOWER(TRIM(customerEmail)) AS normalizedEmail,
              authorizedDomainId
            FROM \`order\`
            WHERE orderType = 'order'
              AND customerEmail IS NOT NULL
              AND customerEmail != ''
              AND COALESCE(dateCreated, createdAt) >= DATE_SUB(NOW(), INTERVAL ? DAY)
          ) recentPairs
            ON recentPairs.normalizedEmail = LOWER(TRIM(o.customerEmail))
           AND recentPairs.authorizedDomainId = o.authorizedDomainId
          WHERE o.orderType = 'order'
            AND o.customerEmail IS NOT NULL
            AND o.customerEmail != ''
          GROUP BY LOWER(TRIM(o.customerEmail)), o.authorizedDomainId
        ) aggregateRows
        INNER JOIN \`order\` latest ON latest.id = aggregateRows.latestOrderId
        LEFT JOIN authorized_domains ad ON ad.id = latest.authorizedDomainId
        ORDER BY aggregateRows.lastOrderDate DESC
        LIMIT ?
      `,
      [options.daysBack, options.limit],
    );

    return rows as SyncOrderRow[];
  }

  private async getDomainMap(connection: Connection): Promise<Map<number, string>> {
    const [rows] = await connection.query('SELECT id, store_url FROM authorized_domains');
    return new Map((rows as any[]).map((row) => [Number(row.id), String(row.store_url || '')]));
  }

  private async getApiOverview(daysBack: number): Promise<SyncOverview> {
    const endpoint = new URL(`${this.getApiBaseUrl()}/customers/overview`);
    endpoint.searchParams.set('daysBack', String(daysBack));

    const payload = await this.requestSuppliKitApi(endpoint);
    const overview = payload.overview || payload.data || payload;

    return {
      configured: true,
      autoImportEnabled: this.isAutoImportEnabled(),
      source: 'api',
      recentOrders: Number(overview.recentOrders || overview.recentOrderCount || 0),
      uniqueEmails: Number(overview.uniqueEmails || overview.uniqueCustomerEmails || 0),
      newestOrderDate: overview.newestOrderDate ? new Date(overview.newestOrderDate) : null,
    };
  }

  private async getApiRecoverableMissingEmails(query: {
    daysBack: number;
    limit: number;
    domainId: number;
  }): Promise<RecoverableMissingEmailAudit> {
    const endpoint = new URL(`${this.getApiBaseUrl()}/customers/recoverable-missing-emails`);
    endpoint.searchParams.set('daysBack', String(query.daysBack));
    endpoint.searchParams.set('limit', String(query.limit));
    if (query.domainId > 0) {
      endpoint.searchParams.set('domainId', String(query.domainId));
    }

    const payload = await this.requestSuppliKitApi(endpoint);
    const audit = payload.audit || payload.data || payload;

    return {
      configured: true,
      source: 'api',
      daysBack: Number(audit.daysBack || query.daysBack),
      totalMissingEmailOrders: Number(audit.totalMissingEmailOrders || 0),
      missingWithPhoneOrders: Number(audit.missingWithPhoneOrders || 0),
      recoverableOrders: Number(audit.recoverableOrders || 0),
      uniqueRecoverablePhones: Number(audit.uniqueRecoverablePhones || 0),
      ambiguousPhones: Number(audit.ambiguousPhones || 0),
      alreadyRecoveredOrders: Number(audit.alreadyRecoveredOrders || 0),
      rows: this.extractApiRecoverableRows(audit.rows || audit.recoverable || []),
    };
  }

  private async getDbRecoverableMissingEmails(
    connection: Connection,
    query: { daysBack: number; limit: number; domainId: number },
  ): Promise<RecoverableMissingEmailAudit> {
    const domainFilter = query.domainId > 0 ? 'AND o.authorizedDomainId = ?' : '';
    const candidateDomainFilter = query.domainId > 0 ? 'AND o.authorizedDomainId = ?' : '';
    const params: Array<number> = [query.daysBack];
    const candidateParams: Array<number> = [];

    if (query.domainId > 0) {
      params.push(query.domainId);
      candidateParams.push(query.domainId);
    }

    const [summaryRows] = await connection.query(
      `
        SELECT
          COUNT(*) AS totalMissingEmailOrders,
          SUM(CASE WHEN o.customerPhone IS NOT NULL AND TRIM(o.customerPhone) != '' THEN 1 ELSE 0 END) AS missingWithPhoneOrders
        FROM \`order\` o
        WHERE o.orderType = 'order'
          AND NOT (${this.importableEmailWhereForAlias('o')})
          AND o.dateCreated >= DATE_SUB(NOW(), INTERVAL ? DAY)
          ${domainFilter}
      `,
      params,
    );

    const [missingRows] = await connection.query(
      `
        SELECT
          o.id,
          o.authorizedDomainId,
          ad.store_url AS storeUrl,
          ad.store_name AS storeName,
          o.orderNumber,
          o.status,
          o.customerPhone,
          o.customerFirstName,
          o.customerLastName,
          o.dateCreated
        FROM \`order\` o
        LEFT JOIN authorized_domains ad ON ad.id = o.authorizedDomainId
        WHERE o.orderType = 'order'
          AND NOT (${this.importableEmailWhereForAlias('o')})
          AND o.customerPhone IS NOT NULL
          AND TRIM(o.customerPhone) != ''
          AND o.dateCreated >= DATE_SUB(NOW(), INTERVAL ? DAY)
          ${domainFilter}
        ORDER BY o.dateCreated DESC
        LIMIT ?
      `,
      [...params, 25000],
    );

    const [candidateRows] = await connection.query(
      `
        SELECT
          o.id,
          o.authorizedDomainId,
          ad.store_url AS storeUrl,
          ad.store_name AS storeName,
          o.customerEmail,
          o.customerPhone,
          o.customerFirstName,
          o.customerLastName,
          o.dateCreated
        FROM \`order\` o
        LEFT JOIN authorized_domains ad ON ad.id = o.authorizedDomainId
        WHERE o.orderType = 'order'
          AND ${this.importableEmailWhereForAlias('o')}
          AND o.customerPhone IS NOT NULL
          AND TRIM(o.customerPhone) != ''
          ${candidateDomainFilter}
        ORDER BY o.dateCreated DESC
        LIMIT 200000
      `,
      candidateParams,
    );

    const candidatesByPhone = this.groupRecoverableCandidates(candidateRows as any[]);
    const rows: RecoverableMissingEmailRow[] = [];
    const recoverablePhones = new Set<string>();
    const ambiguousPhones = new Set<string>();
    let recoverableOrders = 0;

    for (const missing of missingRows as any[]) {
      const normalizedPhone = this.normalizePhone(missing.customerPhone);
      if (!normalizedPhone) {
        continue;
      }

      const candidates = candidatesByPhone.get(normalizedPhone);
      if (!candidates?.length) {
        continue;
      }

      const emails = new Set(candidates.map((candidate) => candidate.email));
      const bestCandidate = candidates[0];
      const confidence = emails.size === 1 ? 'high' : 'review';

      recoverablePhones.add(normalizedPhone);
      recoverableOrders++;
      if (emails.size > 1) {
        ambiguousPhones.add(normalizedPhone);
      }

      if (rows.length < query.limit) {
        rows.push({
          orderId: Number(missing.id || 0),
          authorizedDomainId: Number(missing.authorizedDomainId || 0),
          storeUrl: missing.storeUrl || null,
          storeName: missing.storeName || null,
          orderNumber: String(missing.orderNumber || ''),
          status: String(missing.status || ''),
          orderDate: this.toDate(missing.dateCreated) || null,
          phone: String(missing.customerPhone || ''),
          normalizedPhone,
          customerName: this.formatName(missing.customerFirstName, missing.customerLastName),
          candidateEmail: bestCandidate.email,
          candidateName: bestCandidate.name,
          candidateOrderId: bestCandidate.orderId,
          candidateOrderDate: bestCandidate.orderDate,
          candidateDomainId: bestCandidate.domainId,
          candidateStoreUrl: bestCandidate.storeUrl,
          candidateStoreName: bestCandidate.storeName,
          confidence,
          candidateEmailsForPhone: emails.size,
          candidateOrdersForPhone: candidates.length,
          alreadyRecovered: false,
          candidateEmailInList: false,
          candidateEmailStatus: null,
        });
      }
    }

    const summary = (summaryRows as any[])[0] || {};
    return {
      configured: true,
      source: 'database',
      daysBack: query.daysBack,
      totalMissingEmailOrders: Number(summary.totalMissingEmailOrders || 0),
      missingWithPhoneOrders: Number(summary.missingWithPhoneOrders || 0),
      recoverableOrders,
      uniqueRecoverablePhones: recoverablePhones.size,
      ambiguousPhones: ambiguousPhones.size,
      alreadyRecoveredOrders: 0,
      rows,
    };
  }

  private async enrichRecoverableMissingEmailAudit(
    audit: RecoverableMissingEmailAudit,
  ): Promise<RecoverableMissingEmailAudit> {
    if (!audit.rows.length) {
      return {
        ...audit,
        alreadyRecoveredOrders: 0,
      };
    }

    const localDomains = await this.domainRepository.find();
    const mappedRows = this.applyRecoverableDomainMapping(audit.rows, localDomains);
    const sourceIdentifiers = mappedRows.map((row) => this.getRecoveredSourceIdentifier(row));
    const candidateEmails = Array.from(
      new Set(
        mappedRows
          .map((row) => row.candidateEmail?.trim().toLowerCase())
          .filter(Boolean),
      ),
    );
    const recoveredSources = await this.emailSourceRepository.find({
      where: {
        sourceType: ImportSourceType.INVENTORYPAL_ORDER,
        sourceIdentifier: In(sourceIdentifiers),
      },
    });
    const existingEmails = candidateEmails.length
      ? await this.emailRepository.find({
          where: { email: In(candidateEmails) },
          relations: ['sources'],
        })
      : [];
    const recoveredSourceIdentifiers = new Set(
      recoveredSources.map((source) => source.sourceIdentifier).filter(Boolean),
    );
    const existingEmailsByAddress = new Map(
      existingEmails.map((email) => [email.email.trim().toLowerCase(), email]),
    );

    const rows = mappedRows.map((row) => {
      const candidateEmail = row.candidateEmail?.trim().toLowerCase();
      const existingEmail = existingEmailsByAddress.get(candidateEmail);
      const candidateSourceTrace = this.getCandidateSourceTrace(existingEmail);
      const candidateIsManualIgnored = this.isManualIgnoredRecoverableCandidate(existingEmail, candidateSourceTrace);
      const candidateNeedsExternalValidation = this.needsExternalValidationForRecoverableCandidate(
        existingEmail,
        candidateIsManualIgnored,
      );

      return {
        ...row,
        candidateEmailInList: Boolean(existingEmail),
        candidateEmailId: existingEmail ? Number(existingEmail.id) : null,
        candidateEmailStatus: existingEmail?.verificationStatus || null,
        candidateHasTypo: Boolean(existingEmail?.hasTypo),
        candidateTypoSuggestion: existingEmail?.typoSuggestion || null,
        candidateTypoResolvedEmail: existingEmail?.typoResolvedEmail || null,
        candidateSendEligibility: existingEmail?.sendEligibility || null,
        candidateDoNotSendReason: existingEmail?.doNotSendReason || null,
        candidateAcquisitionSource: existingEmail?.acquisitionSource || null,
        candidateTypoResolutionStatus: existingEmail?.typoResolutionStatus || null,
        candidateLastValidationSource: existingEmail?.lastValidationSource || null,
        candidateLastValidationAt: existingEmail?.lastValidationAt || null,
        candidateLastVerifiedAt: existingEmail?.lastVerifiedAt || null,
        candidateQualityScore: existingEmail?.qualityScore == null ? null : Number(existingEmail.qualityScore || 0),
        candidateValidationTrace: this.getCandidateValidationTrace(existingEmail),
        candidateSourceTrace,
        candidateIsManualIgnored,
        candidateNeedsExternalValidation,
        alreadyRecovered: recoveredSourceIdentifiers.has(this.getRecoveredSourceIdentifier(row)),
      };
    });

    return {
      ...audit,
      alreadyRecoveredOrders: rows.filter((row) => row.alreadyRecovered).length,
      rows,
    };
  }

  private getCandidateSourceTrace(email?: Email | null): string | null {
    if (!email?.sources?.length) {
      return null;
    }

    return email.sources
      .slice()
      .sort((a, b) => {
        const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return dateB - dateA;
      })
      .slice(0, 8)
      .map((source) => `${source.sourceType}:${source.sourceIdentifier || 'unknown'}`)
      .join(' | ');
  }

  private getCandidateValidationTrace(email?: Email | null): string | null {
    if (!email) {
      return null;
    }

    return [
      email.lastValidationSource ? `source=${email.lastValidationSource}` : null,
      email.lastValidationAt ? `validatedAt=${new Date(email.lastValidationAt).toISOString()}` : null,
      email.lastVerifiedAt ? `verifiedAt=${new Date(email.lastVerifiedAt).toISOString()}` : null,
      email.hasValidSyntax !== null && email.hasValidSyntax !== undefined ? `syntax=${email.hasValidSyntax}` : null,
      email.hasValidDns !== null && email.hasValidDns !== undefined ? `dns=${email.hasValidDns}` : null,
      email.hasValidSmtp !== null && email.hasValidSmtp !== undefined ? `smtp=${email.hasValidSmtp}` : null,
      email.smtpResultCode ? `smtpCode=${email.smtpResultCode}` : null,
      email.smtpErrorMessage ? `smtpError=${email.smtpErrorMessage}` : null,
    ].filter(Boolean).join(' | ') || null;
  }

  private isManualIgnoredRecoverableCandidate(email?: Email | null, sourceTrace?: string | null): boolean {
    if (!email) {
      return false;
    }

    return (
      email.acquisitionSource === 'quality_gate_test' ||
      email.typoResolutionStatus === 'ignored' ||
      email.doNotSendReason === 'typo_ignored' ||
      email.doNotSendReason === 'bounce_recovery_ignored' ||
      Boolean(sourceTrace?.includes('quality_gate_test'))
    );
  }

  private needsExternalValidationForRecoverableCandidate(
    email?: Email | null,
    isManualIgnored = false,
  ): boolean {
    if (!email || isManualIgnored) {
      return false;
    }

    if (email.verificationStatus !== VerificationStatus.INVALID) {
      return false;
    }

    if (['zerobounce', 'neverbounce', 'elastic_email'].includes(String(email.lastValidationSource || ''))) {
      return false;
    }

    return email.doNotSendReason === 'invalid' || !email.doNotSendReason;
  }

  private async fetchRowsFromApi(options: { daysBack: number; limit: number }): Promise<SyncOrderRow[]> {
    const rows: SyncOrderRow[] = [];
    const pageSize = Math.min(options.limit, 1000);
    let offset = 0;
    let hasMore = true;

    while (rows.length < options.limit && hasMore) {
      const endpoint = new URL(`${this.getApiBaseUrl()}/customers`);
      endpoint.searchParams.set('daysBack', String(options.daysBack));
      endpoint.searchParams.set('limit', String(Math.min(pageSize, options.limit - rows.length)));
      endpoint.searchParams.set('offset', String(offset));

      const payload = await this.requestSuppliKitApi(endpoint);
      const batch = this.extractApiCustomers(payload).map((row) => this.mapApiCustomerRow(row));

      rows.push(...batch);
      offset += batch.length;

      const pagination = payload.pagination || payload.meta || {};
      hasMore = Boolean(pagination.hasMore ?? pagination.nextOffset ?? batch.length === pageSize);
      if (!batch.length) {
        hasMore = false;
      }
    }

    return rows;
  }

  private extractApiCustomers(payload: any): any[] {
    if (Array.isArray(payload)) {
      return payload;
    }

    if (Array.isArray(payload.customers)) {
      return payload.customers;
    }

    if (Array.isArray(payload.data)) {
      return payload.data;
    }

    return [];
  }

  private extractApiRecoverableRows(rows: any[]): RecoverableMissingEmailRow[] {
    if (!Array.isArray(rows)) {
      return [];
    }

    return rows.map((row) => ({
      orderId: Number(row.orderId || row.id || 0),
      authorizedDomainId: Number(row.authorizedDomainId || row.domainId || 0),
      storeUrl: row.storeUrl || null,
      storeName: row.storeName || null,
      orderNumber: String(row.orderNumber || ''),
      status: String(row.status || ''),
      orderDate: row.orderDate ? new Date(row.orderDate) : null,
      phone: String(row.phone || ''),
      normalizedPhone: String(row.normalizedPhone || this.normalizePhone(row.phone)),
      customerName: String(row.customerName || ''),
      candidateEmail: String(row.candidateEmail || row.email || ''),
      candidateName: String(row.candidateName || ''),
      candidateOrderId: Number(row.candidateOrderId || row.lastOrderId || 0),
      candidateOrderDate: row.candidateOrderDate ? new Date(row.candidateOrderDate) : null,
      candidateDomainId: Number(row.candidateDomainId || 0),
      candidateStoreUrl: row.candidateStoreUrl || null,
      candidateStoreName: row.candidateStoreName || null,
      confidence: row.confidence === 'review' ? 'review' : 'high',
      candidateEmailsForPhone: Number(row.candidateEmailsForPhone || 1),
      candidateOrdersForPhone: Number(row.candidateOrdersForPhone || 1),
      alreadyRecovered: Boolean(row.alreadyRecovered),
      candidateEmailInList: Boolean(row.candidateEmailInList),
      candidateEmailId: row.candidateEmailId ? Number(row.candidateEmailId) : null,
      candidateEmailStatus: row.candidateEmailStatus || null,
      candidateHasTypo: Boolean(row.candidateHasTypo),
      candidateTypoSuggestion: row.candidateTypoSuggestion || null,
      candidateTypoResolvedEmail: row.candidateTypoResolvedEmail || null,
    }));
  }

  private mapApiCustomerRow(row: any): SyncOrderRow {
    return {
      id: Number(row.id || row.lastOrderId || row.latestOrderId || 0),
      authorizedDomainId: Number(row.authorizedDomainId || row.domainId || 0),
      storeUrl: row.storeUrl || row.sourceDomain || row.domain?.storeUrl || null,
      storeName: row.storeName || row.domain?.storeName || null,
      platform: row.platform || row.domain?.platform || null,
      woocommerceOrderId: Number(row.woocommerceOrderId || row.lastWooCommerceOrderId || row.lastOrderExternalId || 0),
      orderNumber: String(row.orderNumber || row.lastOrderNumber || ''),
      status: String(row.status || row.lastOrderStatus || ''),
      total: row.total || row.lastOrderTotal || 0,
      orderCount: Number(row.orderCount || 1),
      totalSpent: row.totalSpent || row.total || 0,
      customerEmail: String(row.customerEmail || row.email || ''),
      customerPhone: row.customerPhone || row.phone || null,
      customerFirstName: row.customerFirstName || row.firstName || null,
      customerLastName: row.customerLastName || row.lastName || null,
      paymentMethod: row.paymentMethod || row.lastPaymentMethod || null,
      billingAddress: row.billingAddress || row.billing || null,
      dateCreated: row.lastOrderDate || row.dateCreated || row.createdAt || new Date(),
      firstOrderDate: row.firstOrderDate || null,
      lastOrderDate: row.lastOrderDate || row.dateCreated || null,
    };
  }

  private async requestSuppliKitApi(endpoint: URL): Promise<any> {
    const token = this.configService.get<string>('INVENTORYPAL_SYNC_API_TOKEN');
    const response = await fetch(endpoint, {
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        'x-inventorypal-service-token': token || '',
      },
    });

    if (!response.ok) {
      throw new Error(`SuppliKit API request failed with ${response.status}`);
    }

    return response.json();
  }

  private getApiBaseUrl(): string {
    const configured = this.configService.get<string>('INVENTORYPAL_SYNC_API_URL') || '';
    return configured.replace(/\/+$/, '');
  }

  private findLocalDomain(
    order: SyncOrderRow,
    domainMap: Map<number, string>,
    localDomains: Domain[],
  ): Domain | null {
    const sourceUrl = order.storeUrl || domainMap.get(Number(order.authorizedDomainId)) || '';
    const sourceHost = this.normalizeHost(sourceUrl) || this.normalizeHost(order.storeName || '');

    if (!sourceHost) {
      return this.findLocalDomainBySource('', order.storeName, localDomains);
    }

    return this.findLocalDomainBySource(sourceHost, order.storeName, localDomains);
  }

  private toEmailDto(row: SyncOrderRow, email: string, domainName?: string): CreateEmailDto {
    return {
      email,
      firstName: row.customerFirstName || undefined,
      lastName: row.customerLastName || undefined,
      phone: row.customerPhone || undefined,
      acquisitionSource: domainName ? `supplikit_${domainName}` : 'supplikit_orders',
      acquisitionDate: row.dateCreated ? new Date(row.dateCreated) : new Date(),
      funnelStage: row.status || undefined,
    };
  }

  private createSyncConnection(): Promise<Connection> {
    return createConnection({
      host: this.configService.get<string>('INVENTORYPAL_DB_HOST'),
      port: Number(this.configService.get<string>('INVENTORYPAL_DB_PORT') || 3306),
      user: this.configService.get<string>('INVENTORYPAL_DB_USERNAME'),
      password: this.configService.get<string>('INVENTORYPAL_DB_PASSWORD'),
      database: this.configService.get<string>('INVENTORYPAL_DB_DATABASE'),
    });
  }

  private hasSyncSourceConfig(): boolean {
    return this.hasApiConfig() || this.hasConnectionConfig();
  }

  private hasApiConfig(): boolean {
    return Boolean(
      this.configService.get<string>('INVENTORYPAL_SYNC_API_URL') &&
      this.configService.get<string>('INVENTORYPAL_SYNC_API_TOKEN'),
    );
  }

  private hasConnectionConfig(): boolean {
    return Boolean(
      this.configService.get<string>('INVENTORYPAL_DB_HOST') &&
      this.configService.get<string>('INVENTORYPAL_DB_USERNAME') &&
      this.configService.get<string>('INVENTORYPAL_DB_DATABASE'),
    );
  }

  private parseAddress(value: string | Record<string, unknown> | null): Record<string, unknown> | null {
    if (!value) {
      return null;
    }

    if (typeof value === 'object') {
      return value;
    }

    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  private readString(value: Record<string, unknown> | null, key: string): string | undefined {
    const candidate = value?.[key];
    return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined;
  }

  private mapPaymentMethod(paymentMethod: string | null): PaymentMethod {
    const normalized = String(paymentMethod || '').toLowerCase();
    if (normalized.includes('cod') || normalized.includes('cash')) {
      return PaymentMethod.CASH_ON_DELIVERY;
    }

    if (normalized.includes('card') || normalized.includes('stripe') || normalized.includes('shopify')) {
      return PaymentMethod.CARD;
    }

    if (normalized.includes('bank') || normalized.includes('transfer')) {
      return PaymentMethod.BANK_TRANSFER;
    }

    return PaymentMethod.UNKNOWN;
  }

  private isImportableEmail(email: string | null | undefined): email is string {
    if (!email || !email.includes('@')) {
      return false;
    }

    const normalized = email.trim().toLowerCase();
    if (
      normalized.startsWith('noemail@') ||
      normalized.startsWith('no-email@') ||
      normalized.startsWith('no_email@') ||
      normalized.startsWith('unknown@')
    ) {
      return false;
    }

    if (
      normalized === 'test@example.com' ||
      normalized === 'client@example.com' ||
      normalized === 'example@example.com' ||
      /^test(\+[^@]+)?@example\./.test(normalized)
    ) {
      return false;
    }

    return true;
  }

  private importableEmailWhereForAlias(alias: string): string {
    const field = `${alias}.customerEmail`;
    return `
      ${field} IS NOT NULL
      AND ${field} != ''
      AND ${field} LIKE '%@%'
      AND LOWER(TRIM(${field})) NOT LIKE 'noemail@%'
      AND LOWER(TRIM(${field})) NOT LIKE 'no-email@%'
      AND LOWER(TRIM(${field})) NOT LIKE 'no_email@%'
      AND LOWER(TRIM(${field})) NOT LIKE 'unknown@%'
      AND LOWER(TRIM(${field})) NOT LIKE 'test%@example.%'
      AND LOWER(TRIM(${field})) NOT IN ('test@example.com', 'client@example.com', 'example@example.com')
    `;
  }

  private groupRecoverableCandidates(rows: any[]): Map<string, Array<{
    email: string;
    name: string;
    orderId: number;
    orderDate: Date | null;
    domainId: number;
    storeUrl: string | null;
    storeName: string | null;
  }>> {
    const byPhone = new Map<string, Array<{
      email: string;
      name: string;
      orderId: number;
      orderDate: Date | null;
      domainId: number;
      storeUrl: string | null;
      storeName: string | null;
    }>>();

    for (const row of rows) {
      const normalizedPhone = this.normalizePhone(row.customerPhone);
      const email = String(row.customerEmail || '').trim().toLowerCase();
      if (!normalizedPhone || !this.isImportableEmail(email)) {
        continue;
      }

      const candidates = byPhone.get(normalizedPhone) || [];
      candidates.push({
        email,
        name: this.formatName(row.customerFirstName, row.customerLastName),
        orderId: Number(row.id || 0),
        orderDate: this.toDate(row.dateCreated) || null,
        domainId: Number(row.authorizedDomainId || 0),
        storeUrl: row.storeUrl || null,
        storeName: row.storeName || null,
      });
      byPhone.set(normalizedPhone, candidates);
    }

    return byPhone;
  }

  private normalizePhone(value: unknown): string {
    const digits = String(value || '').replace(/\D/g, '');
    if (digits.length < 7) {
      return '';
    }

    if (digits.startsWith('0040') && digits.length > 10) {
      return `0${digits.slice(4)}`;
    }

    if (digits.startsWith('40') && digits.length > 9) {
      return `0${digits.slice(2)}`;
    }

    return digits;
  }

  private formatName(firstName: unknown, lastName: unknown): string {
    return [firstName, lastName]
      .map((part) => String(part || '').trim())
      .filter(Boolean)
      .join(' ');
  }

  private splitName(value: string): { firstName?: string; lastName?: string } {
    const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) {
      return {};
    }

    return {
      firstName: parts[0],
      lastName: parts.slice(1).join(' ') || undefined,
    };
  }

  private getRecoveredSourceIdentifier(row: RecoverableMissingEmailRow): string {
    return `supplikit_recovered_by_phone_order_${row.orderId}_candidate_${row.candidateOrderId}`;
  }

  private async markCustomerRecovered(input: {
    email: Email;
    customerId: number;
    sourceIdentifier: string;
    orderReference?: string | number | null;
    shopDomain?: string | null;
    occurredAt?: Date | string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.marketingCustomerRecoveryService.recordOrderRecovery({
      emailId: input.email.id,
      customerId: input.customerId,
      emailAddress: input.email.email,
      orderSourceIdentifier: input.sourceIdentifier,
      orderReference: input.orderReference,
      shopDomain: input.shopDomain,
      occurredAt: input.occurredAt,
      metadata: input.metadata,
    });
  }

  private getEffectiveRecoverableEmail(row: RecoverableMissingEmailRow): string {
    if (row.candidateTypoResolutionStatus === 'accepted' && row.candidateTypoResolvedEmail) {
      return row.candidateTypoResolvedEmail.trim().toLowerCase();
    }

    return row.candidateEmail?.trim().toLowerCase();
  }

  private canInheritRecoveredExternalValidation(email?: Email | null): boolean {
    return Boolean(
      email &&
      email.verificationStatus === VerificationStatus.VALID &&
      email.sendEligibility === SendEligibility.SAFE_TO_SEND &&
      [
        ExternalValidationProvider.ZEROBOUNCE,
        ExternalValidationProvider.NEVERBOUNCE,
      ].includes(email.lastValidationSource),
    );
  }

  private getRecoveredAcquisitionSource(row: RecoverableMissingEmailRow): string {
    const domain = row.storeName || this.normalizeHost(row.storeUrl || '') || `domain_${row.authorizedDomainId || 'unknown'}`;
    return `supplikit_recovered_by_phone_${domain}`;
  }

  private toDate(value: string | Date | null | undefined): Date | undefined {
    if (!value) {
      return undefined;
    }

    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }

  private normalizeHost(value: string): string {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) {
      return '';
    }

    try {
      return new URL(raw.startsWith('http') ? raw : `https://${raw}`).hostname.replace(/^www\./, '');
    } catch {
      return raw.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    }
  }

  private applyRecoverableDomainMapping(
    rows: RecoverableMissingEmailRow[],
    localDomains: Domain[],
  ): RecoverableMissingEmailRow[] {
    return rows.map((row) => {
      const orderDomainId =
        row.authorizedDomainId ||
        this.findLocalDomainBySource(row.storeUrl || '', row.storeName, localDomains)?.id ||
        0;
      const candidateDomainId =
        row.candidateDomainId ||
        this.findLocalDomainBySource(row.candidateStoreUrl || '', row.candidateStoreName, localDomains)?.id ||
        0;

      return {
        ...row,
        authorizedDomainId: Number(orderDomainId || 0),
        candidateDomainId: Number(candidateDomainId || 0),
      };
    });
  }

  private findLocalDomainBySource(
    sourceUrlOrHost: string,
    sourceName: string | null | undefined,
    localDomains: Domain[],
  ): Domain | null {
    const sourceHost = this.normalizeHost(sourceUrlOrHost);
    const sourceLabel = this.normalizeDomainLabel(sourceName || sourceUrlOrHost);

    return localDomains.find((domain) => {
      const domainHost = this.normalizeHost(domain.domain_name);
      const displayHost = this.normalizeHost(domain.display_name);
      const domainLabel = this.normalizeDomainLabel(domain.domain_name);
      const displayLabel = this.normalizeDomainLabel(domain.display_name);

      return (
        (sourceHost && (sourceHost === domainHost || sourceHost === displayHost)) ||
        (sourceLabel && (sourceLabel === domainLabel || sourceLabel === displayLabel))
      );
    }) || null;
  }

  private normalizeDomainLabel(value: string | null | undefined): string {
    const host = this.normalizeHost(value || '');
    return host
      .replace(/\.(ro|com|net|org|eu)$/i, '')
      .replace(/[^a-z0-9]/g, '');
  }

  private isAutoImportEnabled(): boolean {
    return this.configService.get<string>('INVENTORYPAL_AUTO_IMPORT_ENABLED') === 'true';
  }

  private async withWebhookEnqueueLock<T>(callback: () => Promise<T>): Promise<T | null> {
    const connection = this.importJobRepository?.manager?.connection;
    if (!connection?.createQueryRunner) {
      return callback();
    }

    const lockKey = 'mailpal:inventorypal-webhook-enqueue';
    const queryRunner = connection.createQueryRunner();
    await queryRunner.connect();

    let acquired = false;
    try {
      const rows = await queryRunner.query('SELECT GET_LOCK(?, 3) AS acquired', [lockKey]);
      acquired = Number(rows?.[0]?.acquired) === 1;
      if (!acquired) {
        return null;
      }

      return await callback();
    } finally {
      if (acquired) {
        await queryRunner.query('SELECT RELEASE_LOCK(?)', [lockKey]).catch(() => undefined);
      }
      await queryRunner.release().catch(() => undefined);
    }
  }

  private findActiveInventoryPalJob(): Promise<ImportJob | null> {
    return this.importJobRepository.findOne({
      where: {
        sourceType: ImportJobSourceType.INVENTORYPAL,
        status: In([ImportJobStatus.PENDING, ImportJobStatus.RUNNING]),
      },
      order: { createdAt: 'DESC' },
    });
  }

  private clampNumber(value: unknown, min: number, max: number, fallback: number): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return fallback;
    }

    return Math.min(Math.max(Math.trunc(parsed), min), max);
  }

  private async markJobFailed(jobId: number, errorMessage: string): Promise<void> {
    await this.importJobRepository.update(jobId, {
      status: ImportJobStatus.FAILED,
      completedAt: new Date(),
      errorMessage,
    });
  }
}
