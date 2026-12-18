import { ImportSourceType } from '@shared/enums/import-source.enum';
import { ExternalValidationProvider, SendEligibility } from '@shared/enums/email-validation.enum';
import { VerificationStatus } from '@shared/enums/verification-status.enum';
import { FilterValidator } from '../../email-verification/validators/filter.validator';
import { Email } from '../entities/email.entity';
import { SendEligibilityService } from './send-eligibility.service';
import { EmailsService } from './emails.service';

describe('EmailsService', () => {
  let service: EmailsService;
  let emailRepository: {
    find: jest.Mock;
    findOne: jest.Mock;
    findOneOrFail: jest.Mock;
    update: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
  };
  let emailSourceRepository: {
    findOne: jest.Mock;
    save: jest.Mock;
  };
  let bounceRecoveryRepository: {
    createQueryBuilder: jest.Mock;
  };

  beforeEach(() => {
    emailRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      findOneOrFail: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      save: jest.fn(),
      create: jest.fn((data) => data),
    };
    emailSourceRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockResolvedValue({ id: 1 }),
    };
    bounceRecoveryRepository = {
      createQueryBuilder: jest.fn(),
    };

    service = new EmailsService(
      emailRepository as any,
      emailSourceRepository as any,
      bounceRecoveryRepository as any,
      new FilterValidator(),
      new SendEligibilityService(),
    );
  });

  it('removes a typo candidate from review when it is marked as test', async () => {
    const existingEmail = {
      id: 123,
      email: 'client@gamil.com',
      emailDomain: 'gamil.com',
      hasTypo: true,
      typoSuggestion: 'client@gmail.com',
      typoResolutionStatus: 'pending',
      verificationStatus: VerificationStatus.RISKY,
      qualityScore: 45,
    } as Email;
    const updatedEmail = {
      ...existingEmail,
      hasTypo: false,
      typoSuggestion: null,
      typoResolutionStatus: 'ignored',
      verificationStatus: VerificationStatus.INVALID,
      qualityScore: 0,
    } as Email;

    emailRepository.findOne
      .mockResolvedValueOnce(existingEmail)
      .mockResolvedValueOnce(updatedEmail);

    await expect(
      service.markAsTestEmail(' client@gamil.com ', {
        reason: 'Marked as test from review',
        sourceIdentifier: 'quality_gate_test_supplikit_order_1',
      }),
    ).resolves.toMatchObject({
      id: 123,
      email: 'client@gamil.com',
      hasTypo: false,
      typoResolutionStatus: 'ignored',
      verificationStatus: VerificationStatus.INVALID,
    });

    expect(emailRepository.update).toHaveBeenCalledWith(
      123,
      expect.objectContaining({
        verificationStatus: VerificationStatus.INVALID,
        qualityScore: 0,
        hasTypo: false,
        typoSuggestion: null,
        typoResolutionStatus: 'ignored',
        typoResolvedEmail: null,
        typoResolutionNote: 'Marked as test from review',
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: 'invalid',
        lastValidationSource: ExternalValidationProvider.MANUAL,
      }),
    );
    expect(emailSourceRepository.findOne).toHaveBeenCalledWith({
      where: {
        emailId: 123,
        sourceType: ImportSourceType.MANUAL,
        sourceIdentifier: 'quality_gate_test_supplikit_order_1',
      },
    });
  });

  it('accepts a manual typo correction by promoting a clean target email and superseding the misspelled row', async () => {
    const existingEmail = {
      id: 77,
      email: 'maria@gmial.com',
      emailDomain: 'gmial.com',
      customerId: 501,
      firstName: 'Maria',
      hasTypo: true,
      typoSuggestion: null,
      typoResolutionStatus: 'pending',
      verificationStatus: VerificationStatus.INVALID,
      qualityScore: 0,
      isDisposable: false,
      isRoleBased: false,
    } as Email;
    const updatedEmail = {
      ...existingEmail,
      customerId: null,
      typoSuggestion: 'maria@gmail.com',
      typoResolvedEmail: 'maria@gmail.com',
      typoResolutionStatus: 'accepted',
      verificationStatus: VerificationStatus.INVALID,
    } as Email;

    emailRepository.findOne
      .mockResolvedValueOnce(existingEmail)
      .mockResolvedValueOnce(null);
    emailRepository.save.mockResolvedValueOnce({
      id: 88,
      email: 'maria@gmail.com',
    });
    emailRepository.findOneOrFail.mockResolvedValue(updatedEmail);

    await expect(
      service.resolveTypoCandidate(77, {
        action: 'accept',
        resolvedEmail: 'maria@gmail.com',
        note: 'Manual correction from import audit',
      }),
    ).resolves.toMatchObject({
      id: 77,
      typoResolvedEmail: 'maria@gmail.com',
      typoResolutionStatus: 'accepted',
    });

    expect(emailRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'maria@gmail.com',
        emailDomain: 'gmail.com',
        customerId: 501,
        hasTypo: false,
        sendEligibility: SendEligibility.REVIEW,
        doNotSendReason: 'external_validation_internal_smtp_failed',
      }),
    );
    expect(emailRepository.update).toHaveBeenCalledWith(
      77,
      expect.objectContaining({
        customerId: null,
        hasTypo: true,
        typoSuggestion: 'maria@gmail.com',
        typoResolvedEmail: 'maria@gmail.com',
        typoResolutionStatus: 'accepted',
        verificationStatus: VerificationStatus.INVALID,
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: 'typo_superseded_by_resolved_email',
      }),
    );
  });

  it('uses an accepted typo correction as the effective campaign address', () => {
    expect((service as any).getEffectiveEmailAddress({
      email: 'maria@gmial.com',
      typoResolutionStatus: 'accepted',
      typoResolvedEmail: 'maria@gmail.com',
    })).toBe('maria@gmail.com');
  });

  it('records order provenance on pre-existing emails without burning auto-increment IDs or setting consentGiven=true', async () => {
    emailRepository.find.mockResolvedValue([
      { id: 42, email: 'existing@gmail.com' },
    ]);
    emailRepository.findOne.mockResolvedValue(null);
    emailRepository.save.mockResolvedValue({ id: 99, email: 'newbuyer@gmail.com' });
    emailSourceRepository.findOne.mockResolvedValue(null);

    const result = await service.bulkCreate(
      [
        { email: 'Existing@Gmail.com', firstName: 'Ion' },
        { email: 'NewBuyer@Gmail.com', firstName: 'Ana' },
      ],
      ImportSourceType.INVENTORYPAL_ORDER,
      'supplikit_order_55102',
    );

    expect(result).toEqual({ imported: 1, duplicates: 1, errors: 0 });
    expect(emailRepository.save).toHaveBeenCalledTimes(1);
    expect(emailSourceRepository.save).toHaveBeenCalledTimes(2);
    expect(emailSourceRepository.save).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        emailId: 42,
        sourceType: ImportSourceType.INVENTORYPAL_ORDER,
        sourceIdentifier: 'supplikit_order_55102',
        consentGiven: false,
      }),
    );
    expect(emailSourceRepository.save).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        emailId: 99,
        sourceType: ImportSourceType.INVENTORYPAL_ORDER,
        sourceIdentifier: 'supplikit_order_55102',
        consentGiven: false,
      }),
    );
  });
});
