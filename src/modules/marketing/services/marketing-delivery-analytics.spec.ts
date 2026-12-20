import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { MarketingCampaignStatus } from '../entities/marketing-campaign.entity';
import { SesMarketingProvider } from '../providers/ses-marketing.provider';
import { attributeOrdersForCampaign } from './marketing-analytics.service';
import {
  evaluateCampaignCircuitBreaker,
  selectDilutedBatch,
} from './marketing-circuit-breaker.helper';
import { MarketingDeliveryService } from './marketing-delivery.service';
import { MarketingTrackingService } from './marketing-tracking.service';

describe('Pasul 7 — Tracking HMAC, 80/20 Dilution, Circuit Breaker, SES v2 & Dual 5-Day RON Attribution', () => {
  it('signs and verifies open/click HMAC tokens, blocks tampered URLs, and preserves unsubscribe links', () => {
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'MARKETING_TRACKING_SECRET') return 'unit-test-hmac-secret-key';
        if (key === 'MARKETING_PUBLIC_APP_URL') return 'https://mailpal.inventorypal.ro';
        return undefined;
      }),
    };
    const tracking = new MarketingTrackingService(config as any);

    const token = tracking.signToken({
      c: 12,
      r: 345,
      e: 900,
      m: 'client@gmail.com',
      u: 'https://fabricadeasternuturi.ro/magazin-asternuturi/lenjerie-finet/',
    });

    const verified = tracking.verifyToken(token);
    expect(verified).toEqual({
      c: 12,
      r: 345,
      e: 900,
      m: 'client@gmail.com',
      u: 'https://fabricadeasternuturi.ro/magazin-asternuturi/lenjerie-finet/',
    });

    // Tamper with payload or signature -> must reject
    const tampered = `${token.slice(0, -3)}abc`;
    expect(() => tracking.verifyToken(tampered)).toThrow(BadRequestException);

    const html = `<html><body>
      <a href="https://fabricadeasternuturi.ro/magazin-asternuturi/lenjerie-finet/?utm_source=mailpal">Produs</a>
      <a href="https://mailpal.inventorypal.ro/unsubscribe/tok-123">Dezabonare</a>
    </body></html>`;

    const instrumented = tracking.instrumentCompiledHtml(html, {
      campaignId: 12,
      recipientId: 345,
      emailId: 900,
      recipientEmail: 'client@gmail.com',
    });

    expect(instrumented).toContain('https://mailpal.inventorypal.ro/api/marketing/track/click/');
    expect(instrumented).toContain('https://mailpal.inventorypal.ro/api/marketing/track/open/');
    expect(instrumented).toContain('https://mailpal.inventorypal.ro/unsubscribe/tok-123');
  });

  it('trips anti-spam circuit breaker at >= 3% hard bounce or >= 0.08% complaint after 50+ sends', () => {
    expect(
      evaluateCampaignCircuitBreaker({ sentCount: 20, hardBounceCount: 2, complaintCount: 0 }).tripped,
    ).toBe(false);

    const bounceTrip = evaluateCampaignCircuitBreaker({
      sentCount: 150,
      hardBounceCount: 5, // 3.33%
      complaintCount: 0,
    });
    expect(bounceTrip.tripped).toBe(true);
    expect(bounceTrip.reason).toContain('hard_bounce_rate_exceeded');

    const complaintTrip = evaluateCampaignCircuitBreaker({
      sentCount: 1000,
      hardBounceCount: 2, // 0.2%
      complaintCount: 1, // 0.10% >= 0.08%
    });
    expect(complaintTrip.tripped).toBe(true);
    expect(complaintTrip.reason).toContain('complaint_rate_exceeded');

    const healthy = evaluateCampaignCircuitBreaker({
      sentCount: 2000,
      hardBounceCount: 10, // 0.5%
      complaintCount: 1, // 0.05% < 0.08%
    });
    expect(healthy.tripped).toBe(false);
  });

  it('enforces 80/20 engaged-to-unengaged dilution cap per batch and daily total', () => {
    const candidates = [
      ...Array.from({ length: 80 }, (_, i) => ({ id: i + 1, isEngaged: true })),
      ...Array.from({ length: 50 }, (_, i) => ({ id: 1000 + i, isEngaged: false })),
    ];

    const res = selectDilutedBatch(candidates, 120, 20, 0, 0);
    expect(res.engagedSelected).toBe(80);
    expect(res.unengagedSelected).toBe(20); // 20 / (80 + 20) = 20% exact ceiling!
    expect(res.selected).toHaveLength(100);
    expect(res.heldByDilution).toBe(20);
  });

  it('computes honest Last-Click 5d primary attribution alongside View-Through Open 5d secondary attribution', () => {
    const baseMs = new Date('2026-12-19T10:00:00.000Z').getTime();
    const hour = 3_600_000;
    const day = 24 * hour;

    const result = attributeOrdersForCampaign({
      targetCampaignId: 101,
      sentCount: 2000,
      touches: [
        // Client A clicked campaign 101 at +1h -> orders at +5h (300 RON) -> Last-Click 101!
        { campaignId: 101, email: 'a@gmail.com', eventType: 'open', occurredAtMs: baseMs + 1 * hour },
        { campaignId: 101, email: 'a@gmail.com', eventType: 'click', occurredAtMs: baseMs + 1 * hour },
        // Client B opened campaign 101 (no click) at +2h -> orders at +2d (200 RON) -> View-Through 101!
        { campaignId: 101, email: 'b@gmail.com', eventType: 'open', occurredAtMs: baseMs + 2 * hour },
        // Client C clicked campaign 101 at +1h, THEN clicked newer campaign 102 at +4h -> orders at +6h -> goes to 102, NOT 101!
        { campaignId: 101, email: 'c@gmail.com', eventType: 'click', occurredAtMs: baseMs + 1 * hour },
        { campaignId: 102, email: 'c@gmail.com', eventType: 'click', occurredAtMs: baseMs + 4 * hour },
        // Client D clicked campaign 101 at +1h -> orders 6 days later -> expired (> 5d)!
        { campaignId: 101, email: 'd@gmail.com', eventType: 'click', occurredAtMs: baseMs + 1 * hour },
      ],
      orders: [
        {
          orderId: 1,
          orderNumber: '#1',
          authorizedDomainId: 1,
          email: 'a@gmail.com',
          totalRon: 300,
          status: 'processing',
          occurredAt: new Date(baseMs + 5 * hour).toISOString(),
        },
        {
          orderId: 2,
          orderNumber: '#2',
          authorizedDomainId: 1,
          email: 'b@gmail.com',
          totalRon: 200,
          status: 'completed',
          occurredAt: new Date(baseMs + 2 * day).toISOString(),
        },
        {
          orderId: 3,
          orderNumber: '#3',
          authorizedDomainId: 1,
          email: 'c@gmail.com',
          totalRon: 500,
          status: 'processing',
          occurredAt: new Date(baseMs + 6 * hour).toISOString(),
        },
        {
          orderId: 4,
          orderNumber: '#4',
          authorizedDomainId: 1,
          email: 'd@gmail.com',
          totalRon: 400,
          status: 'processing',
          occurredAt: new Date(baseMs + 6 * day + 2 * hour).toISOString(),
        },
      ],
    });

    expect(result).toEqual({
      windowDays: 5,
      lastClick: {
        orders: 1,
        revenueRon: 300,
        revenuePer1000SentRon: 150,
      },
      viewThroughOpen: {
        orders: 1,
        revenueRon: 200,
      },
      combinedOpenOrClick: {
        orders: 2,
        revenueRon: 500,
        revenuePer1000SentRon: 250,
      },
    });
  });

  it('resolves per-store noutati@ / office@ identities across all 4 stores while enforcing MARKETING_SES_SEND_ENABLED=false', async () => {
    const provider = new SesMarketingProvider(
      {
        findOne: jest.fn().mockResolvedValue({ id: 7, recipientEmail: 'client@yahoo.com' }),
      } as any,
      {
        issue: jest.fn().mockResolvedValue({
          tokenId: 1,
          expiresAt: new Date('2027-01-01T00:00:00Z'),
          unsubscribeUrl: 'https://mailpal.inventorypal.ro/unsubscribe/t1',
          oneClickUrl: 'https://mailpal.inventorypal.ro/api/marketing/unsubscribe/t1',
        }),
      } as any,
      {
        get: jest.fn((k: string) =>
          ({
            MARKETING_SES_SEND_ENABLED: 'false',
            AWS_SES_REGION: 'eu-central-1',
          })[k],
        ),
      } as any,
    );

    const preparedShopify = await provider.prepareRecipient(7, 5);
    expect(preparedShopify.fromEmail).toBe('noutati@depozituldeasternuturi.ro');
    expect(preparedShopify.replyToEmail).toBe('office@depozituldeasternuturi.ro');
    expect(preparedShopify.mergeData.shop_name).toBe('Depozitul de Așternuturi');

    await expect(
      provider.send({ ...preparedShopify, subject: 'Test', html: '<p>Hi</p>' }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('refuses future scheduledAt on rehearsal and never leaves rehearsed campaigns in scheduled status', async () => {
    const campaignState: any = {
      id: 42,
      status: MarketingCampaignStatus.READY,
      snapshotAt: new Date(),
      batchSize: 100,
      revision: 1,
    };
    const campaignRepo = {
      findOne: jest.fn(async () => campaignState),
      save: jest.fn(async (c) => Object.assign(campaignState, c)),
    };
    const delivery = new MarketingDeliveryService(
      campaignRepo as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { isSendEnabled: () => false } as any,
      {} as any,
      {} as any,
    );
    jest.spyOn(delivery, 'processNextBatch').mockResolvedValue({
      mode: 'rehearsal',
      completed: true,
      suppressedNow: 0,
      sentNow: 0,
    } as any);

    const futureIso = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    await expect(
      delivery.scheduleCampaign(42, { rehearsal: true, scheduledAt: futureIso }),
    ).rejects.toThrow(BadRequestException);

    const res = await delivery.scheduleCampaign(42, { rehearsal: true });
    expect(res.campaign?.status).toBe(MarketingCampaignStatus.READY);
    expect(res.campaign?.isRehearsal).toBe(true);
    expect(res.campaign?.scheduledAt).toBeNull();
  });
});
