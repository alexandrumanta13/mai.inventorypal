import { GoneException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { Repository } from 'typeorm';
import { Domain } from '@modules/domains/entities/domain.entity';
import { IssueUnsubscribeTokenDto } from '../dto/issue-unsubscribe-token.dto';
import { IngestMarketingEventDto } from '../dto/ingest-marketing-event.dto';
import { MarketingCampaign } from '../entities/marketing-campaign.entity';
import { MarketingCampaignRecipient } from '../entities/marketing-campaign-recipient.entity';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingConsentCurrentState } from '../entities/marketing-consent-state.entity';
import {
  MarketingEventProvider,
  MarketingEventType,
} from '../entities/marketing-event.entity';
import {
  MarketingUnsubscribeToken,
  MarketingUnsubscribeTokenStatus,
} from '../entities/marketing-unsubscribe-token.entity';
import { GLOBAL_CONSENT_SHOP_DOMAIN } from './marketing-consent.service';
import { MarketingEventsService } from './marketing-events.service';

interface TokenStoreIdentity {
  domainId: number | null;
  shopDomain: string | null;
  shopName: string | null;
}

@Injectable()
export class MarketingUnsubscribeService {
  constructor(
    @InjectRepository(MarketingUnsubscribeToken)
    private readonly tokenRepository: Repository<MarketingUnsubscribeToken>,
    @InjectRepository(MarketingCampaignRecipient)
    private readonly recipientRepository: Repository<MarketingCampaignRecipient>,
    private readonly eventsService: MarketingEventsService,
    private readonly configService: ConfigService,
    @Optional()
    @InjectRepository(MarketingCampaign)
    private readonly campaignRepository?: Repository<MarketingCampaign>,
    @Optional()
    @InjectRepository(Domain)
    private readonly domainRepository?: Repository<Domain>,
    @Optional()
    @InjectRepository(MarketingConsentCurrentState)
    private readonly consentStateRepository?: Repository<MarketingConsentCurrentState>,
  ) {}

  async issue(dto: IssueUnsubscribeTokenDto) {
    const recipient = await this.recipientRepository.findOne({
      where: { id: dto.recipientId },
    });
    if (!recipient) throw new NotFoundException('Marketing campaign recipient not found.');

    const store = await this.resolveStoreForCampaign(recipient.campaignId || null);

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
      domainId: store.domainId,
      shopDomain: store.shopDomain,
      recipientEmail: recipient.recipientEmail.toLowerCase(),
      status: MarketingUnsubscribeTokenStatus.ACTIVE,
      expiresAt,
    }));

    const appBase = this.baseUrl('MARKETING_PUBLIC_APP_URL', 'http://localhost:4200');
    const apiBase = this.baseUrl('MARKETING_PUBLIC_API_URL', 'http://localhost:3001/api');
    return {
      tokenId: token.id,
      domainId: store.domainId,
      shopDomain: store.shopDomain,
      shopName: store.shopName,
      expiresAt: token.expiresAt,
      unsubscribeUrl: `${appBase}/unsubscribe/${rawToken}`,
      oneClickUrl: `${apiBase}/marketing/unsubscribe/${rawToken}`,
    };
  }

  async preview(rawToken: string) {
    const token = await this.getToken(rawToken);
    this.assertUsable(token);
    const store = await this.resolveTokenStore(token);
    const alreadyUnsubscribed = await this.isAlreadyUnsubscribed(token, store);
    return {
      status: token.status,
      recipient: this.maskEmail(token.recipientEmail),
      campaignId: token.campaignId,
      domainId: store.domainId,
      shopDomain: store.shopDomain,
      shopName: store.shopName,
      expiresAt: token.expiresAt,
      alreadyUnsubscribed,
    };
  }

  async unsubscribe(rawToken: string) {
    const token = await this.getToken(rawToken);
    this.assertUsable(token);
    const store = await this.resolveTokenStore(token);
    const result = await this.eventsService.ingest({
      provider: MarketingEventProvider.INTERNAL,
      providerEventId: `unsubscribe-token-${token.id}`,
      eventType: MarketingEventType.UNSUBSCRIBE,
      recipientEmail: token.recipientEmail,
      campaignId: token.campaignId || undefined,
      domainId: store.domainId || undefined,
      shopDomain: store.shopDomain || undefined,
      recipientId: token.recipientId || undefined,
      occurredAt: new Date().toISOString(),
      rawPayload: {
        source: 'one_click_unsubscribe',
        tokenId: token.id,
        domainId: store.domainId,
        shopDomain: store.shopDomain,
      },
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
      domainId: store.domainId,
      shopDomain: store.shopDomain,
      shopName: store.shopName,
    };
  }

  private async resolveStoreForCampaign(campaignId: number | null): Promise<TokenStoreIdentity> {
    if (!campaignId || !this.campaignRepository) {
      return { domainId: null, shopDomain: null, shopName: null };
    }
    const campaign = await this.campaignRepository.findOne({ where: { id: campaignId } });
    if (!campaign) return { domainId: null, shopDomain: null, shopName: null };
    return this.resolveDomainDetails(campaign.domainId || null, campaign.shopDomain || null);
  }

  private async resolveTokenStore(token: MarketingUnsubscribeToken): Promise<TokenStoreIdentity> {
    if (token.domainId || token.shopDomain) {
      return this.resolveDomainDetails(token.domainId || null, token.shopDomain || null);
    }
    return this.resolveStoreForCampaign(token.campaignId || null);
  }

  private async resolveDomainDetails(
    domainId: number | null,
    shopDomain: string | null,
  ): Promise<TokenStoreIdentity> {
    const normalizedShop = shopDomain?.trim().toLowerCase() || null;
    if (!this.domainRepository) {
      return {
        domainId: domainId ? Number(domainId) : null,
        shopDomain: normalizedShop,
        shopName: normalizedShop,
      };
    }

    let domain: Domain | null = null;
    if (domainId) {
      domain = await this.domainRepository.findOne({ where: { id: Number(domainId) } });
    } else if (normalizedShop) {
      domain = await this.domainRepository.findOne({ where: { domain_name: normalizedShop } });
    }

    return {
      domainId: domain ? Number(domain.id) : (domainId ? Number(domainId) : null),
      shopDomain: domain?.domain_name?.toLowerCase() || normalizedShop,
      shopName: domain?.display_name || domain?.domain_name || normalizedShop,
    };
  }

  private async isAlreadyUnsubscribed(
    token: MarketingUnsubscribeToken,
    store: TokenStoreIdentity,
  ): Promise<boolean> {
    if (token.status === MarketingUnsubscribeTokenStatus.USED) return true;
    if (!token.emailId || !this.consentStateRepository) return false;
    const state = await this.consentStateRepository.findOne({
      where: {
        emailId: token.emailId,
        shopDomain: store.shopDomain || GLOBAL_CONSENT_SHOP_DOMAIN,
      },
    });
    return state?.state === MarketingConsentState.UNSUBSCRIBED;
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
