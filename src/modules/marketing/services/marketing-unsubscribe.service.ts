import { GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { Repository } from 'typeorm';
import { IssueUnsubscribeTokenDto } from '../dto/issue-unsubscribe-token.dto';
import { IngestMarketingEventDto } from '../dto/ingest-marketing-event.dto';
import { MarketingCampaignRecipient } from '../entities/marketing-campaign-recipient.entity';
import {
  MarketingEventProvider,
  MarketingEventType,
} from '../entities/marketing-event.entity';
import {
  MarketingUnsubscribeToken,
  MarketingUnsubscribeTokenStatus,
} from '../entities/marketing-unsubscribe-token.entity';
import { MarketingEventsService } from './marketing-events.service';

@Injectable()
export class MarketingUnsubscribeService {
  constructor(
    @InjectRepository(MarketingUnsubscribeToken)
    private readonly tokenRepository: Repository<MarketingUnsubscribeToken>,
    @InjectRepository(MarketingCampaignRecipient)
    private readonly recipientRepository: Repository<MarketingCampaignRecipient>,
    private readonly eventsService: MarketingEventsService,
    private readonly configService: ConfigService,
  ) {}

  async issue(dto: IssueUnsubscribeTokenDto) {
    const recipient = await this.recipientRepository.findOne({
      where: { id: dto.recipientId },
    });
    if (!recipient) throw new NotFoundException('Marketing campaign recipient not found.');

    await this.tokenRepository.update(
      { recipientId: recipient.id, status: MarketingUnsubscribeTokenStatus.ACTIVE },
      { status: MarketingUnsubscribeTokenStatus.REVOKED },
    );

    const rawToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date();
    expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 1);
    const token = await this.tokenRepository.save(this.tokenRepository.create({
      tokenHash: this.hash(rawToken),
      campaignId: recipient.campaignId,
      recipientId: recipient.id,
      emailId: recipient.emailId,
      recipientEmail: recipient.recipientEmail.toLowerCase(),
      status: MarketingUnsubscribeTokenStatus.ACTIVE,
      expiresAt,
    }));

    const appBase = this.baseUrl('MARKETING_PUBLIC_APP_URL', 'http://localhost:4200');
    const apiBase = this.baseUrl('MARKETING_PUBLIC_API_URL', 'http://localhost:3001/api');
    return {
      tokenId: token.id,
      expiresAt: token.expiresAt,
      unsubscribeUrl: `${appBase}/unsubscribe/${rawToken}`,
      oneClickUrl: `${apiBase}/marketing/unsubscribe/${rawToken}`,
    };
  }

  async preview(rawToken: string) {
    const token = await this.getToken(rawToken);
    this.assertUsable(token);
    return {
      status: token.status,
      recipient: this.maskEmail(token.recipientEmail),
      campaignId: token.campaignId,
      expiresAt: token.expiresAt,
      alreadyUnsubscribed: token.status === MarketingUnsubscribeTokenStatus.USED,
    };
  }

  async unsubscribe(rawToken: string) {
    const token = await this.getToken(rawToken);
    this.assertUsable(token);
    const result = await this.eventsService.ingest({
      provider: MarketingEventProvider.INTERNAL,
      providerEventId: `unsubscribe-token-${token.id}`,
      eventType: MarketingEventType.UNSUBSCRIBE,
      recipientEmail: token.recipientEmail,
      campaignId: token.campaignId || undefined,
      recipientId: token.recipientId || undefined,
      occurredAt: new Date().toISOString(),
      rawPayload: { source: 'one_click_unsubscribe', tokenId: token.id },
    } as IngestMarketingEventDto);

    if (token.status !== MarketingUnsubscribeTokenStatus.USED) {
      await this.tokenRepository.update(token.id, {
        status: MarketingUnsubscribeTokenStatus.USED,
        usedAt: new Date(),
      });
    }
    return {
      unsubscribed: true,
      alreadyUnsubscribed: result.duplicate,
      recipient: this.maskEmail(token.recipientEmail),
    };
  }

  private async getToken(rawToken: string): Promise<MarketingUnsubscribeToken> {
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(rawToken || '')) {
      throw new NotFoundException('Unsubscribe link not found.');
    }
    const token = await this.tokenRepository.findOne({
      where: { tokenHash: this.hash(rawToken) },
    });
    if (!token) throw new NotFoundException('Unsubscribe link not found.');
    return token;
  }

  private assertUsable(token: MarketingUnsubscribeToken): void {
    if (token.status === MarketingUnsubscribeTokenStatus.REVOKED) {
      throw new GoneException('Unsubscribe link has been replaced.');
    }
    if (token.status === MarketingUnsubscribeTokenStatus.USED) return;
    if (token.expiresAt.getTime() < Date.now()) {
      throw new GoneException('Unsubscribe link has expired.');
    }
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private maskEmail(email: string): string {
    const [local, domain] = email.split('@');
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
  }

  private baseUrl(key: string, fallback: string): string {
    return (this.configService.get<string>(key) || fallback).replace(/\/$/, '');
  }
}
