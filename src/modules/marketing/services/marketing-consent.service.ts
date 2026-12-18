import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { Email } from '@modules/emails/entities/email.entity';
import { SendEligibility } from '@shared/enums/email-validation.enum';
import { VerificationStatus } from '@shared/enums/verification-status.enum';
import { RecordMarketingConsentDto } from '../dto/record-marketing-consent.dto';
import {
  MarketingConsentAction,
  MarketingConsentEvent,
  MarketingConsentLegalBasis,
  MarketingConsentState,
} from '../entities/marketing-consent-event.entity';
import { MarketingConsentCurrentState } from '../entities/marketing-consent-state.entity';

@Injectable()
export class MarketingConsentService {
  constructor(
    @InjectRepository(MarketingConsentEvent)
    private readonly eventRepository: Repository<MarketingConsentEvent>,
    @InjectRepository(MarketingConsentCurrentState)
    private readonly stateRepository: Repository<MarketingConsentCurrentState>,
    @InjectRepository(Email)
    private readonly emailRepository: Repository<Email>,
    private readonly dataSource: DataSource,
  ) {}

  async record(dto: RecordMarketingConsentDto, createdBy: string) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const shopDomain = dto.shopDomain?.trim().toLowerCase() || null;
    const sourceEventId = dto.sourceEventId.trim();
    const idempotencyKey = this.idempotencyKey(dto.source, shopDomain, sourceEventId);
    const resultingState = this.stateForAction(dto.action);
    const legalBasis = dto.legalBasis || this.defaultLegalBasis(resultingState);
    this.validateEvidence(dto, resultingState, legalBasis);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const events = manager.getRepository(MarketingConsentEvent);
        const states = manager.getRepository(MarketingConsentCurrentState);
        const emails = manager.getRepository(Email);
        const existing = await events.findOne({ where: { idempotencyKey } });
        if (existing) {
          return {
            event: existing,
            state: await states.findOne({ where: { emailId: existing.emailId } }),
            duplicate: true,
          };
        }

        const email = await emails.findOne({ where: { email: normalizedEmail } });
        if (!email) {
          throw new NotFoundException(
            'Email must be ingested before its marketing permission can be recorded.',
          );
        }

        const occurredAt = new Date(dto.occurredAt || Date.now());
        const event = await events.save(events.create({
          emailId: email.id,
          emailAddress: normalizedEmail,
          customerId: email.customerId || null,
          action: dto.action,
          resultingState,
          legalBasis,
          source: dto.source,
          sourceEventId,
          idempotencyKey,
          shopDomain,
          orderReference: dto.orderReference?.trim() || null,
          policyVersion: dto.policyVersion?.trim() || null,
          noticeText: dto.noticeText?.trim() || null,
          ipAddress: dto.ipAddress?.trim() || null,
          userAgent: dto.userAgent?.trim() || null,
          occurredAt,
          metadata: dto.metadata || null,
          createdBy: createdBy?.trim().toLowerCase() || null,
        }));

        const current = await states.findOne({ where: { emailId: email.id } });
        const projectionShouldUpdate = this.shouldUpdateProjection(current, dto.action, occurredAt);
        const state = projectionShouldUpdate
          ? await states.save(states.create({
            ...(current || {}),
            emailId: email.id,
            emailAddress: normalizedEmail,
            state: resultingState,
            legalBasis,
            source: dto.source,
            lastEventId: event.id,
            shopDomain,
            policyVersion: dto.policyVersion?.trim() || null,
            evidenceAt: occurredAt,
          }))
          : current;

        const suppressionUpdate = projectionShouldUpdate
          ? this.suppressionUpdate(dto.action, email)
          : null;
        if (suppressionUpdate) await emails.update(email.id, suppressionUpdate);

