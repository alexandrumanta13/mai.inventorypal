import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource, EntityManager, QueryFailedError, Repository } from 'typeorm';
import { Domain } from '@modules/domains/entities/domain.entity';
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

export const GLOBAL_CONSENT_SHOP_DOMAIN = 'global';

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
    @Optional()
    @InjectRepository(Domain)
    private readonly domainRepository?: Repository<Domain>,
  ) {}

  normalizeShopDomain(value?: string | null): string | null {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw || raw === GLOBAL_CONSENT_SHOP_DOMAIN) return null;
    try {
      const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.replace(/^www\./, '');
      return host || null;
    } catch {
      return raw.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0] || null;
    }
  }

  private async resolveShopIdentity(dto: { shopDomain?: string | null; domainId?: number | null }): Promise<{
    shopDomain: string | null;
    stateShopKey: string;
    domainId: number | null;
  }> {
    let normalizedShop = this.normalizeShopDomain(dto.shopDomain);
    let resolvedDomainId = dto.domainId ? Number(dto.domainId) : null;

    if (this.domainRepository) {
      if (resolvedDomainId) {
        const byId = await this.domainRepository.findOne({ where: { id: resolvedDomainId } });
        if (byId?.domain_name) {
          normalizedShop = normalizedShop || this.normalizeShopDomain(byId.domain_name);
          resolvedDomainId = Number(byId.id);
        }
      } else if (normalizedShop) {
        const byName = await this.domainRepository.findOne({ where: { domain_name: normalizedShop } });
        if (byName?.id) {
          resolvedDomainId = Number(byName.id);
          normalizedShop = this.normalizeShopDomain(byName.domain_name) || normalizedShop;
        }
      }
    }

    return {
      shopDomain: normalizedShop,
      stateShopKey: normalizedShop || GLOBAL_CONSENT_SHOP_DOMAIN,
      domainId: resolvedDomainId,
    };
  }

  async record(
    dto: RecordMarketingConsentDto,
    createdBy: string,
    existingManager?: EntityManager,
  ) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const { shopDomain, stateShopKey, domainId } = await this.resolveShopIdentity(dto);
    const sourceEventId = dto.sourceEventId.trim();
    const idempotencyKey = this.idempotencyKey(dto.source, shopDomain, sourceEventId);
    const resultingState = this.stateForAction(dto.action);
    const legalBasis = dto.legalBasis || this.defaultLegalBasis(resultingState);
    this.validateEvidence({ ...dto, shopDomain: shopDomain || undefined }, resultingState, legalBasis);

    const runInTx = async (manager: EntityManager) => {
      const events = manager.getRepository(MarketingConsentEvent);
      const states = manager.getRepository(MarketingConsentCurrentState);
      const emails = manager.getRepository(Email);
      const existing = await events.findOne({ where: { idempotencyKey } });
      if (existing) {
        const existingShopKey = existing.shopDomain || GLOBAL_CONSENT_SHOP_DOMAIN;
        return {
          event: existing,
          state: await states.findOne({
            where: { emailId: existing.emailId, shopDomain: existingShopKey },
          }),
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
        domainId,
        orderReference: dto.orderReference?.trim() || null,
        policyVersion: dto.policyVersion?.trim() || null,
        noticeText: dto.noticeText?.trim() || null,
        ipAddress: dto.ipAddress?.trim() || null,
        userAgent: dto.userAgent?.trim() || null,
        occurredAt,
        metadata: dto.metadata || null,
        createdBy: createdBy?.trim().toLowerCase() || null,
      }));

      const current = await states.findOne({
        where: { emailId: email.id, shopDomain: stateShopKey },
      });
      const projectionShouldUpdate = this.shouldUpdateProjection(current, dto.action, occurredAt);
      const state = projectionShouldUpdate
        ? await states.save(states.create({
          ...(current || {}),
          emailId: email.id,
          shopDomain: stateShopKey,
          domainId: domainId ?? current?.domainId ?? null,
          emailAddress: normalizedEmail,
          state: resultingState,
          legalBasis,
          source: dto.source,
          lastEventId: event.id,
          policyVersion: dto.policyVersion?.trim() || null,
          evidenceAt: occurredAt,
        }))
        : current;

      const suppressionUpdate = projectionShouldUpdate
        ? this.suppressionUpdate(dto.action, email, stateShopKey)
        : null;
      if (suppressionUpdate) await emails.update(email.id, suppressionUpdate);

      return { event, state, duplicate: false, projectionUpdated: projectionShouldUpdate };
    };

    try {
      return existingManager
        ? await runInTx(existingManager)
        : await this.dataSource.transaction(runInTx);
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const event = await this.eventRepository.findOne({ where: { idempotencyKey } });
        if (event) {
          const existingShopKey = event.shopDomain || GLOBAL_CONSENT_SHOP_DOMAIN;
          return {
            event,
            state: await this.stateRepository.findOne({
              where: { emailId: event.emailId, shopDomain: existingShopKey },
            }),
            duplicate: true,
          };
        }
      }
      throw error;
    }
  }

  async current(emailId: number, shopDomain?: string) {
    const email = await this.emailRepository.findOne({ where: { id: emailId } });
    if (!email) throw new NotFoundException('Email not found.');
    const normalizedShop = this.normalizeShopDomain(shopDomain);
    const states = this.stateRepository.find
      ? await this.stateRepository.find({
        where: { emailId },
        order: { evidenceAt: 'DESC' },
      })
      : [await this.stateRepository.findOne({ where: { emailId } })].filter(Boolean);
    const state = normalizedShop
      ? states.find((row) => row.shopDomain === normalizedShop) || null
      : (shopDomain?.trim().toLowerCase() === GLOBAL_CONSENT_SHOP_DOMAIN
        ? states.find((row) => row.shopDomain === GLOBAL_CONSENT_SHOP_DOMAIN) || null
        : states[0] || null);
    return {
      emailId,
      email: email.email,
      shopDomain: state?.shopDomain || normalizedShop || null,
      state: state?.state || MarketingConsentState.UNKNOWN,
      legalBasis: state?.legalBasis || MarketingConsentLegalBasis.NONE,
      evidence: state || null,
      states,
      technicallySuppressed: email.sendEligibility === SendEligibility.DO_NOT_SEND,
      suppressionReason: email.doNotSendReason || null,
    };
  }

  async history(emailId: number, shopDomain?: string) {
    await this.current(emailId, shopDomain);
    const normalizedShop = this.normalizeShopDomain(shopDomain);
    const where = normalizedShop
      ? { emailId, shopDomain: normalizedShop }
      : { emailId };
    return this.eventRepository.find({
      where,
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
    const [stateRows, sourceRows, shopRows, policyRows, distinctEmailsRow, totalEmails] = await Promise.all([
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
      this.stateRepository.createQueryBuilder('state')
        .select('COUNT(DISTINCT state.emailId)', 'count')
        .getRawOne(),
      this.emailRepository.count(),
    ]);
    const byState = this.rowsToMap(stateRows);
    const totalProjections = Object.values(byState).reduce((sum, count) => sum + count, 0);
    const marked = Number(distinctEmailsRow?.count ?? totalProjections);
    return {
      totalEmails,
      marked,
      totalProjections,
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

  private suppressionUpdate(
    action: MarketingConsentAction,
    email: Email,
    stateShopKey: string = GLOBAL_CONSENT_SHOP_DOMAIN,
  ): Partial<Email> | null {
    // Store-scoped commercial opt-out applies only to that store's consent row, never blocking other stores.
    if (stateShopKey !== GLOBAL_CONSENT_SHOP_DOMAIN) {
      return null;
    }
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
