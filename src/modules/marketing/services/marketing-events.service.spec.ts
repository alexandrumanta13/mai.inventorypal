import { UnauthorizedException } from '@nestjs/common';
import { SendEligibility } from '@shared/enums/email-validation.enum';
import { VerificationStatus } from '@shared/enums/verification-status.enum';
import { IngestMarketingEventDto } from '../dto/ingest-marketing-event.dto';
import {
  MarketingBounceType,
  MarketingEventProvider,
  MarketingEventType,
} from '../entities/marketing-event.entity';
import { MarketingEventsService } from './marketing-events.service';

describe('MarketingEventsService', () => {
  const config = { get: jest.fn() };
  const service = new MarketingEventsService(
    {} as any,
    {} as any,
    config as any,
  );

  const dto = (overrides: Partial<IngestMarketingEventDto>): IngestMarketingEventDto => ({
    provider: MarketingEventProvider.SES,
    providerEventId: 'event-1',
    eventType: MarketingEventType.DELIVERY,
    recipientEmail: 'client@example.com',
    ...overrides,
  });

  const transition = (email: any, input: IngestMarketingEventDto, shopDomain: string | null = null) =>
    (service as any).buildEmailTransition(email, input, shopDomain);

  beforeEach(() => config.get.mockReset());

  it('does not promote email state from a delivery event', () => {
    expect(transition({
      verificationStatus: VerificationStatus.RISKY,
      sendEligibility: SendEligibility.REVIEW,
      doNotSendReason: 'unknown',
    }, dto({ eventType: MarketingEventType.DELIVERY }))).toEqual({
      update: null,
      suppressionReason: null,
    });
  });

  it('moves a safe email to review after a soft bounce and escalates to do_not_send on 3rd soft bounce', () => {
    const first = transition({
      verificationStatus: VerificationStatus.VALID,
      qualityScore: 90,
      sendEligibility: SendEligibility.SAFE_TO_SEND,
      doNotSendReason: null,
    }, dto({ eventType: MarketingEventType.BOUNCE, bounceType: MarketingBounceType.SOFT }));
    expect(first.update.sendEligibility).toBe(SendEligibility.REVIEW);
    expect(first.update.doNotSendReason).toBe('marketing_soft_bounce');

    const third = (service as any).buildEmailTransition({
      verificationStatus: VerificationStatus.RISKY,
      qualityScore: 45,
      sendEligibility: SendEligibility.REVIEW,
      doNotSendReason: 'marketing_soft_bounce',
    }, dto({ eventType: MarketingEventType.BOUNCE, bounceType: MarketingBounceType.SOFT }), null, 2);
    expect(third.update.sendEligibility).toBe(SendEligibility.DO_NOT_SEND);
    expect(third.update.verificationStatus).toBe(VerificationStatus.INVALID);
    expect(third.update.doNotSendReason).toBe('marketing_repeated_soft_bounce');
  });

  it('does not weaken an existing do-not-send state after a soft bounce', () => {
    const result = transition({
      verificationStatus: VerificationStatus.UNSUBSCRIBED,
      sendEligibility: SendEligibility.DO_NOT_SEND,
      doNotSendReason: 'marketing_unsubscribed',
    }, dto({ eventType: MarketingEventType.BOUNCE, bounceType: MarketingBounceType.SOFT }));
    expect(result.update).toBeNull();
    expect(result.suppressionReason).toBe('marketing_unsubscribed');
  });

  it('preserves an existing hard-bounce state when unsubscribe arrives later', () => {
    const result = transition({
      verificationStatus: VerificationStatus.INVALID,
      sendEligibility: SendEligibility.DO_NOT_SEND,
      doNotSendReason: 'marketing_hard_bounce',
    }, dto({ eventType: MarketingEventType.UNSUBSCRIBE }));
    expect(result.update).toBeNull();
    expect(result.suppressionReason).toBe('marketing_hard_bounce');
  });

  it('records hard bounce after unsubscribe with explicit history reason', () => {
    const result = transition({
      verificationStatus: VerificationStatus.UNSUBSCRIBED,
      sendEligibility: SendEligibility.DO_NOT_SEND,
      doNotSendReason: 'marketing_unsubscribed',
    }, dto({ eventType: MarketingEventType.BOUNCE, bounceType: MarketingBounceType.HARD }));
    expect(result.update.verificationStatus).toBe(VerificationStatus.INVALID);
    expect(result.update.doNotSendReason).toBe('bounce_after_unsubscribe');
  });

  it('makes complaints terminal do-not-send events', () => {
    const result = transition({
      verificationStatus: VerificationStatus.VALID,
      sendEligibility: SendEligibility.SAFE_TO_SEND,
    }, dto({ eventType: MarketingEventType.COMPLAINT }));
    expect(result.update.sendEligibility).toBe(SendEligibility.DO_NOT_SEND);
    expect(result.update.doNotSendReason).toBe('marketing_complaint');
  });

  it('keeps global email safe_to_send on store-scoped unsubscribe while globally blocking unscoped unsubscribe', () => {
    const email = {
      verificationStatus: VerificationStatus.VALID,
      sendEligibility: SendEligibility.SAFE_TO_SEND,
      doNotSendReason: null,
    };
    const perStore = transition(email, dto({ eventType: MarketingEventType.UNSUBSCRIBE }), 'asternuturi-pucioasa.ro');
    expect(perStore.update).toBeNull();
    expect(perStore.suppressionReason).toBe('marketing_unsubscribed:asternuturi-pucioasa.ro');

    const globalUnsub = transition(email, dto({ eventType: MarketingEventType.UNSUBSCRIBE }), null);
    expect(globalUnsub.update.sendEligibility).toBe(SendEligibility.DO_NOT_SEND);
    expect(globalUnsub.suppressionReason).toBe('marketing_unsubscribed');
  });

  it('uses a configured webhook secret and rejects missing or incorrect values', () => {
    config.get.mockReturnValue(undefined);
    expect(() => service.verifyWebhookSecret('secret')).toThrow(UnauthorizedException);
    config.get.mockReturnValue('expected-secret');
    expect(() => service.verifyWebhookSecret('wrong-secret')).toThrow(UnauthorizedException);
    expect(() => service.verifyWebhookSecret('expected-secret')).not.toThrow();
  });
});
