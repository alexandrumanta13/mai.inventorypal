import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { MarketingCampaign } from '../entities/marketing-campaign.entity';
import { getBrandKitByDomainId } from './marketing-brand-kits';

export interface SuppliKitAttributedOrder {
  orderId: number;
  orderNumber: string;
  authorizedDomainId: number;
  email: string;
  totalRon: number;
  status: string;
  occurredAt: string | null;
}

export interface AttributionEngagementTouch {
  campaignId: number;
  email: string;
  eventType: 'open' | 'click';
  occurredAtMs: number;
}

export const ATTRIBUTION_WINDOW_DAYS = 5;
const ATTRIBUTION_WINDOW_MS = ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export function attributeOrdersForCampaign(params: {
  targetCampaignId: number;
  orders: SuppliKitAttributedOrder[];
  touches: AttributionEngagementTouch[];
  sentCount: number;
}) {
  const clicksByEmail = new Map<string, AttributionEngagementTouch[]>();
  const opensByEmail = new Map<string, AttributionEngagementTouch[]>();

  for (const touch of params.touches) {
    const email = touch.email.trim().toLowerCase();
    if (touch.eventType === 'click') {
      const arr = clicksByEmail.get(email) || [];
      arr.push(touch);
      clicksByEmail.set(email, arr);
    } else if (touch.eventType === 'open') {
      const arr = opensByEmail.get(email) || [];
      arr.push(touch);
      opensByEmail.set(email, arr);
    }
  }

  for (const arr of clicksByEmail.values()) arr.sort((a, b) => a.occurredAtMs - b.occurredAtMs);
  for (const arr of opensByEmail.values()) arr.sort((a, b) => a.occurredAtMs - b.occurredAtMs);

  let lastClickOrders = 0;
  let lastClickRevenueRon = 0;
  let viewThroughOrders = 0;
  let viewThroughRevenueRon = 0;

  for (const order of params.orders) {
    if (!order.occurredAt) continue;
    const orderMs = new Date(order.occurredAt).getTime();
    if (Number.isNaN(orderMs)) continue;
    const email = order.email.trim().toLowerCase();
    const minTouchMs = orderMs - ATTRIBUTION_WINDOW_MS;

    // 1. Check Last-Click within 5 days across all store campaigns
    const clicks = (clicksByEmail.get(email) || []).filter(
      (t) => t.occurredAtMs <= orderMs && t.occurredAtMs >= minTouchMs,
    );
    if (clicks.length > 0) {
      const winningClick = clicks[clicks.length - 1];
      if (Number(winningClick.campaignId) === Number(params.targetCampaignId)) {
        lastClickOrders++;
        lastClickRevenueRon += Number(order.totalRon || 0);
      }
      continue;
    }

    // 2. Otherwise check View-Through Open within 5 days
    const opens = (opensByEmail.get(email) || []).filter(
      (t) => t.occurredAtMs <= orderMs && t.occurredAtMs >= minTouchMs,
    );
    if (opens.length > 0) {
      const winningOpen = opens[opens.length - 1];
      if (Number(winningOpen.campaignId) === Number(params.targetCampaignId)) {
        viewThroughOrders++;
        viewThroughRevenueRon += Number(order.totalRon || 0);
      }
    }
  }

  const round2 = (n: number) => Number(n.toFixed(2));
  const rpe = (rev: number) =>
    params.sentCount > 0 ? round2((rev / params.sentCount) * 1000) : 0;

  const combinedOrders = lastClickOrders + viewThroughOrders;
  const combinedRevenue = round2(lastClickRevenueRon + viewThroughRevenueRon);

  return {
    windowDays: ATTRIBUTION_WINDOW_DAYS,
    lastClick: {
      orders: lastClickOrders,
      revenueRon: round2(lastClickRevenueRon),
      revenuePer1000SentRon: rpe(lastClickRevenueRon),
    },
    viewThroughOpen: {
      orders: viewThroughOrders,
      revenueRon: round2(viewThroughRevenueRon),
    },
    combinedOpenOrClick: {
      orders: combinedOrders,
      revenueRon: combinedRevenue,
      revenuePer1000SentRon: rpe(combinedRevenue),
    },
  };
}

