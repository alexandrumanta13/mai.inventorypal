import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { createHash } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Email } from '@modules/emails/entities/email.entity';
import { EmailsService, CreateEmailDto } from '@modules/emails/services/emails.service';
import { ImportSourceType } from '@shared/enums/import-source.enum';
import { ExternalValidationProvider, SendEligibility } from '@shared/enums/email-validation.enum';
import { VerificationStatus } from '@shared/enums/verification-status.enum';
import { PUBLIC_MAILBOX_DOMAINS_CORE_RO } from '@shared/email-domain-classification';
import { FilterValidator } from '../validators/filter.validator';
import { SyntaxValidator } from '../validators/syntax.validator';
import { VerificationJobData } from '../processors/verification.processor';

export type IntakeDecisionType =
  | 'accepted_pending_validation'
  | 'auto_corrected_domain_typo'
  | 'needs_typo_review'
  | 'needs_manual_review'
  | 'blocked';

export type IntakeReasonCode =
  | 'accepted'
  | 'empty'
  | 'invalid_shape'
  | 'invalid_syntax'
  | 'test_or_placeholder'
  | 'existing_suppressed'
  | 'common_domain_typo'
  | 'name_localpart_typo'
  | 'disposable'
  | 'role_based';

export interface IntakeDecision {
  accepted: boolean;
  decision: IntakeDecisionType;
  normalizedEmail: string;
  originalEmail?: string;
  reasonCode: IntakeReasonCode;
  reason: string;
  suggestedEmail?: string;
  isDisposable?: boolean;
  isRoleBased?: boolean;
  existingStatus?: VerificationStatus;
}

export interface IntakeOverview {
  totals: {
    emails: number;
    pendingValidation: number;
    safeToSend: number;
    riskyOrReview: number;
    doNotSend: number;
    typoReview: number;
    bounceInvalid: number;
  };
  byStatus: Record<string, number>;
  topCommercialDomains: Array<{
    domain: string;
    count: number;
    pendingValidation: number;
    validated: number;
  }>;
}

export interface QueueValidationOptions {
  skipSmtp?: boolean;
  force?: boolean;
  trigger?: string;
}

@Injectable()
export class ValidationIntakeGateService {
  private readonly logger = new Logger(ValidationIntakeGateService.name);
  private readonly internalSmtpRetryCooldownMs = 24 * 60 * 60 * 1000;

  private readonly blockedLocalParts = new Set([
    'test',
    'client',
    'unknown',
    'noemail',
    'no-email',
    'no_email',
  ]);

  private readonly publicMailboxDomains = PUBLIC_MAILBOX_DOMAINS_CORE_RO;

  constructor(
    @InjectRepository(Email)
    private readonly emailRepository: Repository<Email>,
    @InjectQueue('email-verification')
    private readonly verificationQueue: Queue<VerificationJobData>,
    private readonly emailsService: EmailsService,
    private readonly syntaxValidator: SyntaxValidator,
    private readonly filterValidator: FilterValidator,
  ) {}