        return { event, state, duplicate: false, projectionUpdated: projectionShouldUpdate };
      });
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const event = await this.eventRepository.findOne({ where: { idempotencyKey } });
        if (event) {
          return {
            event,
            state: await this.stateRepository.findOne({ where: { emailId: event.emailId } }),
            duplicate: true,
          };
        }
      }
      throw error;
    }
  }

  async current(emailId: number) {
    const email = await this.emailRepository.findOne({ where: { id: emailId } });
    if (!email) throw new NotFoundException('Email not found.');
    const state = await this.stateRepository.findOne({ where: { emailId } });
    return {
      emailId,
      email: email.email,
      state: state?.state || MarketingConsentState.UNKNOWN,
      legalBasis: state?.legalBasis || MarketingConsentLegalBasis.NONE,
      evidence: state || null,
      technicallySuppressed: email.sendEligibility === SendEligibility.DO_NOT_SEND,
      suppressionReason: email.doNotSendReason || null,
    };
  }

  async history(emailId: number) {
    await this.current(emailId);
    return this.eventRepository.find({
      where: { emailId },
      order: { occurredAt: 'DESC', id: 'DESC' },
    });
  }

  async list(options: {
    search?: string;
    state?: MarketingConsentState;
    shopDomain?: string;
    page?: number;
    limit?: number;
  } = {}) {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 50));
    const query = this.stateRepository.createQueryBuilder('state');
    const search = options.search?.trim().toLowerCase();
    if (search) {
      query.andWhere('state.emailAddress LIKE :search', { search: `%${search}%` });
    }
    if (options.state) {
      query.andWhere('state.state = :state', { state: options.state });
    }
    if (options.shopDomain?.trim()) {
      query.andWhere('state.shopDomain = :shopDomain', {
        shopDomain: options.shopDomain.trim().toLowerCase(),
      });
    }
    query.orderBy('state.evidenceAt', 'DESC').addOrderBy('state.emailId', 'DESC');
    query.skip((page - 1) * limit).take(limit);
    const [rows, total] = await query.getManyAndCount();
    return { rows, total, page, limit };
  }

  async summary() {
    const [stateRows, sourceRows, shopRows, policyRows, totalEmails] = await Promise.all([
      this.stateRepository.createQueryBuilder('state')
        .select('state.state', 'key')
        .addSelect('COUNT(*)', 'count')
        .groupBy('state.state')
        .getRawMany(),
      this.stateRepository.createQueryBuilder('state')
        .select('state.source', 'key')
        .addSelect('COUNT(*)', 'count')
        .groupBy('state.source')
        .getRawMany(),
      this.stateRepository.createQueryBuilder('state')
        .select("COALESCE(state.shopDomain, 'unknown')", 'key')
        .addSelect('COUNT(*)', 'count')
        .groupBy("COALESCE(state.shopDomain, 'unknown')")
        .getRawMany(),
      this.stateRepository.createQueryBuilder('state')
        .select("COALESCE(state.policyVersion, 'none')", 'key')
        .addSelect('COUNT(*)', 'count')
        .groupBy("COALESCE(state.policyVersion, 'none')")
        .getRawMany(),
      this.emailRepository.count(),
    ]);
    const byState = this.rowsToMap(stateRows);
    const marked = Object.values(byState).reduce((sum, count) => sum + count, 0);
    return {
      totalEmails,
      marked,
      unmarked: Math.max(0, totalEmails - marked),
      byState: {
        ...byState,
        [MarketingConsentState.UNKNOWN]: Math.max(0, totalEmails - marked)
          + Number(byState[MarketingConsentState.UNKNOWN] || 0),
      },
      bySource: this.rowsToMap(sourceRows),
      byShop: this.rowsToMap(shopRows),
      byPolicyVersion: this.rowsToMap(policyRows),
    };
  }

  private stateForAction(action: MarketingConsentAction): MarketingConsentState {
    const states: Record<MarketingConsentAction, MarketingConsentState> = {
      [MarketingConsentAction.MARK_UNKNOWN]: MarketingConsentState.UNKNOWN,
      [MarketingConsentAction.CONSENT_NOT_GRANTED]: MarketingConsentState.NOT_CONSENTED,
      [MarketingConsentAction.CONSENT_GRANTED]: MarketingConsentState.CONSENTED,
      [MarketingConsentAction.EXISTING_CUSTOMER_BASIS_RECORDED]: MarketingConsentState.EXISTING_CUSTOMER_BASIS,
      [MarketingConsentAction.OBJECTED]: MarketingConsentState.OBJECTED,
      [MarketingConsentAction.UNSUBSCRIBED]: MarketingConsentState.UNSUBSCRIBED,
      [MarketingConsentAction.LEGACY_MARKED]: MarketingConsentState.LEGACY_UNVERIFIED,
    };
    return states[action];
  }

  private defaultLegalBasis(state: MarketingConsentState): MarketingConsentLegalBasis {
    if (state === MarketingConsentState.CONSENTED) return MarketingConsentLegalBasis.CONSENT;
    if (state === MarketingConsentState.EXISTING_CUSTOMER_BASIS) {
      return MarketingConsentLegalBasis.EXISTING_CUSTOMER;
    }
    if (state === MarketingConsentState.LEGACY_UNVERIFIED) {
      return MarketingConsentLegalBasis.LEGACY_UNVERIFIED;
    }
    return MarketingConsentLegalBasis.NONE;
  }

  private validateEvidence(
    dto: RecordMarketingConsentDto,
    state: MarketingConsentState,
    legalBasis: MarketingConsentLegalBasis,
  ): void {
    if (
      [MarketingConsentState.CONSENTED, MarketingConsentState.NOT_CONSENTED].includes(state)
      && (!dto.shopDomain?.trim() || !dto.policyVersion?.trim() || !dto.noticeText?.trim())
    ) {
      throw new BadRequestException(
        'Checkout/form consent decisions require shopDomain, policyVersion and noticeText.',
      );
    }
    if (
      state === MarketingConsentState.CONSENTED
      && legalBasis !== MarketingConsentLegalBasis.CONSENT
    ) {
      throw new BadRequestException('Consented state requires consent legal basis.');
    }
    if (
      state === MarketingConsentState.EXISTING_CUSTOMER_BASIS
      && (legalBasis !== MarketingConsentLegalBasis.EXISTING_CUSTOMER || !dto.orderReference?.trim())
    ) {
      throw new BadRequestException(
        'Existing-customer basis requires existing_customer legal basis and orderReference.',
      );
    }
  }

  private suppressionUpdate(action: MarketingConsentAction, email: Email): Partial<Email> | null {
    if (action === MarketingConsentAction.OBJECTED) {
      if (email.sendEligibility === SendEligibility.DO_NOT_SEND) return null;
      return {
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: 'marketing_objected',
      };
    }
    if (action === MarketingConsentAction.UNSUBSCRIBED) {
      if (email.sendEligibility === SendEligibility.DO_NOT_SEND) return null;
      return {
        verificationStatus: VerificationStatus.UNSUBSCRIBED,
        sendEligibility: SendEligibility.DO_NOT_SEND,
        doNotSendReason: 'marketing_unsubscribed',
      };
    }
    return null;
  }

  private idempotencyKey(source: string, shopDomain: string | null, sourceEventId: string): string {
    return createHash('sha256')
      .update(`${source}:${shopDomain || 'global'}:${sourceEventId}`)
      .digest('hex');
  }

  private shouldUpdateProjection(
    current: MarketingConsentCurrentState | null,
    action: MarketingConsentAction,
    occurredAt: Date,
  ): boolean {
    if (!current) return true;
    if (occurredAt < new Date(current.evidenceAt)) return false;

    const explicitStates = [
      MarketingConsentState.CONSENTED,
      MarketingConsentState.EXISTING_CUSTOMER_BASIS,
      MarketingConsentState.OBJECTED,
      MarketingConsentState.UNSUBSCRIBED,
    ];
    if (
      [MarketingConsentAction.MARK_UNKNOWN, MarketingConsentAction.LEGACY_MARKED]
        .includes(action)
      && explicitStates.includes(current.state)
    ) {
      return false;
    }
    if (
      action === MarketingConsentAction.CONSENT_NOT_GRANTED
      && explicitStates.includes(current.state)
    ) {
      return false;
    }
    return true;
  }

  private isDuplicateKey(error: unknown): boolean {
    return error instanceof QueryFailedError
      && (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code === 'ER_DUP_ENTRY';
  }

  private rowsToMap(rows: Array<{ key: string; count: string | number }>): Record<string, number> {
    return rows.reduce((result, row) => {
      result[row.key] = Number(row.count || 0);
      return result;
    }, {} as Record<string, number>);
  }
}
