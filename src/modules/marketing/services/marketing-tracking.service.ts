import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { MarketingCampaign } from '../entities/marketing-campaign.entity';
import {
  MarketingEvent,
  MarketingEventProvider,
  MarketingEventType,
} from '../entities/marketing-event.entity';

export interface TrackingTokenPayload {
  c: number; // campaignId
  r: number; // recipientId
  e: number | null; // emailId
  m: string; // recipientEmail
  u?: string; // targetUrl (present for click tokens)
}

// 43-byte 1x1 transparent GIF
export const TRANSPARENT_1X1_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

@Injectable()
export class MarketingTrackingService {
  constructor(
    @Optional()
    private readonly configService?: ConfigService,
    @Optional()
    private readonly dataSource?: DataSource,
    @Optional()
    @InjectRepository(MarketingEvent)
    private readonly eventRepository?: Repository<MarketingEvent>,
  ) {}

  signToken(payload: TrackingTokenPayload): string {
    const json = JSON.stringify(payload);
    const encoded = Buffer.from(json, 'utf8').toString('base64url');
    const sig = this.computeSignature(encoded);
    return `${encoded}.${sig}`;
  }

  verifyToken(rawToken: string): TrackingTokenPayload {
    const clean = String(rawToken || '').trim().replace(/\.gif$/i, '');
    const dotIndex = clean.lastIndexOf('.');
    if (dotIndex <= 0) {
      throw new BadRequestException('Invalid tracking token format.');
    }

    const encoded = clean.slice(0, dotIndex);
    const providedSig = clean.slice(dotIndex + 1);
    const expectedSig = this.computeSignature(encoded);

    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    const providedBuf = Buffer.from(providedSig, 'utf8');
    if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
      throw new BadRequestException('Invalid tracking token signature.');
    }

    let parsed: TrackingTokenPayload;
    try {
      parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid tracking token payload.');
    }

    if (!parsed || !Number.isFinite(Number(parsed.c)) || !Number.isFinite(Number(parsed.r)) || !parsed.m) {
      throw new BadRequestException('Incomplete tracking token payload.');
    }

    if (parsed.u !== undefined && !/^https?:\/\//i.test(String(parsed.u))) {
      throw new BadRequestException('Invalid redirect target URL.');
    }

