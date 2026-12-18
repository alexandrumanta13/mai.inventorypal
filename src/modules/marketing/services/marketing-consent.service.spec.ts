import { BadRequestException } from '@nestjs/common';
import { SendEligibility } from '@shared/enums/email-validation.enum';
import { VerificationStatus } from '@shared/enums/verification-status.enum';
import {
  MarketingConsentAction,
  MarketingConsentLegalBasis,
  MarketingConsentSource,
  MarketingConsentState,
} from '../entities/marketing-consent-event.entity';
import { MarketingConsentService } from './marketing-consent.service';

describe('MarketingConsentService', () => {
  const eventRepository = {} as any;
  const stateRepository = {} as any;
  const emailRepository = {} as any;
  const dataSource = { transaction: jest.fn(), query: jest.fn() } as any;
  const service = new MarketingConsentService(
    eventRepository,
    stateRepository,
    emailRepository,
    dataSource,
  );

  const validDecision = (action = MarketingConsentAction.CONSENT_NOT_GRANTED) => ({
    email: 'Client@Example.com',
    action,
    source: MarketingConsentSource.CHECKOUT,
    sourceEventId: 'checkout-123',
    shopDomain: 'shop.example.com',
    policyVersion: 'privacy-2026-07-12',
    noticeText: 'Doresc sa primesc comunicari comerciale.',
  });

  beforeEach(() => jest.clearAllMocks());

  it('maps every action to an explicit permission marker', () => {
    const stateFor = (action: MarketingConsentAction) =>
      (service as any).stateForAction(action);

    expect(stateFor(MarketingConsentAction.MARK_UNKNOWN)).toBe(MarketingConsentState.UNKNOWN);
    expect(stateFor(MarketingConsentAction.CONSENT_NOT_GRANTED)).toBe(MarketingConsentState.NOT_CONSENTED);
    expect(stateFor(MarketingConsentAction.CONSENT_GRANTED)).toBe(MarketingConsentState.CONSENTED);
    expect(stateFor(MarketingConsentAction.EXISTING_CUSTOMER_BASIS_RECORDED))
      .toBe(MarketingConsentState.EXISTING_CUSTOMER_BASIS);
    expect(stateFor(MarketingConsentAction.OBJECTED)).toBe(MarketingConsentState.OBJECTED);
    expect(stateFor(MarketingConsentAction.UNSUBSCRIBED)).toBe(MarketingConsentState.UNSUBSCRIBED);
    expect(stateFor(MarketingConsentAction.LEGACY_MARKED)).toBe(MarketingConsentState.LEGACY_UNVERIFIED);
  });

  it('requires the exact collection evidence for checkout decisions', () => {
    expect(() => (service as any).validateEvidence(
      {
        ...validDecision(),
        noticeText: undefined,
      },
      MarketingConsentState.NOT_CONSENTED,
      MarketingConsentLegalBasis.NONE,
    )).toThrow(BadRequestException);
  });

  it('does not suppress unknown, not-consented or consented markers', () => {
    const email = {
      sendEligibility: SendEligibility.SAFE_TO_SEND,
      verificationStatus: VerificationStatus.VALID,
    };
    const transition = (action: MarketingConsentAction) =>
      (service as any).suppressionUpdate(action, email);

    expect(transition(MarketingConsentAction.MARK_UNKNOWN)).toBeNull();
    expect(transition(MarketingConsentAction.CONSENT_NOT_GRANTED)).toBeNull();
    expect(transition(MarketingConsentAction.CONSENT_GRANTED)).toBeNull();
    expect(transition(MarketingConsentAction.LEGACY_MARKED)).toBeNull();
  });

  it('suppresses global email eligibility only for global objection/unsubscribe, not per-store opt-out', () => {
    const email = {
      sendEligibility: SendEligibility.SAFE_TO_SEND,
      verificationStatus: VerificationStatus.VALID,
    };

    expect((service as any).suppressionUpdate(MarketingConsentAction.OBJECTED, email, 'global')).toEqual({
      sendEligibility: SendEligibility.DO_NOT_SEND,
      doNotSendReason: 'marketing_objected',
    });
    expect((service as any).suppressionUpdate(MarketingConsentAction.UNSUBSCRIBED, email, 'global')).toEqual({
      verificationStatus: VerificationStatus.UNSUBSCRIBED,
      sendEligibility: SendEligibility.DO_NOT_SEND,
      doNotSendReason: 'marketing_unsubscribed',
    });

    expect((service as any).suppressionUpdate(
      MarketingConsentAction.UNSUBSCRIBED,
      email,
      'asternuturi-pucioasa.ro',
    )).toBeNull();
    expect((service as any).suppressionUpdate(
      MarketingConsentAction.OBJECTED,
      email,
      'asternuturi-pucioasa.ro',
    )).toBeNull();
  });

  it('uses shop-scoped stable idempotency keys', () => {
    const key = (shop: string) =>
      (service as any).idempotencyKey(MarketingConsentSource.CHECKOUT, shop, 'event-1');
    expect(key('shop.example.com')).toBe(key('shop.example.com'));
    expect(key('shop.example.com')).not.toBe(key('other.example.com'));
  });

  it('records an unchecked checkout as a marker without touching delivery suppression', async () => {
    const events = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn((value) => Promise.resolve({ id: 10, ...value })),
    };
    const states = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn((value) => Promise.resolve(value)),
    };
    const emails = {
      findOne: jest.fn().mockResolvedValue({
        id: 5,
        email: 'client@example.com',
        customerId: 7,
        sendEligibility: SendEligibility.SAFE_TO_SEND,
        verificationStatus: VerificationStatus.VALID,
      }),
      update: jest.fn(),
    };
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity.name === 'MarketingConsentEvent') return events;
        if (entity.name === 'MarketingConsentCurrentState') return states;
        return emails;
      }),
    };
    dataSource.transaction.mockImplementation((callback) => callback(manager));

    const result = await service.record(validDecision(), 'admin@example.com');

    expect(result.duplicate).toBe(false);
    expect(result.state.state).toBe(MarketingConsentState.NOT_CONSENTED);
    expect(result.event.emailAddress).toBe('client@example.com');
    expect(emails.update).not.toHaveBeenCalled();
  });

  it('keeps delayed older evidence in history without replacing the current projection', async () => {
    const events = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn((value) => Promise.resolve({ id: 11, ...value })),
    };
    const current = {
      emailId: 5,
      state: MarketingConsentState.CONSENTED,
      evidenceAt: new Date('2026-07-12T12:00:00.000Z'),
    };
    const states = {
      findOne: jest.fn().mockResolvedValue(current),
      create: jest.fn((value) => value),
      save: jest.fn(),
    };
    const emails = {
      findOne: jest.fn().mockResolvedValue({
        id: 5,
        email: 'client@example.com',
        customerId: 7,
        sendEligibility: SendEligibility.SAFE_TO_SEND,
        verificationStatus: VerificationStatus.VALID,
      }),
      update: jest.fn(),
    };
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity.name === 'MarketingConsentEvent') return events;
        if (entity.name === 'MarketingConsentCurrentState') return states;
        return emails;
      }),
    };
    dataSource.transaction.mockImplementation((callback) => callback(manager));

    const result = await service.record({
      email: 'client@example.com',
      action: MarketingConsentAction.OBJECTED,
      source: MarketingConsentSource.API,
      sourceEventId: 'delayed-event',
      occurredAt: '2026-07-11T12:00:00.000Z',
    }, 'admin@example.com');

    expect(result.projectionUpdated).toBe(false);
    expect(result.state).toBe(current);
    expect(states.save).not.toHaveBeenCalled();
    expect(emails.update).not.toHaveBeenCalled();
  });

  it('does not revoke earlier consent when a later checkout checkbox is left unchecked', () => {
    const current = {
      state: MarketingConsentState.CONSENTED,
      evidenceAt: new Date('2026-07-11T12:00:00.000Z'),
    };

    expect((service as any).shouldUpdateProjection(
      current,
      MarketingConsentAction.CONSENT_NOT_GRANTED,
      new Date('2026-07-12T12:00:00.000Z'),
    )).toBe(false);
    expect((service as any).shouldUpdateProjection(
      current,
      MarketingConsentAction.CONSENT_GRANTED,
      new Date('2026-07-12T12:00:00.000Z'),
    )).toBe(true);
  });

  it('lists evidence-backed consent states with normalized filters', async () => {
    const query = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[{ emailId: 5 }], 1]),
    };
    stateRepository.createQueryBuilder = jest.fn().mockReturnValue(query);

    const result = await service.list({
      search: ' CLIENT@EXAMPLE.COM ',
      state: MarketingConsentState.CONSENTED,
      shopDomain: ' Shop.Example.com ',
      page: 2,
      limit: 25,
    });

    expect(query.andWhere).toHaveBeenCalledWith('state.emailAddress LIKE :search', {
      search: '%client@example.com%',
    });
    expect(query.andWhere).toHaveBeenCalledWith('state.shopDomain = :shopDomain', {
      shopDomain: 'shop.example.com',
    });
    expect(query.skip).toHaveBeenCalledWith(25);
    expect(result).toEqual({ rows: [{ emailId: 5 }], total: 1, page: 2, limit: 25 });
  });
});