@Injectable()
export class MarketingAnalyticsService {
  private readonly logger = new Logger(MarketingAnalyticsService.name);

  constructor(
    @InjectRepository(MarketingCampaign)
    private readonly campaignRepository: Repository<MarketingCampaign>,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly configService?: ConfigService,
  ) {}

  async getCampaignResults(campaignId: number) {
    const campaign = await this.campaignRepository.findOne({ where: { id: campaignId } });
    if (!campaign) {
      throw new NotFoundException(`Marketing campaign ${campaignId} not found.`);
    }

    const kit = getBrandKitByDomainId(campaign.domainId || 1);
    const shopDomain = campaign.shopDomain?.trim().toLowerCase() || kit.shopDomain;

    const [recipientStatusRows, eventAggRows] = await Promise.all([
      this.dataSource.query(
        `
          SELECT status, COUNT(*) AS cnt
          FROM marketing_campaign_recipients
          WHERE campaignId = ?
          GROUP BY status
        `,
        [campaign.id],
      ),
      this.dataSource.query(
        `
          SELECT
            eventType,
            COALESCE(eventSubtype, '') AS subtype,
            COUNT(*) AS totalEvents,
            COUNT(DISTINCT COALESCE(recipientId, emailId, recipientEmail)) AS uniquePeople
          FROM marketing_events
          WHERE campaignId = ?
          GROUP BY eventType, COALESCE(eventSubtype, '')
        `,
        [campaign.id],
      ),
    ]);

    const byRecipientStatus: Record<string, number> = {};
    for (const row of recipientStatusRows) {
      byRecipientStatus[String(row.status)] = Number(row.cnt || 0);
    }

    let deliveredEvents = 0;
    let uniqueOpens = 0;
    let totalOpens = 0;
    let uniqueClicks = 0;
    let totalClicks = 0;
    let unsubscribes = 0;
    let complaints = 0;
    let hardBounces = 0;
    let softBounces = 0;

    for (const row of eventAggRows) {
      const total = Number(row.totalEvents || 0);
      const uniq = Number(row.uniquePeople || 0);
      switch (row.eventType) {
        case 'delivery':
          deliveredEvents += uniq;
          break;
        case 'open':
          totalOpens += total;
          uniqueOpens += uniq;
          break;
        case 'click':
          totalClicks += total;
          uniqueClicks += uniq;
          break;
        case 'unsubscribe':
          unsubscribes += uniq;
          break;
        case 'complaint':
          complaints += uniq;
          break;
        case 'bounce':
          if (row.subtype === 'hard') hardBounces += uniq;
          else softBounces += uniq;
          break;
      }
    }

    const realSent =
      (byRecipientStatus.sent || 0)
      + (byRecipientStatus.delivered || 0)
      + (byRecipientStatus.bounced || 0)
      + (byRecipientStatus.complained || 0)
      + (byRecipientStatus.unsubscribed || 0);
    const sent = Math.max(Number(campaign.sentCount || 0), realSent);
    const delivered = Math.max(
      Number(campaign.deliveredCount || 0),
      byRecipientStatus.delivered || 0,
      deliveredEvents,
    );

    // Fetch open/click recipient touches for 5-day RON order attribution
    const engagedRows: Array<{
      campaignId: number;
      recipientEmail: string;
      eventType: 'open' | 'click';
      occurredAt: Date | string;
    }> = await this.dataSource.query(
      `
        SELECT
          me.campaignId,
          LOWER(TRIM(me.recipientEmail)) AS recipientEmail,
          me.eventType,
          me.occurredAt
        FROM marketing_events me
        INNER JOIN marketing_campaigns mc ON mc.id = me.campaignId
        WHERE me.eventType IN ('open', 'click')
          AND (mc.id = ? OR mc.domainId = ? OR mc.shopDomain = ?)
          AND me.occurredAt >= COALESCE(?, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY))
      `,
      [
        campaign.id,
        campaign.domainId || kit.domainId,
        shopDomain,
        campaign.startedAt || campaign.snapshotAt || campaign.createdAt,
      ],
    );

    const targetRecipientEmails = Array.from(
      new Set(
        engagedRows
          .filter((r) => Number(r.campaignId) === Number(campaign.id))
          .map((r) => r.recipientEmail)
          .filter(Boolean),
      ),
    );

    let orders: SuppliKitAttributedOrder[] = [];
    let attributionConfigured = false;
    if (targetRecipientEmails.length > 0) {
      const sinceDate = new Date(
        campaign.startedAt || campaign.snapshotAt || campaign.createdAt || Date.now(),
      );
      const fetched = await this.fetchOrdersFromSuppliKit({
        shopDomain,
        sinceIso: sinceDate.toISOString(),
        untilIso: new Date(Date.now() + 60_000).toISOString(),
        emails: targetRecipientEmails,
      });
      attributionConfigured = fetched.configured;
      orders = fetched.data;
    } else {
      attributionConfigured = Boolean(this.getApiBaseUrl() && this.getApiToken());
    }

    const attribution = attributeOrdersForCampaign({
      targetCampaignId: Number(campaign.id),
      orders,
      touches: engagedRows.map((r) => ({
        campaignId: Number(r.campaignId),
        email: r.recipientEmail,
        eventType: r.eventType,
        occurredAtMs: new Date(r.occurredAt).getTime(),
      })),
      sentCount: sent || (byRecipientStatus.simulated || 0),
    });

    if (
      attributionConfigured
      && (
        Number(campaign.lastClickOrders || 0) !== attribution.lastClick.orders
        || Number(campaign.lastClickRevenueRon || 0) !== attribution.lastClick.revenueRon
      )
    ) {
      await this.campaignRepository
        .update(campaign.id, {
          lastClickOrders: attribution.lastClick.orders,
          lastClickRevenueRon: attribution.lastClick.revenueRon,
        })
        .catch(() => undefined);
    }

    const [hygieneExtraRows] = await Promise.all([
      this.dataSource
        .query(
          `
            SELECT
              COALESCE((
                SELECT COUNT(DISTINCT COALESCE(me.recipientId, me.emailId, me.recipientEmail))
                FROM marketing_events me
                WHERE me.campaignId = ? AND me.suppressionReason = 'marketing_repeated_soft_bounce'
              ), 0) AS repeatedSoftBounceBlocked,
              COALESCE((
                SELECT COUNT(DISTINCT brc.bouncedEmail)
                FROM bounce_recovery_candidates brc
                INNER JOIN marketing_campaign_recipients mcr
                  ON LOWER(TRIM(mcr.recipientEmail)) = LOWER(TRIM(brc.bouncedEmail))
                WHERE mcr.campaignId = ? AND mcr.status = 'bounced' AND brc.status = 'pending'
              ), 0) AS recoveryCandidates
          `,
          [campaign.id, campaign.id],
        )
        .catch(() => [{ repeatedSoftBounceBlocked: 0, recoveryCandidates: 0 }]),
    ]);
    const hygieneExtra = hygieneExtraRows?.[0] || {};

    return {
      campaignId: Number(campaign.id),
      status: campaign.status,
      shopDomain,
      snapshotCount: Number(campaign.snapshotCount || 0),
      simulated: byRecipientStatus.simulated || 0,
      suppressed: byRecipientStatus.suppressed || 0,
      sent,
      delivered,
      uniqueOpens,
      totalOpens,
      uniqueClicks,
      totalClicks,
      unsubscribes,
      complaints,
      hardBounces,
      softBounces,
      pausedReason: campaign.pausedReason || null,
      attributionConfigured,
      attribution,
      hygiene: {
        confirmedActiveCount: targetRecipientEmails.length,
        cleanedHardBounceCount: hardBounces,
        quarantinedSoftBounceCount: softBounces,
        repeatedSoftBounceBlockedCount: Number(hygieneExtra.repeatedSoftBounceBlocked || 0),
        unsubscribedStoreCount: unsubscribes,
        complainedGlobalCount: complaints,
        recoveryCandidatesCount: Number(hygieneExtra.recoveryCandidates || 0),
      },
    };
  }