  async evaluate(
    email: string | null | undefined,
    context: { firstName?: string | null; lastName?: string | null; fullName?: string | null } = {},
  ): Promise<IntakeDecision> {
    const normalizedEmail = this.normalizeEmail(email);

    if (!normalizedEmail) {
      return this.blocked('', 'empty', 'Email is empty');
    }

    if (!this.hasBasicShape(normalizedEmail)) {
      return this.blocked(normalizedEmail, 'invalid_shape', 'Email shape is not importable');
    }

    const syntaxResult = this.syntaxValidator.validate(normalizedEmail);
    if (!syntaxResult.isValid) {
      return this.blocked(
        normalizedEmail,
        'invalid_syntax',
        syntaxResult.reason || 'Invalid email syntax',
      );
    }

    const [localPart, domain] = normalizedEmail.split('@');
    if (
      this.blockedLocalParts.has(localPart) ||
      localPart.startsWith('test+') ||
      normalizedEmail === 'test@example.com' ||
      normalizedEmail === 'client@example.com' ||
      normalizedEmail === 'example@example.com' ||
      /^test(\+[^@]+)?@example\./.test(normalizedEmail)
    ) {
      return this.blocked(
        normalizedEmail,
        'test_or_placeholder',
        'Known test or placeholder address',
      );
    }

    const existingEmail = await this.emailRepository.findOne({ where: { email: normalizedEmail } });
    if (existingEmail && this.isHardSuppressedEmail(existingEmail)) {
      return {
        accepted: false,
        decision: 'blocked',
        normalizedEmail,
        reasonCode: 'existing_suppressed',
        reason: `Existing email is suppressed as ${existingEmail.verificationStatus}`,
        existingStatus: existingEmail.verificationStatus,
      };
    }

    const filterResult = this.filterValidator.validate(normalizedEmail, context);
    if (filterResult.isProfaneOrPlaceholder) {
      return this.blocked(
        normalizedEmail,
        'test_or_placeholder',
        filterResult.reason || 'Profane or placeholder address',
      );
    }
    if (filterResult.hasSuggestedCorrection && filterResult.suggestedEmail) {
      const suggestedEmail = this.normalizeEmail(filterResult.suggestedEmail);
      const existingSuggested = await this.emailRepository.findOne({
        where: { email: suggestedEmail },
      });
      if (existingSuggested && this.isHardSuppressedEmail(existingSuggested)) {
        return {
          accepted: false,
          decision: 'blocked',
          normalizedEmail: suggestedEmail,
          originalEmail: normalizedEmail,
          reasonCode: 'existing_suppressed',
          reason: `Auto-corrected target ${suggestedEmail} is suppressed as ${existingSuggested.verificationStatus}`,
          suggestedEmail,
          existingStatus: existingSuggested.verificationStatus,
        };
      }

      return {
        accepted: true,
        decision: 'auto_corrected_domain_typo',
        normalizedEmail: suggestedEmail,
        originalEmail: normalizedEmail,
        reasonCode: 'common_domain_typo',
        reason: `Auto-corrected common-domain typo ${normalizedEmail} -> ${suggestedEmail}`,
        suggestedEmail,
        isDisposable: false,
        isRoleBased: filterResult.isRoleBased,
        existingStatus: existingSuggested?.verificationStatus ?? existingEmail?.verificationStatus,
      };
    }

    if (filterResult.isDisposable) {
      return {
        accepted: false,
        decision: 'blocked',
        normalizedEmail,
        reasonCode: 'disposable',
        reason: filterResult.reason || 'Disposable email domain',
        isDisposable: true,
        isRoleBased: filterResult.isRoleBased,
        existingStatus: existingEmail?.verificationStatus,
      };
    }

    if (filterResult.isRoleBased) {
      return {
        accepted: true,
        decision: 'needs_manual_review',
        normalizedEmail,
        reasonCode: 'role_based',
        reason: filterResult.reason || 'Role-based email address',
        isDisposable: false,
        isRoleBased: true,
        existingStatus: existingEmail?.verificationStatus,
      };
    }

    return {
      accepted: true,
      decision: 'accepted_pending_validation',
      normalizedEmail,
      reasonCode: 'accepted',
      reason: domain ? `Accepted from ${domain}; queued for validation` : 'Accepted; queued for validation',
      isDisposable: false,
      isRoleBased: false,
      existingStatus: existingEmail?.verificationStatus,
    };
  }

  async prepareImportCandidate(
    emailData: CreateEmailDto,
    sourceType: ImportSourceType,
    sourceIdentifier?: string,
  ): Promise<IntakeDecision> {
    const decision = await this.evaluate(emailData.email, {
      firstName: emailData.firstName,
      lastName: emailData.lastName,
    });

    if (
      decision.decision === 'auto_corrected_domain_typo' &&
      decision.originalEmail &&
      decision.suggestedEmail
    ) {
      await this.emailsService.recordAutoSupersededDomainTypo(
        {
          ...emailData,
          email: decision.originalEmail,
        },
        decision.suggestedEmail,
        sourceType,
        sourceIdentifier,
      );
    } else if (decision.decision === 'needs_typo_review') {
      await this.emailsService.storeTypoCandidate(
        {
          ...emailData,
          email: decision.normalizedEmail,
        },
        sourceType,
        sourceIdentifier,
        {
          suggestedEmail: decision.suggestedEmail,
          reason: decision.reasonCode,
        },
      );
    }

    if (decision.decision === 'blocked') {
      this.logger.warn(
        `Blocked intake candidate ${decision.normalizedEmail || '(empty)'}: ${decision.reason}`,
      );
    }

    return decision;
  }

