import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { QueryFailedError } from 'typeorm';
import {
  MarketingConsentAction,
  MarketingConsentLegalBasis,
  MarketingConsentSource,
  MarketingConsentState,
} from '../entities/marketing-consent-event.entity';
import { MarketingConsentWebhookStatus } from '../entities/marketing-consent-webhook-receipt.entity';
import { MarketingShopConsentService, SignedShopConsentRequest } from './marketing-shop-consent.service';

describe('MarketingShopConsentService', () => {
  const secret = 'a-secure-shop-secret-with-more-than-32-characters';
  const receiptRepository = {
    create: jest.fn((value) => value),
    save: jest.fn(),
    update: jest.fn(),
  } as any;
  const consentService = { record: jest.fn() } as any;
  const configService = {
    get: jest.fn((key: string, fallback?: unknown) => {
      if (key === 'MARKETING_CONSENT_SHOP_SECRETS') {
        return JSON.stringify({ 'shop.example.com': secret });
      }
      if (key === 'MARKETING_CONSENT_WEBHOOK_MAX_SKEW_SECONDS') return 300;
      return fallback;
    }),
  } as any;
  const service = new MarketingShopConsentService(
    receiptRepository,
    consentService,
    configService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    receiptRepository.save.mockImplementation((value) => Promise.resolve({ id: 90, ...value }));
    receiptRepository.update.mockResolvedValue(undefined);
    consentService.record.mockResolvedValue({
      event: { id: 44, resultingState: MarketingConsentState.CONSENTED },
      state: { state: MarketingConsentState.CONSENTED },
      duplicate: false,
    });
  });

  it('accepts a signed checkout event and persists its technical receipt', async () => {
    const request = signedRequest();
    const result = await service.receive(request);

    expect(consentService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'client@example.com',
        shopDomain: 'shop.example.com',
      }),
      'shop:shop.example.com',
    );
    expect(receiptRepository.update).toHaveBeenCalledWith(90, expect.objectContaining({
      consentEventId: 44,
      processingStatus: MarketingConsentWebhookStatus.ACCEPTED,
    }));
    expect(result).toEqual(expect.objectContaining({
      accepted: true,
      duplicate: false,
      eventId: 44,
      receiptId: 90,
    }));
  });

  it('rejects a body changed after signing', async () => {
    const request = signedRequest();
    request.rawBody = Buffer.from(request.rawBody.toString().replace('client@example.com', 'other@example.com'));

    await expect(service.receive(request)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(receiptRepository.save).not.toHaveBeenCalled();
  });

  it('rejects signed events outside the timestamp window', async () => {
    const request = signedRequest(Math.floor(Date.now() / 1000) - 301);

    await expect(service.receive(request)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(receiptRepository.save).not.toHaveBeenCalled();
  });

  it('rejects administrative consent actions from checkout', async () => {
    const request = signedRequest();
    request.dto.action = MarketingConsentAction.LEGACY_MARKED;
    request.rawBody = Buffer.from(JSON.stringify(request.dto));
    request.signature = `sha256=${createHmac('sha256', secret)
      .update(`${request.timestamp}.${request.nonce}.`)
      .update(request.rawBody)
      .digest('hex')}`;

    await expect(service.receive(request)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(receiptRepository.save).not.toHaveBeenCalled();
  });

  it('rejects replayed nonces before consent processing', async () => {
    receiptRepository.save.mockRejectedValue(new QueryFailedError(
      'INSERT',
      [],
      { code: 'ER_DUP_ENTRY' } as any,
    ));

    await expect(service.receive(signedRequest())).rejects.toBeInstanceOf(ConflictException);
    expect(consentService.record).not.toHaveBeenCalled();
  });

  function signedRequest(timestamp = Math.floor(Date.now() / 1000)): SignedShopConsentRequest {
    const dto = {
      email: 'client@example.com',
      action: MarketingConsentAction.CONSENT_GRANTED,
      source: MarketingConsentSource.CHECKOUT,
      sourceEventId: 'shop-order-123-consent',
      legalBasis: MarketingConsentLegalBasis.CONSENT,
      shopDomain: 'shop.example.com',
      orderReference: '123',
      policyVersion: 'privacy-2026-07-12',
      noticeText: 'I agree to receive marketing messages.',
      occurredAt: new Date().toISOString(),
    };
    const rawBody = Buffer.from(JSON.stringify(dto));
    const nonce = 'nonce-1234567890abcdef';
    const signature = createHmac('sha256', secret)
      .update(`${timestamp}.${nonce}.`)
      .update(rawBody)
      .digest('hex');
    return {
      shopDomain: 'shop.example.com',
      timestamp: String(timestamp),
      nonce,
      signature: `sha256=${signature}`,
      rawBody,
      dto,
    };
  }
});