    return parsed;
  }

  instrumentCompiledHtml(
    compiledHtml: string,
    context: {
      campaignId: number;
      recipientId: number;
      emailId: number | null;
      recipientEmail: string;
    },
    publicAppUrl?: string,
  ): string {
    const baseUrl = (
      publicAppUrl
      || this.configService?.get<string>('MARKETING_PUBLIC_APP_URL')
      || process.env.MARKETING_PUBLIC_APP_URL
      || 'https://mailpal.inventorypal.ro'
    ).replace(/\/+$/, '');

    // Rewrite external HTTP(S) links except unsubscribe endpoints
    const rewrittenLinks = String(compiledHtml || '').replace(
      /(<a\b[^>]*?\bhref\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi,
      (fullMatch, prefix: string, quote: string, url: string) => {
        const decodedUrl = url.replace(/&amp;/g, '&');
        if (
          /\/unsubscribe\//i.test(decodedUrl)
          || /\/api\/marketing\/track\//i.test(decodedUrl)
        ) {
          return fullMatch;
        }
        const clickToken = this.signToken({
          c: Number(context.campaignId),
          r: Number(context.recipientId),
          e: context.emailId ? Number(context.emailId) : null,
          m: context.recipientEmail.trim().toLowerCase(),
          u: decodedUrl,
        });
        return `${prefix}${quote}${baseUrl}/api/marketing/track/click/${clickToken}${quote}`;
      },
    );

    const openToken = this.signToken({
      c: Number(context.campaignId),
      r: Number(context.recipientId),
      e: context.emailId ? Number(context.emailId) : null,
      m: context.recipientEmail.trim().toLowerCase(),
    });
    const pixelTag = `<img src="${baseUrl}/api/marketing/track/open/${openToken}.gif" alt="" width="1" height="1" style="display:block;width:1px;height:1px;border:0;opacity:0;" />`;

    if (/<\/body>/i.test(rewrittenLinks)) {
      return rewrittenLinks.replace(/<\/body>/i, `${pixelTag}</body>`);
    }
    return `${rewrittenLinks}${pixelTag}`;
  }

  async recordOpen(rawToken: string, meta?: { ip?: string; userAgent?: string }): Promise<void> {
    const payload = this.verifyToken(rawToken);
    await this.persistTrackingEvent(MarketingEventType.OPEN, payload, meta);
  }

  async recordClickAndGetTarget(
    rawToken: string,
    meta?: { ip?: string; userAgent?: string },
  ): Promise<string> {
    const payload = this.verifyToken(rawToken);
    if (!payload.u) {
      throw new BadRequestException('Tracking token does not contain a target URL.');
    }
    await this.persistTrackingEvent(MarketingEventType.CLICK, payload, meta);
    return payload.u;
  }

  private async persistTrackingEvent(
    eventType: MarketingEventType.OPEN | MarketingEventType.CLICK,
    payload: TrackingTokenPayload,
    meta?: { ip?: string; userAgent?: string },
  ): Promise<void> {
    if (!this.eventRepository || !this.dataSource) return;

    // Minute-bucketed event ID avoids duplicate spam from rapid double-fetches while recording real re-opens
    const minuteBucket = Math.floor(Date.now() / 60_000);
    const urlHash = payload.u
      ? createHash('sha256').update(payload.u).digest('hex').slice(0, 12)
      : 'pixel';
    const providerEventId = `track:${eventType}:c${payload.c}:r${payload.r}:${urlHash}:m${minuteBucket}`;

    const existing = await this.eventRepository.findOne({
      where: {
        provider: MarketingEventProvider.INTERNAL,
        providerEventId,
      },
    });
    if (existing) return;

    await this.eventRepository.save(
      this.eventRepository.create({
        provider: MarketingEventProvider.INTERNAL,
        providerEventId,
        providerMessageId: null,
        eventType,
        eventSubtype: payload.u ? 'link_click' : 'pixel_open',
        campaignId: Number(payload.c),
        recipientId: Number(payload.r),
        deliveryAttemptId: null,
        emailId: payload.e ? Number(payload.e) : null,
        recipientEmail: payload.m.trim().toLowerCase(),
        occurredAt: new Date(),
        processingStatus: 'processed',
        suppressionApplied: false,
        suppressionReason: null,
        rawPayload: {
          ...(payload.u ? { url: payload.u } : {}),
          ...(meta?.ip ? { ip: meta.ip } : {}),
          ...(meta?.userAgent ? { userAgent: meta.userAgent } : {}),
        },
      }),
    );

    const counterCol =
      eventType === MarketingEventType.CLICK ? 'uniqueClickCount' : 'uniqueOpenCount';
    await this.dataSource.query(
      `
        UPDATE marketing_campaigns c
        SET c.${counterCol} = (
          SELECT COUNT(DISTINCT me.recipientId)
          FROM marketing_events me
          WHERE me.campaignId = ? AND me.eventType = ? AND me.recipientId IS NOT NULL
        )
        WHERE c.id = ?
      `,
      [Number(payload.c), eventType, Number(payload.c)],
    );

    if (payload.e) {
      await this.dataSource.query(
        `
          UPDATE emails
          SET qualityScore = GREATEST(COALESCE(qualityScore, 80), 95),
              lastVerifiedAt = UTC_TIMESTAMP()
          WHERE id = ? AND sendEligibility = 'safe_to_send'
        `,
        [Number(payload.e)],
      );
    }
  }

  private computeSignature(encodedPayload: string): string {
    const secret =
      this.configService?.get<string>('MARKETING_TRACKING_SECRET')
      || process.env.MARKETING_TRACKING_SECRET
      || this.configService?.get<string>('JWT_SECRET')
      || process.env.JWT_SECRET
      || 'mailpal-default-tracking-secret';

    return createHmac('sha256', secret)
      .update(encodedPayload)
      .digest('base64url')
      .slice(0, 24);
  }
}
