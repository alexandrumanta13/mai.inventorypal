import { EmailVerifierService } from './email-verifier.service';
import { VerificationStatus } from '@shared/enums/verification-status.enum';
import { SendEligibilityService } from '@modules/emails/services/send-eligibility.service';

describe('EmailVerifierService', () => {
  it('does not hard-suppress public mailbox SMTP failures', async () => {
    const emailRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: 20,
        email: 'client@yahoo.com',
        hasTypo: false,
        typoSuggestion: null,
        typoResolutionStatus: null,
        gmailCategory: null,
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const historyRepository = {
      save: jest.fn().mockResolvedValue({ id: 1 }),
    };
    const syntaxValidator = {
      validate: jest.fn().mockReturnValue({ isValid: true }),
    };
    const dnsValidator = {
      validate: jest.fn().mockResolvedValue({ isValid: true }),
    };
    const smtpValidator = {
      validate: jest.fn().mockResolvedValue({
        isValid: false,
        isValidMailbox: false,
        reason: 'Mailbox not found.',
      }),
    };
    const filterValidator = {
      validate: jest.fn().mockReturnValue({
        isDisposable: false,
        isRoleBased: false,
        hasSuggestedCorrection: false,
        suggestedEmail: null,
      }),
    };
    const sendEligibilityService = new SendEligibilityService();
    const service = new EmailVerifierService(
      emailRepository as any,
      {} as any,
      historyRepository as any,
      syntaxValidator as any,
      dnsValidator as any,
      smtpValidator as any,
      filterValidator as any,
      sendEligibilityService,
    );

    const result = await service.verifyEmail('client@yahoo.com');

    expect(result.status).toBe(VerificationStatus.UNKNOWN);
    expect(emailRepository.update).toHaveBeenCalledWith(
      20,
      expect.objectContaining({
        verificationStatus: VerificationStatus.UNKNOWN,
        sendEligibility: 'review',
        doNotSendReason: 'external_validation_internal_smtp_failed',
      }),
    );
    expect(historyRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        finalStatus: VerificationStatus.UNKNOWN,
        smtpValid: false,
        verificationDetails: expect.objectContaining({
          smtp: expect.objectContaining({
            requiresExternalValidation: true,
            externalReviewReason: 'public_mailbox_smtp_untrusted',
          }),
        }),
      }),
    );
  });

  it('preserves accepted typo/recovery gate during internal validation', async () => {
    const emailRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: 10,
        email: 'client@gmail.com',
        hasTypo: true,
        typoSuggestion: 'client@gamil.com',
        typoResolutionStatus: 'accepted',
        typoResolvedEmail: 'client@gmail.com',
        gmailCategory: null,
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const historyRepository = {
      save: jest.fn().mockResolvedValue({ id: 1 }),
    };
    const sendEligibilityService = new SendEligibilityService();
    const service = new EmailVerifierService(
      emailRepository as any,
      {} as any,
      historyRepository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      sendEligibilityService,
    );

    await (service as any).saveVerification('client@gmail.com', {
      status: VerificationStatus.VALID,
      qualityScore: 90,
      hasValidSyntax: true,
      hasValidDns: true,
      hasValidSmtp: true,
      isDisposable: false,
      isRoleBased: false,
      suggestedEmail: null,
      details: {},
      durationMs: 100,
    });

    expect(emailRepository.update).toHaveBeenCalledWith(
      10,
      expect.objectContaining({
        verificationStatus: VerificationStatus.VALID,
        hasTypo: true,
        typoSuggestion: 'client@gamil.com',
        sendEligibility: 'review',
        doNotSendReason: 'typo_accepted_external_validation_required',
      }),
    );
  });

  it('never probes outbound Port 25 when EMAIL_VERIFICATION_SMTP_ENABLED=false, queuing B2C consumers for ZeroBounce and excluding B2B domains', async () => {
    const prev = process.env.EMAIL_VERIFICATION_SMTP_ENABLED;
    process.env.EMAIL_VERIFICATION_SMTP_ENABLED = 'false';
    try {
      const emailRepository = {
        findOne: jest.fn()
          .mockResolvedValueOnce({
            id: 30,
            email: 'maria.client@gmail.com',
            emailDomain: null,
            customerId: 500,
            hasTypo: false,
            typoSuggestion: null,
            typoResolutionStatus: null,
            gmailCategory: null,
          })
          .mockResolvedValueOnce({
            id: 31,
            email: 'director@firma.ro',
            emailDomain: null,
            customerId: 501,
            hasTypo: false,
            typoSuggestion: null,
            typoResolutionStatus: null,
            gmailCategory: null,
          }),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
      };
      const historyRepository = { save: jest.fn().mockResolvedValue({ id: 2 }) };
      const smtpValidator = { validate: jest.fn() };
      const service = new EmailVerifierService(
        emailRepository as any,
        {} as any,
        historyRepository as any,
        { validate: jest.fn().mockReturnValue({ isValid: true }) } as any,
        { validate: jest.fn().mockResolvedValue({ isValid: true }) } as any,
        smtpValidator as any,
        {
          validate: jest.fn().mockReturnValue({
            isDisposable: false,
            isRoleBased: false,
            hasSuggestedCorrection: false,
            suggestedEmail: null,
          }),
        } as any,
        new SendEligibilityService(),
      );

      const consumerResult = await service.verifyEmail('maria.client@gmail.com');
      expect(smtpValidator.validate).not.toHaveBeenCalled();
      expect(consumerResult.status).toBe(VerificationStatus.UNKNOWN);
      expect(emailRepository.update).toHaveBeenCalledWith(
        30,
        expect.objectContaining({
          emailDomain: 'gmail.com',
          verificationStatus: VerificationStatus.UNKNOWN,
          sendEligibility: 'review',
          doNotSendReason: 'external_validation_internal_smtp_failed',
        }),
      );

      await service.verifyEmail('director@firma.ro');
      expect(emailRepository.update).toHaveBeenCalledWith(
        31,
        expect.objectContaining({
          emailDomain: 'firma.ro',
          sendEligibility: 'do_not_send',
          doNotSendReason: 'business_or_custom_domain_excluded',
        }),
      );
    } finally {
      if (prev === undefined) {
        delete process.env.EMAIL_VERIFICATION_SMTP_ENABLED;
      } else {
        process.env.EMAIL_VERIFICATION_SMTP_ENABLED = prev;
      }
    }
  });

  it('marks non-typo customers with a recent order (<=180d) and no bounce as VALID/safe_to_send without ZeroBounce', async () => {
    const prev = process.env.EMAIL_VERIFICATION_SMTP_ENABLED;
    process.env.EMAIL_VERIFICATION_SMTP_ENABLED = 'false';
    try {
      const emailRepository = {
        manager: {
          query: jest.fn().mockResolvedValue([{ maxLastOrderDate: '2026-11-25' }]),
        },
        findOne: jest.fn().mockResolvedValue({
          id: 44,
          email: 'client.activ@yahoo.com',
          emailDomain: 'yahoo.com',
          customerId: 901,
          hasTypo: false,
          typoSuggestion: null,
          typoResolutionStatus: null,
          gmailCategory: null,
        }),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
      };
      const historyRepository = { save: jest.fn().mockResolvedValue({ id: 3 }) };
      const smtpValidator = { validate: jest.fn() };
      const service = new EmailVerifierService(
        emailRepository as any,
        {} as any,
        historyRepository as any,
        { validate: jest.fn().mockReturnValue({ isValid: true }) } as any,
        { validate: jest.fn().mockResolvedValue({ isValid: true }) } as any,
        smtpValidator as any,
        {
          validate: jest.fn().mockReturnValue({
            isDisposable: false,
            isRoleBased: false,
            hasSuggestedCorrection: false,
            suggestedEmail: null,
          }),
        } as any,
        new SendEligibilityService(),
      );

      const result = await service.verifyEmail('client.activ@yahoo.com');

      expect(smtpValidator.validate).not.toHaveBeenCalled();
      expect(result.status).toBe(VerificationStatus.VALID);
      expect(result.qualityScore).toBe(85);
      expect(emailRepository.update).toHaveBeenCalledWith(
        44,
        expect.objectContaining({
          verificationStatus: VerificationStatus.VALID,
          sendEligibility: 'safe_to_send',
          doNotSendReason: null,
        }),
      );
    } finally {
      if (prev === undefined) {
        delete process.env.EMAIL_VERIFICATION_SMTP_ENABLED;
      } else {
        process.env.EMAIL_VERIFICATION_SMTP_ENABLED = prev;
      }
    }
  });
});