  async getOpensByHour(domainId?: number) {
    const params: unknown[] = [];
    let domainFilter = '';
    if (domainId && Number(domainId) > 0) {
      domainFilter = 'AND mc.domainId = ?';
      params.push(Number(domainId));
    }

    const rows: Array<{ hourUtc: number; opens: number; clicks: number }> =
      await this.dataSource.query(
        `
          SELECT
            HOUR(me.occurredAt) AS hourUtc,
            SUM(CASE WHEN me.eventType = 'open' THEN 1 ELSE 0 END) AS opens,
            SUM(CASE WHEN me.eventType = 'click' THEN 1 ELSE 0 END) AS clicks
          FROM marketing_events me
          LEFT JOIN marketing_campaigns mc ON mc.id = me.campaignId
          WHERE me.eventType IN ('open', 'click')
            AND me.occurredAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 DAY)
            ${domainFilter}
          GROUP BY HOUR(me.occurredAt)
        `,
        params,
      );

    // Shift UTC hour to Bucharest local hour (+2 standard / +3 DST dynamically)
    const offsetHours = this.currentBucharestUtcOffsetHours();
    const buckets = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      opens: 0,
      clicks: 0,
    }));

    let totalEvents = 0;
    for (const row of rows) {
      const localHour = (Number(row.hourUtc || 0) + offsetHours + 24) % 24;
      buckets[localHour].opens += Number(row.opens || 0);
      buckets[localHour].clicks += Number(row.clicks || 0);
      totalEvents += Number(row.opens || 0) + Number(row.clicks || 0);
    }

    let recommendedHour = 10; // Proven RO e-commerce morning peak default
    if (totalEvents >= 20) {
      recommendedHour = buckets.reduce(
        (best, cur) =>
          cur.opens + cur.clicks * 2 > best.opens + best.clicks * 2 ? cur : best,
        buckets[10],
      ).hour;
    }

    return {
      timezone: 'Europe/Bucharest',
      totalEvents,
      recommendedHour,
      recommendedLabel: `${String(recommendedHour).padStart(2, '0')}:00`,
      hours: buckets,
    };
  }

  private async fetchOrdersFromSuppliKit(payload: {
    shopDomain: string;
    sinceIso: string;
    untilIso: string;
    emails: string[];
  }): Promise<{ configured: boolean; data: SuppliKitAttributedOrder[] }> {
    const apiBase = this.getApiBaseUrl();
    const apiToken = this.getApiToken();
    if (!apiBase || !apiToken) {
      return { configured: false, data: [] };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`${apiBase}/orders-by-recipients`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiToken}`,
          'x-inventorypal-token': apiToken,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok) {
        this.logger.warn(
          `SuppliKit orders-by-recipients responded HTTP ${response.status}`,
        );
        return { configured: true, data: [] };
      }
      const json: any = await response.json();
      return {
        configured: true,
        data: Array.isArray(json?.data) ? json.data : [],
      };
    } catch (err: any) {
      this.logger.warn(`SuppliKit attribution fetch failed: ${err?.message || err}`);
      return { configured: true, data: [] };
    } finally {
      clearTimeout(timer);
    }
  }

  private currentBucharestUtcOffsetHours(): number {
    const now = new Date();
    const utcHour = now.getUTCHours();
    const roHour = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Bucharest',
        hour: '2-digit',
        hour12: false,
      }).format(now),
    );
    let diff = roHour - utcHour;
    if (diff < -12) diff += 24;
    if (diff > 12) diff -= 24;
    return diff || 2;
  }

  private getApiBaseUrl(): string {
    return (
      this.configService?.get<string>('INVENTORYPAL_SYNC_API_URL')
      || process.env.INVENTORYPAL_SYNC_API_URL
      || ''
    )
      .trim()
      .replace(/\/+$/, '');
  }

  private getApiToken(): string {
    return (
      this.configService?.get<string>('INVENTORYPAL_SYNC_API_TOKEN')
      || process.env.INVENTORYPAL_SYNC_API_TOKEN
      || ''
    ).trim();
  }
}
