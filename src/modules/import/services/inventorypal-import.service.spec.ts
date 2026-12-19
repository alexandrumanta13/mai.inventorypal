import { ExternalValidationProvider, SendEligibility } from '@shared/enums/email-validation.enum';
import { VerificationStatus } from '@shared/enums/verification-status.enum';
import { InventoryPalImportService } from './inventorypal-import.service';
import {
  MarketingConsentAction,
  MarketingConsentSource,
} from '@modules/marketing/entities/marketing-consent-event.entity';
import {
  INVENTORYPAL_IMPORT_JOB,
  INVENTORYPAL_IMPORT_QUEUE,
} from '../queues/inventorypal-import.queue';

describe('InventoryPalImportService recovery email selection', () => {
  const service = InventoryPalImportService.prototype as any;

  it('uses the accepted correction for a recoverable order', () => {
    expect(service.getEffectiveRecoverableEmail({
      candidateEmail: 'maria@gmial.com',
      candidateTypoResolutionStatus: 'accepted',
      candidateTypoResolvedEmail: 'maria@gmail.com',
    })).toBe('maria@gmail.com');
  });

  it('keeps the original candidate before a correction is accepted', () => {
    expect(service.getEffectiveRecoverableEmail({
      candidateEmail: 'maria@gmial.com',
      candidateTypoResolutionStatus: 'pending',
      candidateTypoResolvedEmail: null,
    })).toBe('maria@gmial.com');
  });

  it('inherits only successful external validation', () => {
    expect(service.canInheritRecoveredExternalValidation({
      verificationStatus: VerificationStatus.VALID,
      sendEligibility: SendEligibility.SAFE_TO_SEND,
      lastValidationSource: ExternalValidationProvider.ZEROBOUNCE,
    })).toBe(true);

    expect(service.canInheritRecoveredExternalValidation({
      verificationStatus: VerificationStatus.VALID,
      sendEligibility: SendEligibility.SAFE_TO_SEND,
      lastValidationSource: ExternalValidationProvider.INTERNAL,
    })).toBe(false);
  });

  it('removes accepted corrections from the import needs-validation queue', () => {
    expect(service.needsExternalValidationForRecoverableCandidate({
      verificationStatus: VerificationStatus.RISKY,
      sendEligibility: SendEligibility.REVIEW,
      doNotSendReason: 'typo_accepted_external_validation_required',
      typoResolutionStatus: 'accepted',
      typoResolvedEmail: 'maria@gmail.com',
    }, false)).toBe(false);
  });

  it('records a recovered customer through the append-only marketing history', async () => {
    const recordOrderRecovery = jest.fn().mockResolvedValue({ duplicate: false });
    const context = {
      marketingCustomerRecoveryService: { recordOrderRecovery },
    };

    await service.markCustomerRecovered.call(context, {
      email: { id: 10, email: 'client@example.com' },
      customerId: 20,
      sourceIdentifier: 'supplikit_order_123',
      orderReference: 123,
      shopDomain: 'shop.example.com',
      occurredAt: '2026-07-12T10:00:00.000Z',
    });

    expect(recordOrderRecovery).toHaveBeenCalledWith(expect.objectContaining({
      emailId: 10,
      customerId: 20,
      orderSourceIdentifier: 'supplikit_order_123',
    }));
  });

  it('records SuppliKit order consent only after customer ingestion', async () => {
    const record = jest.fn().mockResolvedValue({ duplicate: false });
    const context = {
      configService: { get: jest.fn().mockReturnValue('true') },
      hasApiConfig: jest.fn().mockReturnValue(true),
      fetchConsentEventsFromApi: jest.fn().mockResolvedValue([{
        orderId: 501,
        authorizedDomainId: 8,
        storeUrl: 'https://asternuturi-pucioasa.ro',
        storeName: 'Asternuturi Pucioasa',
        email: 'Client@Gmail.com',
        orderNumber: '501',
        granted: true,
        policyVersion: 'privacy-2026-07-v1',
        noticeText: 'Doresc comunicari comerciale.',
        occurredAt: '2026-07-12T10:00:00.000Z',
        ipAddress: '127.0.0.1',
        userAgent: 'WooCommerce test',
        sourceEventId: 'supplikit-order-501-marketing-consent',
      }]),
      marketingConsentService: { record },
      normalizeHost: service.normalizeHost,
      isImportableEmail: service.isImportableEmail,
      logger: { warn: jest.fn() },
    };

    const result = await service.reconcileMarketingConsentEvents.call(context, {
      daysBack: 2,
      limit: 5000,
    });

    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      email: 'client@gmail.com',
      action: MarketingConsentAction.CONSENT_GRANTED,
      source: MarketingConsentSource.CHECKOUT,
      shopDomain: 'asternuturi-pucioasa.ro',
      sourceEventId: 'supplikit-order-501-marketing-consent',
    }), 'supplikit:asternuturi-pucioasa.ro');
    expect(result).toEqual({ recorded: 1, duplicates: 0, skipped: 0 });
  });

  it('maps Shopify myshopify.com consent events onto the canonical local store domain', async () => {
    const record = jest.fn().mockResolvedValue({ duplicate: false });
    const context = {
      configService: { get: jest.fn().mockReturnValue('true') },
      domainRepository: {
        find: jest.fn().mockResolvedValue([
          { id: 5, domain_name: 'depozituldeasternuturi.ro', display_name: 'Depozitul de Asternuturi' },
        ]),
      },
      hasApiConfig: jest.fn().mockReturnValue(true),
      fetchConsentEventsFromApi: jest.fn().mockResolvedValue([{
        orderId: 8540,
        authorizedDomainId: 9,
        storeUrl: 'depozituldeasternuturi.myshopify.com',
        storeName: 'depozituldeasternuturi',
        platform: 'shopify',
        email: 'client@gmail.com',
        orderNumber: '#8540',
        granted: false,
        policyVersion: 'shopify-checkout-v1',
        noticeText: 'Shopify checkout email marketing consent',
        occurredAt: '2026-12-18T21:46:32.000Z',
        ipAddress: '89.43.79.155',
        userAgent: null,
        sourceEventId: 'supplikit-order-8540-marketing-consent',
      }]),
      marketingConsentService: { record },
      normalizeHost: service.normalizeHost,
      normalizeDomainLabel: service.normalizeDomainLabel,
      findLocalDomainBySource: service.findLocalDomainBySource,
      isImportableEmail: service.isImportableEmail,
      logger: { warn: jest.fn() },
    };

    const result = await service.reconcileMarketingConsentEvents.call(context, {
      daysBack: 2,
      limit: 5000,
    });

    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      email: 'client@gmail.com',
      shopDomain: 'depozituldeasternuturi.ro',
      domainId: 5,
      metadata: expect.objectContaining({ platform: 'shopify' }),
    }), 'supplikit:depozituldeasternuturi.ro');
    expect(result).toEqual({ recorded: 1, duplicates: 0, skipped: 0 });
  });

  it('leaves the existing SuppliKit import unchanged while consent import is disabled', async () => {
    const context = {
      configService: { get: jest.fn().mockReturnValue('false') },
      fetchConsentEventsFromApi: jest.fn(),
    };

    await expect(service.reconcileMarketingConsentEvents.call(context, {
      daysBack: 2,
      limit: 5000,
    })).resolves.toEqual({ recorded: 0, duplicates: 0, skipped: 0 });
    expect(context.fetchConsentEventsFromApi).not.toHaveBeenCalled();
  });

  it('reconciles stale webhook jobs even when scheduled auto-import is disabled', async () => {
    const reconcileStaleImportJobs = jest.fn().mockResolvedValue(1);
    const scheduledService = {
      reconcileStaleImportJobs,
      isAutoImportEnabled: jest.fn().mockReturnValue(false),
      hasSyncSourceConfig: jest.fn().mockReturnValue(false),
    };

    await service.handleScheduledInventoryPalImport.call(scheduledService);

    expect(reconcileStaleImportJobs).toHaveBeenCalledTimes(1);
  });

  it('queues a new import durably instead of processing it inside the API', async () => {
    const add = jest.fn().mockResolvedValue({ id: 'inventorypal-import-951' });
    const importJobRepository = {
      save: jest.fn().mockResolvedValue({ id: 951, status: 'pending' }),
    };
    const queuedService = {
      reconcileStaleImportJobs: jest.fn().mockResolvedValue(0),
      getReconciledDaysBack: jest.fn().mockResolvedValue(7),
      clampNumber: service.clampNumber,
      importJobRepository,
      inventoryPalImportQueue: { add },
      markSyncFailed: jest.fn(),
      markJobFailed: jest.fn(),
      logger: { log: jest.fn() },
    };

    const result = await service.startInventoryPalImport.call(queuedService, {
      daysBack: 2,
      limit: 5000,
    });

    expect(result.id).toBe(951);
    expect(add).toHaveBeenCalledWith(
      INVENTORYPAL_IMPORT_JOB,
      {
        importJobId: 951,
        daysBack: 7,
        limit: 5000,
      },
      expect.objectContaining({
        jobId: 'inventorypal-import-951',
        attempts: 3,
      }),
    );
    expect(INVENTORYPAL_IMPORT_QUEUE).toBe('inventorypal-import');
  });

  it('marks the database job failed when Redis enqueue fails', async () => {
    const error = new Error('redis unavailable');
    const queuedService = {
      reconcileStaleImportJobs: jest.fn().mockResolvedValue(0),
      getReconciledDaysBack: jest.fn().mockResolvedValue(2),
      clampNumber: service.clampNumber,
      importJobRepository: {
        save: jest.fn().mockResolvedValue({ id: 952, status: 'pending' }),
      },
      inventoryPalImportQueue: { add: jest.fn().mockRejectedValue(error) },
      markSyncFailed: jest.fn().mockResolvedValue(undefined),
      markJobFailed: jest.fn().mockResolvedValue(undefined),
      logger: { log: jest.fn() },
    };

    await expect(
      service.startInventoryPalImport.call(queuedService, { daysBack: 2, limit: 5000 }),
    ).rejects.toThrow('redis unavailable');

    expect(queuedService.markSyncFailed).toHaveBeenCalledWith(
      952,
      'Failed to enqueue InventoryPal import: redis unavailable',
    );
    expect(queuedService.markJobFailed).toHaveBeenCalledWith(
      952,
      'Failed to enqueue InventoryPal import: redis unavailable',
    );
  });

  it('keeps an old database job active while Redis still owns it', async () => {
    const durableService = {
      inventoryPalImportQueue: {
        getJob: jest.fn().mockResolvedValue({
          getState: jest.fn().mockResolvedValue('waiting'),
        }),
      },
      logger: { warn: jest.fn() },
    };

    await expect(service.hasDurableQueueWork.call(durableService, 953)).resolves.toBe(true);
    expect(durableService.inventoryPalImportQueue.getJob).toHaveBeenCalledWith(
      'inventorypal-import-953',
    );
  });

  it('does not stale a database job that is still waiting in Redis', async () => {
    const queryBuilder = {
      select: jest.fn(),
      where: jest.fn(),
      andWhere: jest.fn(),
      getMany: jest.fn().mockResolvedValue([{ id: 953 }]),
    } as any;
    queryBuilder.select.mockReturnValue(queryBuilder);
    queryBuilder.where.mockReturnValue(queryBuilder);
    queryBuilder.andWhere.mockReturnValue(queryBuilder);

    const durableService = {
      staleJobThresholdMinutes: 120,
      importJobRepository: {
        createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      },
      hasDurableQueueWork: jest.fn().mockResolvedValue(true),
      logger: { warn: jest.fn() },
    };

    await expect(service.reconcileStaleImportJobs.call(durableService)).resolves.toBe(0);
    expect(durableService.importJobRepository.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(queryBuilder.andWhere).toHaveBeenCalledWith(
      'sourceType = :sourceType',
      { sourceType: 'inventorypal' },
    );
  });

  it('allows stale reconciliation when no durable queue job exists', async () => {
    const durableService = {
      inventoryPalImportQueue: {
        getJob: jest.fn().mockResolvedValue(undefined),
      },
      logger: { warn: jest.fn() },
    };

    await expect(service.hasDurableQueueWork.call(durableService, 954)).resolves.toBe(false);
  });

  it('fails closed when Redis queue state cannot be inspected', async () => {
    const durableService = {
      inventoryPalImportQueue: {
        getJob: jest.fn().mockRejectedValue(new Error('redis timeout')),
      },
      logger: { warn: jest.fn() },
    };

    await expect(service.hasDurableQueueWork.call(durableService, 955)).resolves.toBe(true);
  });

  it('keeps requested daysBack after a recent sync instead of expanding to 8 days', async () => {
    const reconcileService = {
      getOrCreateSyncState: jest.fn().mockResolvedValue({
        lastSuccessfulSyncAt: new Date(Date.now() - 60_000),
      }),
      getReconciliationOverlapDays: jest.fn().mockReturnValue(7),
      getReconciliationMaxDays: jest.fn().mockReturnValue(365),
      clampNumber: service.clampNumber,
    };

    await expect(service.getReconciledDaysBack.call(reconcileService, 1)).resolves.toBe(1);
    await expect(service.getReconciledDaysBack.call(reconcileService, 2)).resolves.toBe(2);
  });

  it('adds overlap days only when elapsed time since last sync exceeds requested daysBack', async () => {
    const reconcileService = {
      getOrCreateSyncState: jest.fn().mockResolvedValue({
        lastSuccessfulSyncAt: new Date(Date.now() - 4.2 * 24 * 60 * 60 * 1000),
      }),
      getReconciliationOverlapDays: jest.fn().mockReturnValue(7),
      getReconciliationMaxDays: jest.fn().mockReturnValue(365),
      clampNumber: service.clampNumber,
    };

    await expect(service.getReconciledDaysBack.call(reconcileService, 1)).resolves.toBe(12);
  });

  it('serializes webhook enqueue via advisory lock and coalesces with 1-day window', async () => {
    const queryRunner = {
      connect: jest.fn().mockResolvedValue(undefined),
      query: jest.fn()
        .mockResolvedValueOnce([{ acquired: 1 }])
        .mockResolvedValueOnce([{ released: 1 }]),
      release: jest.fn().mockResolvedValue(undefined),
    };
    const startInventoryPalImport = jest.fn().mockResolvedValue({ id: 960, status: 'pending' });
    const webhookService = {
      reconcileStaleImportJobs: jest.fn().mockResolvedValue(0),
      hasSyncSourceConfig: jest.fn().mockReturnValue(true),
      withWebhookEnqueueLock: service.withWebhookEnqueueLock,
      findActiveInventoryPalJob: jest.fn().mockResolvedValue(null),
      clampNumber: service.clampNumber,
      configService: { get: jest.fn().mockReturnValue(undefined) },
      startInventoryPalImport,
      importJobRepository: {
        manager: {
          connection: {
            createQueryRunner: jest.fn().mockReturnValue(queryRunner),
          },
        },
      },
    };

    const result = await service.triggerWebhookImport.call(webhookService);

    expect(result).toEqual({
      accepted: true,
      skipped: false,
      jobId: 960,
      status: 'pending',
    });
    expect(startInventoryPalImport).toHaveBeenCalledWith({
      daysBack: 1,
      limit: 5000,
      trigger: 'webhook',
      delayMs: 5000,
    });
    expect(queryRunner.query).toHaveBeenNthCalledWith(
      1,
      'SELECT GET_LOCK(?, 3) AS acquired',
      ['mailpal:inventorypal-webhook-enqueue'],
    );
    expect(queryRunner.query).toHaveBeenNthCalledWith(
      2,
      'SELECT RELEASE_LOCK(?)',
      ['mailpal:inventorypal-webhook-enqueue'],
    );
    expect(queryRunner.release).toHaveBeenCalledTimes(1);
  });

  it('skips duplicate webhook enqueue cleanly when advisory lock is held by another request', async () => {
    const queryRunner = {
      connect: jest.fn().mockResolvedValue(undefined),
      query: jest.fn().mockResolvedValueOnce([{ acquired: 0 }]),
      release: jest.fn().mockResolvedValue(undefined),
    };
    const webhookService = {
      reconcileStaleImportJobs: jest.fn().mockResolvedValue(0),
      hasSyncSourceConfig: jest.fn().mockReturnValue(true),
      withWebhookEnqueueLock: service.withWebhookEnqueueLock,
      findActiveInventoryPalJob: jest.fn(),
      importJobRepository: {
        manager: {
          connection: {
            createQueryRunner: jest.fn().mockReturnValue(queryRunner),
          },
        },
      },
    };

    const result = await service.triggerWebhookImport.call(webhookService);

    expect(result).toEqual({
      accepted: true,
      skipped: true,
      reason: 'enqueue_in_progress',
    });
    expect(webhookService.findActiveInventoryPalJob).not.toHaveBeenCalled();
  });

  it('applies Support hard_bounce globally and unsubscribe per store', async () => {
    const emailUpdate = jest.fn().mockResolvedValue(undefined);
    const consentRecord = jest.fn().mockResolvedValue({ duplicate: false });
    const createCandidateFromBounce = jest.fn().mockResolvedValue(null);
    const ctx = {
      isImportableEmail: service.isImportableEmail,
      normalizeHost: service.normalizeHost,
      normalizeDomainLabel: service.normalizeDomainLabel,
      findLocalDomainBySource: service.findLocalDomainBySource,
      domainRepository: {
        find: jest.fn().mockResolvedValue([
          { id: 3, domain_name: 'asternuturi-pucioasa.ro', display_name: 'Asternuturi Pucioasa' },
        ]),
      },
      emailRepository: {
        findOne: jest.fn().mockResolvedValue({ id: 77, email: 'client@gmail.com', verificationStatus: 'valid' }),
        update: emailUpdate,
        create: jest.fn((v) => v),
        save: jest.fn(async (v) => ({ id: 78, ...v })),
      },
      marketingConsentService: { record: consentRecord },
      bounceRecoveryService: { createCandidateFromBounce },
      logger: { warn: jest.fn() },
    };

    const bounceRes = await service.ingestSupportSignal.call(ctx, {
      signalType: 'hard_bounce',
      email: 'Client@gmail.com',
      sourceEventId: 'gmail-bounce:office@asternuturi-pucioasa.ro:msg-1',
      mailboxEmail: 'office@asternuturi-pucioasa.ro',
      reason: '550 5.1.1 The email account does not exist',
    });
    expect(bounceRes).toMatchObject({ accepted: true, skipped: false, scope: 'global', domainId: 3 });
    expect(emailUpdate).toHaveBeenCalledWith(77, expect.objectContaining({
      sendEligibility: 'do_not_send',
      doNotSendReason: 'support_transactional_hard_bounce',
    }));
    expect(createCandidateFromBounce).toHaveBeenCalled();

    emailUpdate.mockClear();
    const unsubRes = await service.ingestSupportSignal.call(ctx, {
      signalType: 'unsubscribe',
      email: 'Client@gmail.com',
      sourceEventId: 'support-ticket-SUP-9001-unsub',
      authorizedDomainId: 8,
      ticketReference: 'SUP-9001',
    });
    expect(unsubRes).toMatchObject({
      accepted: true,
      skipped: false,
      scope: 'store',
      shopDomain: 'asternuturi-pucioasa.ro',
      domainId: 3,
    });
    expect(emailUpdate).not.toHaveBeenCalled();
    expect(consentRecord).toHaveBeenCalledWith(expect.objectContaining({
      email: 'client@gmail.com',
      action: MarketingConsentAction.UNSUBSCRIBED,
      shopDomain: 'asternuturi-pucioasa.ro',
      domainId: 3,
    }), expect.any(String));
  });
});