  async queueValidation(email: string, options: QueueValidationOptions = {}): Promise<boolean> {
    const normalizedEmail = this.normalizeEmail(email);
    if (!normalizedEmail) {
      return false;
    }

    const emailRecord = await this.emailRepository.findOne({ where: { email: normalizedEmail } });
    if (!emailRecord) {
      return false;
    }

    if (
      this.isHardSuppressedEmail(emailRecord) ||
      emailRecord.hasTypo
    ) {
      return false;
    }

    if (!options.force && !this.shouldQueueIncrementalValidation(emailRecord)) {
      return false;
    }

    const deduplicationId = this.getVerificationDeduplicationId(normalizedEmail);
    const existingJobId = await this.verificationQueue.getDeduplicationJobId(deduplicationId);
    if (existingJobId) {
      this.logger.debug(
        `Skipped duplicate verification for ${normalizedEmail}; active job ${existingJobId}`,
      );
      return false;
    }

    await this.verificationQueue.add(
      'verify-email',
      {
        email: normalizedEmail,
        skipSmtp: options.skipSmtp || false,
        trigger: options.trigger || 'incremental_intake',
      },
      {
        attempts: 2,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
        deduplication: {
          id: deduplicationId,
        },
        removeOnComplete: 1000,
        removeOnFail: false,
      },
    );

    return true;
  }

  private shouldQueueIncrementalValidation(email: Partial<Email>): boolean {
    if (
      email.verificationStatus === VerificationStatus.PENDING ||
      email.sendEligibility === SendEligibility.PENDING
    ) {
      return true;
    }

    if (this.isInternalSmtpOnlyInvalid(email)) {
      return this.hasRetryCooldownElapsed(email.lastValidationAt || email.lastVerifiedAt);
    }

    return (
      email.sendEligibility === SendEligibility.REVIEW &&
      !email.lastValidationAt &&
      !email.lastVerifiedAt &&
      [VerificationStatus.UNKNOWN, VerificationStatus.RISKY].includes(email.verificationStatus)
    );
  }

  private hasRetryCooldownElapsed(lastAttempt: Date | null | undefined): boolean {
    if (!lastAttempt) {
      return true;
    }

    const lastAttemptAt = new Date(lastAttempt).getTime();
    return (
      Number.isFinite(lastAttemptAt) &&
      Date.now() - lastAttemptAt >= this.internalSmtpRetryCooldownMs
    );
  }

  private getVerificationDeduplicationId(email: string): string {
    const digest = createHash('sha256').update(email).digest('hex').slice(0, 32);
    return `email-verification-${digest}`;
  }

  private isHardSuppressedEmail(email: Partial<Email>): boolean {
    if (this.isInternalSmtpOnlyInvalid(email)) {
      return false;
    }

    return [
      VerificationStatus.INVALID,
      VerificationStatus.DISPOSABLE,
      VerificationStatus.UNSUBSCRIBED,
    ].includes(email.verificationStatus);
  }

  private isInternalSmtpOnlyInvalid(email: Partial<Email>): boolean {
    return (
      email.verificationStatus === VerificationStatus.INVALID &&
      email.hasValidSyntax === true &&
      email.hasValidDns === true &&
      email.hasValidSmtp === false &&
      (!email.doNotSendReason || email.doNotSendReason === 'invalid') &&
      (!email.lastValidationSource ||
        email.lastValidationSource === ExternalValidationProvider.INTERNAL)
    );
  }

