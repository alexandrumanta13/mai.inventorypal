import { ZeroBounceValidationService } from './zerobounce-validation.service';
import { ExternalValidationImportService } from './external-validation-import.service';
import {
  EmailValidationMappedStatus,
  EmailValidationSourceSegment,
  ExternalValidationProvider,
  SendEligibility,
} from '@shared/enums/email-validation.enum';

describe('ZeroBounceValidationService', () => {
  let configService: {
    get: jest.Mock;
  };
  let emailRepository: {
    createQueryBuilder: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
  };
  let batchRepository: {
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
  };
  let eventRepository: {
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
  };
  let externalValidationImportService: {
    importRows: jest.Mock;
  };
  let service: ZeroBounceValidationService;

  beforeEach(() => {
    configService = {
      get: jest.fn(),
    };
    emailRepository = {
      createQueryBuilder: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    batchRepository = {
      create: jest.fn((row) => row),
      save: jest.fn(async (row) => ({ id: 25, ...row })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    eventRepository = {
      create: jest.fn((row) => row),
      save: jest.fn().mockResolvedValue({ id: 91 }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    externalValidationImportService = {
      importRows: jest.fn(),
    };
    service = new ZeroBounceValidationService(
      configService as any,
      emailRepository as any,
      batchRepository as any,
      eventRepository as any,
      externalValidationImportService as unknown as ExternalValidationImportService,
    );
  });

  it('reports not configured when ZEROBOUNCE_API_KEY is missing', async () => {
    configService.get.mockReturnValue(undefined);

    await expect(service.getCreditBalance()).resolves.toEqual({
      configured: false,
      credits: null,
      validKey: null,
    });
  });

  it('caps preview batches to 100 rows', async () => {
    const query = createQueryBuilderMock({
      count: 1250,
      rows: Array.from({ length: 100 }, (_, index) => ({
        id: index + 1,
        email: `client${index}@gmail.com`,
        verificationStatus: 'invalid',
        sendEligibility: 'do_not_send',
        doNotSendReason: 'invalid',
        lastValidationSource: null,
        lastValidationAt: null,
        acquisitionSource: 'supplikit',
      })),
    });
    emailRepository.createQueryBuilder.mockReturnValue(query);
    configService.get.mockReturnValue(undefined);

    const result = await service.previewSegment({
      segment: 'smtp_failed_internal',
      limit: 5000,
      includeCredits: false,
    });

    expect(query.take).toHaveBeenCalledWith(100);
    expect(query.skip).toHaveBeenCalledWith(0);
    expect(result.total).toBe(1250);
    expect(result.rows).toHaveLength(100);
    expect(result.estimatedCredits).toBe(100);
  });

  it('paginates and searches the queue without changing the segment rules', async () => {
    const query = createQueryBuilderMock({
      count: 1,
      rows: [{
        id: 88,
        email: 'maria@gmial.com',
        typoResolvedEmail: 'maria@gmail.com',
        verificationStatus: 'risky',
        sendEligibility: 'review',
        doNotSendReason: 'typo_accepted_external_validation_required',
        lastValidationSource: 'manual',
        lastValidationAt: null,
        acquisitionSource: 'supplikit',
      }],
    });
    emailRepository.createQueryBuilder.mockReturnValue(query);
    configService.get.mockReturnValue(undefined);

    const result = await service.previewSegment({
      segment: 'typo_resolved',
      limit: 25,
      offset: 50,
      search: 'maria',
      includeCredits: false,
    });

    expect(query.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('email.typoResolvedEmail LIKE :queueSearch'),
      { queueSearch: '%maria%' },
    );
    expect(query.skip).toHaveBeenCalledWith(50);
    expect(query.take).toHaveBeenCalledWith(25);
    expect(result).toMatchObject({ offset: 50, search: 'maria', total: 1 });
  });

  it('filters a validation preview to the explicitly selected email ids', async () => {
    const query = createQueryBuilderMock({
      count: 2,
      rows: [
        {
          id: 12,
          email: 'one@gmial.com',
          typoResolvedEmail: 'one@gmail.com',
          verificationStatus: 'risky',
          sendEligibility: 'review',
          doNotSendReason: 'typo_accepted_external_validation_required',
          acquisitionSource: 'supplikit',
        },
        {
          id: 19,
          email: 'two@gmial.com',
          typoResolvedEmail: 'two@gmail.com',
          verificationStatus: 'risky',
          sendEligibility: 'review',
          doNotSendReason: 'typo_accepted_external_validation_required',
          acquisitionSource: 'supplikit',
        },
      ],
    });
    emailRepository.createQueryBuilder.mockReturnValue(query);
    configService.get.mockReturnValue(undefined);

    await service.previewSegment({
      segment: 'typo_resolved',
      emailIds: [19, 12, 19],
      limit: 2,
      includeCredits: false,
    });

    expect(query.andWhere).toHaveBeenCalledWith(
      'email.id IN (:...selectedEmailIds)',
      { selectedEmailIds: [19, 12] },
    );
  });

  it('refuses to run ZeroBounce without an explicit selection', async () => {
    await expect(service.validateSegment({
      segment: 'typo_resolved',
      emailIds: [],
      dryRun: false,
    })).rejects.toThrow('Select at least one email');

    expect(emailRepository.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('does not preview emails that already have a ZeroBounce audit event', async () => {
    const query = createQueryBuilderMock({
      count: 0,
      rows: [],
    });
    emailRepository.createQueryBuilder.mockReturnValue(query);
    configService.get.mockReturnValue(undefined);

    await service.previewSegment({
      segment: 'smtp_failed_internal',
      limit: 10,
      includeCredits: false,
    });

    expect(query.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('email_validation_events zeroBounceEvent'),
    );
  });

  it('reserves every selected row before the provider request', async () => {
    const batch = await (service as any).createSubmittedBatch({
      segment: 'typo_resolved',
      sourceSegment: EmailValidationSourceSegment.TYPO_RESOLVED,
      submittedRows: [
        {
          id: 12,
          email: 'one@gmail.com',
          source: 'manual',
          verificationStatus: 'risky',
          sendEligibility: SendEligibility.REVIEW,
          doNotSendReason: 'typo_accepted_external_validation_required',
        },
        {
          id: 19,
          email: 'two@gmail.com',
          source: 'manual',
          verificationStatus: 'risky',
          sendEligibility: SendEligibility.REVIEW,
          doNotSendReason: 'typo_accepted_external_validation_required',
        },
      ],
      creditsBefore: 90,
      totalAvailable: 2,
    });

    expect(batch.id).toBe(25);
    expect(eventRepository.save).toHaveBeenCalledTimes(2);
    expect(eventRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        batchId: 25,
        provider: ExternalValidationProvider.ZEROBOUNCE,
        providerStatus: 'submission_reserved',
        mappedStatus: EmailValidationMappedStatus.PENDING,
        reasonCode: 'external_validation_response_pending',
      }),
    );
  });

  it('marks provider rows missing from a response as non-resubmittable review', async () => {
    await (service as any).markMissingProviderRows(
      25,
      [
        { id: 12, email: 'one@gmail.com' },
        { id: 19, email: 'two@gmail.com' },
      ],
      [{ email: 'one@gmail.com', providerStatus: 'valid' }],
    );

    expect(eventRepository.update).toHaveBeenCalledWith(
      {
        batchId: 25,
        emailId: 19,
        provider: ExternalValidationProvider.ZEROBOUNCE,
        providerStatus: 'submission_reserved',
      },
      expect.objectContaining({
        providerStatus: 'response_not_persisted',
        mappedStatus: EmailValidationMappedStatus.UNKNOWN,
        sendEligibility: SendEligibility.REVIEW,
        reasonCode: 'zerobounce_response_not_persisted',
      }),
    );
  });

  it('submits the accepted correction instead of the original typo address', async () => {
    const query = createQueryBuilderMock({
      count: 1,
      rows: [{
        id: 77,
        email: 'maria@gmial.com',
        typoSuggestion: 'maria@gmail.com',
        typoResolvedEmail: 'maria@gmail.com',
        verificationStatus: 'risky',
        sendEligibility: 'review',
        doNotSendReason: 'typo_accepted_external_validation_required',
        lastValidationSource: 'manual',
        lastValidationAt: null,
        acquisitionSource: 'supplikit',
      }],
    });
    emailRepository.createQueryBuilder.mockReturnValue(query);
    configService.get.mockReturnValue(undefined);

    const result = await service.previewSegment({
      segment: 'typo_resolved',
      limit: 10,
      includeCredits: false,
    });

    expect(result.rows).toEqual([
      expect.objectContaining({
        id: 77,
        email: 'maria@gmail.com',
        originalEmail: 'maria@gmial.com',
      }),
    ]);
  });

  it('excludes a candidate from external validation with an audit event', async () => {
    emailRepository.findOne.mockResolvedValueOnce({
      id: 456,
      email: 'roxana.neacsu@sorantis.ro',
      verificationStatus: 'invalid',
      sendEligibility: 'do_not_send',
      doNotSendReason: 'invalid',
      lastValidationSource: null,
      qualityScore: 20,
    });

    const result = await service.excludeFromExternalValidation({
      emailId: 456,
      note: 'Manual decision from ZeroBounce preview',
    });

    expect(result).toEqual({
      excluded: true,
      emailId: 456,
      email: 'roxana.neacsu@sorantis.ro',
      reasonCode: 'external_validation_excluded',
    });
    expect(eventRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: ExternalValidationProvider.MANUAL,
        emailId: 456,
        mappedStatus: EmailValidationMappedStatus.DO_NOT_MAIL,
        sendEligibility: SendEligibility.DO_NOT_SEND,
        reasonCode: 'external_validation_excluded',
      }),
    );
    expect(emailRepository.update).toHaveBeenCalledWith(
      456,
      expect.objectContaining({
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: 'external_validation_excluded',
        lastValidationSource: ExternalValidationProvider.MANUAL,
      }),
    );
  });

  it('accepts ZeroBounce successful batch responses with an empty errors array', async () => {
    const response = new Response(JSON.stringify({
      email_batch: [
        {
          address: 'client@gmail.com',
          status: 'valid',
          sub_status: '',
        },
      ],
      errors: [],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

    await expect((service as any).readZeroBounceResponse('validatebatch', response))
      .resolves
      .toMatchObject({
        email_batch: [
          {
            address: 'client@gmail.com',
            status: 'valid',
          },
        ],
        errors: [],
      });
  });

  it('restricts ZeroBounce queues strictly to real customers and exports clean deduplicated CSV', async () => {
    const query = createQueryBuilderMock({
      count: 2,
      rows: [
        {
          id: 101,
          email: 'buyer@gmail.com',
          emailDomain: 'gmail.com',
          typoResolvedEmail: null,
          acquisitionSource: 'supplikit_orders',
        },
        {
          id: 102,
          email: 'buyer@gmail.com',
          emailDomain: 'gmail.com',
          typoResolvedEmail: null,
          acquisitionSource: 'supplikit_orders',
        },
      ],
    });
    emailRepository.createQueryBuilder.mockReturnValue(query);

    const exported = await service.exportSegmentCsv({ segment: 'external_review' });

    expect(query.andWhere).toHaveBeenCalledWith('email.customerId IS NOT NULL');
    expect(exported.total).toBe(1);
    expect(exported.csv).toContain('email,email_id,original_email,domain,source');
    expect(exported.csv).toContain('buyer@gmail.com,101,buyer@gmail.com,gmail.com,supplikit_orders');
  });

  it('preserves paid email_batch results even when ZeroBounce returns partial per-address errors', async () => {
    const partialPayload = {
      email_batch: [
        { address: 'good@gmail.com', status: 'valid', sub_status: '' },
      ],
      errors: [
        { email_address: 'bad..syntax@gmail.com', error: 'Invalid email address' },
      ],
    };
    const response = new Response(JSON.stringify(partialPayload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

    const parsed = await (service as any).readZeroBounceResponse('validatebatch', response);
    expect(parsed.email_batch).toHaveLength(1);

    const normalized = (service as any).normalizeBatchResponse(parsed, [
      { id: 10, email: 'good@gmail.com', originalEmail: 'good@gmail.com' },
      { id: 11, email: 'bad..syntax@gmail.com', originalEmail: 'bad..syntax@gmail.com' },
    ]);
    expect(normalized).toEqual([
      expect.objectContaining({ email: 'good@gmail.com', emailId: 10, providerStatus: 'valid' }),
      expect.objectContaining({
        email: 'bad..syntax@gmail.com',
        emailId: 11,
        providerStatus: 'invalid',
        providerSubStatus: 'invalid_syntax',
      }),
    ]);
  });

  it('includes unlinked accepted typo rows in typo_resolved while skipping already-safe clean targets', async () => {
    const query = createQueryBuilderMock({ count: 390, rows: [] });
    emailRepository.createQueryBuilder.mockReturnValue(query);
    configService.get.mockReturnValue(undefined);

    await service.previewSegment({
      segment: 'typo_resolved',
      includeCredits: false,
    });

    expect(query.andWhere).not.toHaveBeenCalledWith('email.customerId IS NOT NULL');
    expect(query.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('cleanEmail.email = email.typoResolvedEmail'),
    );
  });
});

function createQueryBuilderMock(options: { count: number; rows: any[] }) {
  const query: Record<string, jest.Mock> = {
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    select: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getMany: jest.fn().mockResolvedValue(options.rows),
    getCount: jest.fn().mockResolvedValue(options.count),
    clone: jest.fn(),
  };

  Object.keys(query).forEach((key) => {
    if (!['getMany', 'getCount'].includes(key)) {
      query[key].mockReturnValue(query);
    }
  });
  query.clone.mockReturnValue(query);

  return query;
}
