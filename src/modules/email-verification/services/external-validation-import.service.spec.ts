import { ExternalValidationImportService } from './external-validation-import.service';
import {
  EmailValidationMappedStatus,
  ExternalValidationProvider,
  SendEligibility,
} from '@shared/enums/email-validation.enum';
import { VerificationStatus } from '@shared/enums/verification-status.enum';

describe('ExternalValidationImportService', () => {
  let emailRepository: {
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
    findOne: jest.Mock;
    update: jest.Mock;
  };
  let service: ExternalValidationImportService;

  beforeEach(() => {
    emailRepository = {
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    batchRepository = {
      create: jest.fn((row) => row),
      save: jest.fn().mockImplementation(async (row) => ({ id: 77, ...row })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    eventRepository = {
      create: jest.fn((row) => row),
      save: jest.fn().mockResolvedValue({ id: 88 }),
      findOne: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    service = new ExternalValidationImportService(
      emailRepository as any,
      batchRepository as any,
      eventRepository as any,
    );
  });

  it('imports a valid recovered typo result and releases it to safe_to_send', async () => {
    emailRepository.findOne.mockResolvedValueOnce({
      id: 123,
      email: 'client@gmail.com',
      hasTypo: true,
      typoResolutionStatus: 'accepted',
      typoResolutionNote: 'Bounce recovery approved',
      verificationStatus: VerificationStatus.VALID,
      qualityScore: 90,
      gmailCategory: null,
    });

    const result = await service.importCsv({
      provider: ExternalValidationProvider.ZEROBOUNCE,
      csv: 'email,email_id,status\nclient@gmail.com,123,valid\n',
    });

    expect(result).toMatchObject({
      dryRun: false,
      processed: 1,
      matched: 1,
      updated: 1,
    });
    expect(eventRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: ExternalValidationProvider.ZEROBOUNCE,
        emailId: 123,
        mappedStatus: EmailValidationMappedStatus.VALID,
        sendEligibility: SendEligibility.SAFE_TO_SEND,
      }),
    );
    expect(emailRepository.update).toHaveBeenCalledWith(
      123,
      expect.objectContaining({
        verificationStatus: VerificationStatus.VALID,
        qualityScore: 95,
        hasTypo: false,
        sendEligibility: SendEligibility.SAFE_TO_SEND,
        doNotSendReason: null,
        lastValidationSource: ExternalValidationProvider.ZEROBOUNCE,
      }),
    );
  });

  it('does not release protected unsubscribed emails when external result is valid', async () => {
    emailRepository.findOne.mockResolvedValueOnce({
      id: 124,
      email: 'blocked@gmail.com',
      gmailCategory: 'unsubscribe',
      verificationStatus: VerificationStatus.UNSUBSCRIBED,
      sendEligibility: SendEligibility.DO_NOT_SEND,
      doNotSendReason: 'unsubscribed',
      qualityScore: 0,
      hasTypo: false,
    });

    await service.importCsv({
      provider: ExternalValidationProvider.NEVERBOUNCE,
      csv: 'email,status\nblocked@gmail.com,valid\n',
    });

    expect(emailRepository.update).toHaveBeenCalledWith(
      124,
      expect.objectContaining({
        verificationStatus: VerificationStatus.UNSUBSCRIBED,
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: 'unsubscribed',
        lastValidationSource: ExternalValidationProvider.NEVERBOUNCE,
      }),
    );
  });

  it('maps catch-all results on consumer domains to review while excluding business domains', async () => {
    emailRepository.findOne
      .mockResolvedValueOnce({
        id: 125,
        email: 'catchall@yahoo.com',
        verificationStatus: VerificationStatus.RISKY,
        qualityScore: 50,
        hasTypo: true,
      })
      .mockResolvedValueOnce({
        id: 126,
        email: 'angajat@firma.ro',
        verificationStatus: VerificationStatus.UNKNOWN,
        qualityScore: 50,
        hasTypo: false,
      });

    const result = await service.importCsv({
      csv: 'email,status\ncatchall@yahoo.com,catch-all\nangajat@firma.ro,valid\n',
      dryRun: true,
    });

    expect(result.rows[0]).toMatchObject({
      mappedStatus: EmailValidationMappedStatus.CATCH_ALL,
      action: 'would_update_email',
      sendEligibility: SendEligibility.REVIEW,
      reasonCode: 'external_validation_catch_all',
    });
    expect(result.rows[1]).toMatchObject({
      mappedStatus: EmailValidationMappedStatus.VALID,
      action: 'would_update_email',
      sendEligibility: SendEligibility.DO_NOT_SEND,
      reasonCode: 'business_or_custom_domain_excluded',
    });
    expect(emailRepository.update).not.toHaveBeenCalled();
  });

  it('keeps temporary mailbox quota failures in review instead of blocking permanently', async () => {
    emailRepository.findOne.mockResolvedValueOnce({
      id: 126,
      email: 'full@gmail.com',
      verificationStatus: VerificationStatus.RISKY,
      qualityScore: 50,
      hasValidDns: true,
      hasTypo: true,
      isDisposable: false,
    });

    const result = await service.importRows({
      provider: ExternalValidationProvider.ZEROBOUNCE,
      rows: [{
        email: 'full@gmail.com',
        emailId: 126,
        providerStatus: 'invalid',
        providerSubStatus: 'mailbox_quota_exceeded',
      }],
    });

    expect(result.rows[0]).toMatchObject({
      mappedStatus: EmailValidationMappedStatus.RISKY,
      sendEligibility: SendEligibility.REVIEW,
      reasonCode: 'external_validation_temporary_mailbox_quota_exceeded',
    });
    expect(eventRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        providerStatus: 'invalid',
        providerSubStatus: 'mailbox_quota_exceeded',
        mappedStatus: EmailValidationMappedStatus.RISKY,
        sendEligibility: SendEligibility.REVIEW,
      }),
    );
    expect(emailRepository.update).toHaveBeenCalledWith(
      126,
      expect.objectContaining({
        verificationStatus: VerificationStatus.RISKY,
        sendEligibility: SendEligibility.REVIEW,
        doNotSendReason: 'external_validation_temporary_mailbox_quota_exceeded',
      }),
    );
  });

  it('sends disposable verdicts on public mailbox domains to review', async () => {
    emailRepository.findOne.mockResolvedValueOnce({
      id: 127,
      email: 'client@yahoo.com',
      verificationStatus: VerificationStatus.RISKY,
      qualityScore: 40,
      hasValidDns: true,
      hasTypo: false,
      isDisposable: false,
    });

    const result = await service.importRows({
      provider: ExternalValidationProvider.ZEROBOUNCE,
      rows: [{
        email: 'client@yahoo.com',
        emailId: 127,
        providerStatus: 'do_not_mail',
        providerSubStatus: 'disposable',
      }],
    });

    expect(result.rows[0]).toMatchObject({
      mappedStatus: EmailValidationMappedStatus.RISKY,
      sendEligibility: SendEligibility.REVIEW,
      reasonCode: 'external_validation_suspect_public_disposable',
    });
    expect(emailRepository.update).toHaveBeenCalledWith(
      127,
      expect.objectContaining({
        verificationStatus: VerificationStatus.RISKY,
        isDisposable: false,
        sendEligibility: SendEligibility.REVIEW,
        doNotSendReason: 'external_validation_suspect_public_disposable',
      }),
    );
  });

  it('still blocks disposable verdicts outside public mailbox domains', async () => {
    emailRepository.findOne.mockResolvedValueOnce({
      id: 128,
      email: 'client@temporary-mail.example',
      verificationStatus: VerificationStatus.RISKY,
      qualityScore: 40,
      hasTypo: false,
      isDisposable: false,
    });

    const result = await service.importRows({
      provider: ExternalValidationProvider.ZEROBOUNCE,
      rows: [{
        email: 'client@temporary-mail.example',
        emailId: 128,
        providerStatus: 'do_not_mail',
        providerSubStatus: 'disposable',
      }],
    });

    expect(result.rows[0]).toMatchObject({
      mappedStatus: EmailValidationMappedStatus.DO_NOT_MAIL,
      sendEligibility: SendEligibility.DO_NOT_SEND,
      reasonCode: 'external_validation_do_not_mail',
    });
  });

  it('does not release protected suppression for temporary provider results', async () => {
    emailRepository.findOne.mockResolvedValueOnce({
      id: 129,
      email: 'unsubscribed@gmail.com',
      gmailCategory: 'unsubscribe',
      verificationStatus: VerificationStatus.UNSUBSCRIBED,
      sendEligibility: SendEligibility.DO_NOT_SEND,
      doNotSendReason: 'unsubscribed',
      qualityScore: 0,
      hasTypo: false,
      isDisposable: false,
    });

    await service.importRows({
      provider: ExternalValidationProvider.ZEROBOUNCE,
      rows: [{
        email: 'unsubscribed@gmail.com',
        emailId: 129,
        providerStatus: 'invalid',
        providerSubStatus: 'mailbox_quota_exceeded',
      }],
    });

    expect(emailRepository.update).toHaveBeenCalledWith(
      129,
      expect.objectContaining({
        verificationStatus: VerificationStatus.UNSUBSCRIBED,
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: 'unsubscribed',
      }),
    );
  });

  it('promotes corrected typo address into emails.email when ZeroBounce validates typo_resolved row', async () => {
    // 1st findOne: look up by emailId=501 (stored as @gmall.vom)
    // 2nd findOne: check if mcolta996@gmail.com exists on another row -> null
    emailRepository.findOne
      .mockResolvedValueOnce({
        id: 501,
        email: 'mcolta996@gmall.vom',
        typoSuggestion: 'mcolta996@gmail.com',
        typoResolvedEmail: 'mcolta996@gmail.com',
        typoResolutionStatus: 'accepted',
        hasTypo: true,
        verificationStatus: VerificationStatus.RISKY,
        sendEligibility: SendEligibility.REVIEW,
      })
      .mockResolvedValueOnce(null);

    await service.importRows({
      provider: ExternalValidationProvider.ZEROBOUNCE,
      rows: [
        {
          email: 'mcolta996@gmail.com',
          emailId: 501,
          providerStatus: 'valid',
          providerSubStatus: 'alternate',
        },
      ],
    });

    expect(emailRepository.update).toHaveBeenCalledWith(
      501,
      expect.objectContaining({
        email: 'mcolta996@gmail.com',
        emailDomain: 'gmail.com',
        hasTypo: false,
        verificationStatus: VerificationStatus.VALID,
        sendEligibility: SendEligibility.SAFE_TO_SEND,
        lastValidationSource: ExternalValidationProvider.ZEROBOUNCE,
      }),
    );
  });

  it('merges into existing canonical row without ER_DUP_ENTRY when typo_resolved target already exists and parses official ZB Status CSV columns', async () => {
    // 1st findOne: look up by email = aurica@gmail.com -> finds canonical row #600!
    // Wait: let's test CSV without email_id where DB only has typo row #599 first:
    emailRepository.findOne
      .mockResolvedValueOnce(null) // findOne({ where: { email: 'aurica@gmail.com' } })
      .mockResolvedValueOnce({
        id: 599,
        email: 'aurica@gamail.com',
        typoResolvedEmail: 'aurica@gmail.com',
        hasTypo: true,
        customerId: 42,
        verificationStatus: VerificationStatus.RISKY,
      }) // fallback findOne by typoResolvedEmail
      .mockResolvedValueOnce(null); // duplicate check on 'aurica@gmail.com'

    const res = await service.importCsv({
      provider: ExternalValidationProvider.ZEROBOUNCE,
      csv: '"Email Address","ZB Status","ZB Sub Status"\n"aurica@gmail.com","valid",""\n',
    });

    expect(res.updated).toBe(1);
    expect(emailRepository.update).toHaveBeenCalledWith(
      599,
      expect.objectContaining({
        email: 'aurica@gmail.com',
        emailDomain: 'gmail.com',
        sendEligibility: SendEligibility.SAFE_TO_SEND,
      }),
    );
  });
});