  async getOverview(options: { includeDomains?: boolean } = {}): Promise<IntakeOverview> {
    const [
      statusRows,
      eligibilityRows,
      typoReview,
      gmailBounceRows,
      reasonBounceRows,
      topDomainRows,
    ] = await Promise.all([
      this.emailRepository
        .createQueryBuilder('email')
        .select('email.verificationStatus', 'status')
        .addSelect('COUNT(*)', 'count')
        .groupBy('email.verificationStatus')
        .getRawMany(),
      this.emailRepository
        .createQueryBuilder('email')
        .select('email.sendEligibility', 'eligibility')
        .addSelect('COUNT(*)', 'count')
        .groupBy('email.sendEligibility')
        .getRawMany(),
      this.emailRepository
        .createQueryBuilder('email')
        .where('email.hasTypo = true')
        .andWhere(
          '(email.typoResolutionStatus IS NULL OR email.typoResolutionStatus = :status)',
          { status: 'pending' },
        )
        .getCount(),
      this.emailRepository
        .createQueryBuilder('email')
        .select('email.gmailCategory', 'category')
        .addSelect('COUNT(*)', 'count')
        .where('email.gmailCategory = :category', { category: 'bounce' })
        .groupBy('email.gmailCategory')
        .getRawMany(),
      this.emailRepository
        .createQueryBuilder('email')
        .select('email.doNotSendReason', 'reason')
        .addSelect('COUNT(*)', 'count')
        .where('email.doNotSendReason IN (:...reasons)', {
          reasons: [
            'bounce',
            'bounce_after_unsubscribe',
            'elastic_hard_bounce',
            'elastic_hard_bounce_mailbox_not_found',
            'elastic_hard_bounce_account_disabled',
          ],
        })
        .groupBy('email.doNotSendReason')
        .getRawMany(),
      options.includeDomains
        ? this.emailRepository
            .createQueryBuilder('email')
            .select('email.emailDomain', 'domain')
            .addSelect('COUNT(*)', 'count')
            .addSelect(
              'SUM(CASE WHEN email.verificationStatus = :pendingStatus THEN 1 ELSE 0 END)',
              'pendingValidation',
            )
            .addSelect(
              'SUM(CASE WHEN email.verificationStatus = :validStatus THEN 1 ELSE 0 END)',
              'validated',
            )
            .where('email.emailDomain IN (:...domains)', { domains: this.publicMailboxDomains })
            .setParameters({
              pendingStatus: VerificationStatus.PENDING,
              validStatus: VerificationStatus.VALID,
            })
            .groupBy('email.emailDomain')
            .orderBy('count', 'DESC')
            .limit(12)
            .getRawMany()
        : Promise.resolve([]),
    ]);

    const byStatus = statusRows.reduce((acc, row) => {
      acc[row.status || 'unknown'] = Number(row.count || 0);
      return acc;
    }, {} as Record<string, number>);

    const byEligibility = eligibilityRows.reduce((acc, row) => {
      acc[row.eligibility || 'unknown'] = Number(row.count || 0);
      return acc;
    }, {} as Record<string, number>);

    const total = Object.values(byStatus).reduce<number>(
      (sum, count) => sum + Number(count || 0),
      0,
    );
    const pendingValidation = Number(byStatus[VerificationStatus.PENDING] || 0);
    const safeToSend = Number(byEligibility[SendEligibility.SAFE_TO_SEND] || 0);
    const riskyOrReview =
      Number(byEligibility[SendEligibility.REVIEW] || 0) +
      Number(byEligibility[SendEligibility.PENDING] || 0);
    const doNotSend = Number(byEligibility[SendEligibility.DO_NOT_SEND] || 0);
    const bounceInvalid =
      gmailBounceRows.reduce((sum, row) => sum + Number(row.count || 0), 0) +
      reasonBounceRows.reduce((sum, row) => sum + Number(row.count || 0), 0);

    return {
      totals: {
        emails: total,
        pendingValidation,
        safeToSend,
        riskyOrReview,
        doNotSend,
        typoReview,
        bounceInvalid,
      },
      byStatus,
      topCommercialDomains: topDomainRows.map((row) => ({
        domain: row.domain,
        count: Number(row.count || 0),
        pendingValidation: Number(row.pendingValidation || 0),
        validated: Number(row.validated || 0),
      })),
    };
  }

  private blocked(
    normalizedEmail: string,
    reasonCode: IntakeReasonCode,
    reason: string,
  ): IntakeDecision {
    return {
      accepted: false,
      decision: 'blocked',
      normalizedEmail,
      reasonCode,
      reason,
    };
  }

  private hasBasicShape(email: string): boolean {
    if (!email || !email.includes('@')) {
      return false;
    }

    const [localPart, domain] = email.split('@');
    return !!localPart && !!domain && domain.includes('.');
  }

  private normalizeEmail(email: string | null | undefined): string {
    return String(email || '')
      .trim()
      .toLowerCase()
      .replace(/[\u0000-\u001f\u007f\s]+/g, '');
  }
}
