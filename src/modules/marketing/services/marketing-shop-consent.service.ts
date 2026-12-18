import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { QueryFailedError, Repository } from 'typeorm';
import { RecordMarketingConsentDto } from '../dto/record-marketing-consent.dto';
import {
  MarketingConsentAction,
  MarketingConsentSource,
} from '../entities/marketing-consent-event.entity';
import {
  MarketingConsentWebhookReceipt,
  MarketingConsentWebhookStatus,
} from '../entities/marketing-consent-webhook-receipt.entity';
import { MarketingConsentService } from './marketing-consent.service';

export interface SignedShopConsentRequest {
  shopDomain: string;
  timestamp: string;
  nonce: string;
  signature: string;
  rawBody: Buffer;
  dto: RecordMarketingConsentDto;
}

@Injectable()
export class MarketingShopConsentService {
  private readonly allowedSources = new Set([
    MarketingConsentSource.CHECKOUT,
    MarketingConsentSource.SIGNUP_FORM,
    MarketingConsentSource.ACCOUNT,
  ]);
  private readonly allowedActions: Record<string, Set<MarketingConsentAction>> = {
    [MarketingConsentSource.CHECKOUT]: new Set([
      MarketingConsentAction.CONSENT_GRANTED,
      MarketingConsentAction.CONSENT_NOT_GRANTED,
    ]),
    [MarketingConsentSource.SIGNUP_FORM]: new Set([
      MarketingConsentAction.CONSENT_GRANTED,
      MarketingConsentAction.CONSENT_NOT_GRANTED,
    ]),
    [MarketingConsentSource.ACCOUNT]: new Set([
      MarketingConsentAction.CONSENT_GRANTED,
      MarketingConsentAction.CONSENT_NOT_GRANTED,
      MarketingConsentAction.OBJECTED,
      MarketingConsentAction.UNSUBSCRIBED,
    ]),
  };

  constructor(
    @InjectRepository(MarketingConsentWebhookReceipt)
    private readonly receiptRepository: Repository<MarketingConsentWebhookReceipt>,
    private readonly consentService: MarketingConsentService,
    private readonly configService: ConfigService,
  ) {}

  async receive(input: SignedShopConsentRequest) {
    const verified = this.verify(input);
    let receipt: MarketingConsentWebhookReceipt;
    try {
      receipt = await this.receiptRepository.save(this.receiptRepository.create({
        shopDomain: verified.shopDomain,
        nonce: input.nonce,
        requestTimestamp: verified.timestamp,
        payloadSha256: verified.payloadSha256,
        sourceEventId: input.dto.sourceEventId.trim(),
        consentEventId: null,
        processingStatus: MarketingConsentWebhookStatus.PROCESSING,
        processedAt: null,
      }));
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        throw new ConflictException('Consent webhook replay detected.');
      }
      throw error;
    }

    try {
      const result = await this.consentService.record(
        { ...input.dto, shopDomain: verified.shopDomain },
        `shop:${verified.shopDomain}`,
      );
      await this.receiptRepository.update(receipt.id, {
        consentEventId: result.event.id,
        processingStatus: result.duplicate
          ? MarketingConsentWebhookStatus.DUPLICATE
          : MarketingConsentWebhookStatus.ACCEPTED,
        processedAt: new Date(),
      });
      return {
        accepted: true,
        duplicate: result.duplicate,
        eventId: result.event.id,
        permissionState: result.state?.state || result.event.resultingState,
        receiptId: receipt.id,
      };
    } catch (error) {
      await this.receiptRepository.update(receipt.id, {
        processingStatus: MarketingConsentWebhookStatus.FAILED,
        processedAt: new Date(),
      });
      throw error;
    }
  }

  private verify(input: SignedShopConsentRequest) {
    if (!input.rawBody?.length) throw new UnauthorizedException('Signed request body is missing.');
    const shopDomain = this.normalizeShop(input.shopDomain);
    const bodyShop = this.normalizeShop(input.dto.shopDomain || '');
    if (!shopDomain || shopDomain !== bodyShop) {
      throw new UnauthorizedException('Shop identity does not match the signed payload.');
    }
    if (!this.allowedSources.has(input.dto.source)) {
      throw new UnauthorizedException('Consent source is not accepted from shop webhooks.');
    }
    if (!this.allowedActions[input.dto.source]?.has(input.dto.action)) {
      throw new UnauthorizedException('Consent action is not accepted from this shop surface.');
    }
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(input.nonce || '')) {
      throw new UnauthorizedException('Invalid consent webhook nonce.');
    }
    const timestamp = Number(input.timestamp);
    if (!Number.isInteger(timestamp)) {
      throw new UnauthorizedException('Invalid consent webhook timestamp.');
    }
    const maxSkew = this.configService.get<number>(
      'MARKETING_CONSENT_WEBHOOK_MAX_SKEW_SECONDS',
      300,
    );
    if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > Number(maxSkew)) {
      throw new UnauthorizedException('Consent webhook timestamp is outside the accepted window.');
    }

    const secret = this.shopSecrets()[shopDomain];
    if (!secret) throw new UnauthorizedException('Shop is not allowlisted for consent events.');
    const expected = createHmac('sha256', secret)
      .update(`${timestamp}.${input.nonce}.`)
      .update(input.rawBody)
      .digest('hex');
    const provided = (input.signature || '').replace(/^sha256=/, '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(provided) || !this.safeHexEquals(provided, expected)) {
      throw new UnauthorizedException('Invalid consent webhook signature.');
    }
    return {
      shopDomain,
      timestamp,
      payloadSha256: createHash('sha256').update(input.rawBody).digest('hex'),
    };
  }

  private shopSecrets(): Record<string, string> {
    const raw = this.configService.get<string>('MARKETING_CONSENT_SHOP_SECRETS');
    if (!raw) {
      throw new ServiceUnavailableException('Shop consent webhook is not configured.');
    }
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return Object.entries(parsed).reduce((result, [shop, secret]) => {
        if (typeof secret === 'string' && secret.length >= 32) {
          const normalized = this.normalizeShop(shop);
          if (normalized) result[normalized] = secret;
        }
        return result;
      }, {} as Record<string, string>);
    } catch {
      throw new ServiceUnavailableException('Shop consent webhook configuration is invalid.');
    }
  }

  private normalizeShop(value: string): string {
    const raw = value.trim().toLowerCase();
    if (!raw) return '';
    try {
      return new URL(raw.includes('://') ? raw : `https://${raw}`).hostname;
    } catch {
      return '';
    }
  }

  private safeHexEquals(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left, 'hex');
    const rightBuffer = Buffer.from(right, 'hex');
    return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
  }

  private isDuplicateKey(error: unknown): boolean {
    return error instanceof QueryFailedError
      && (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code === 'ER_DUP_ENTRY';
  }
}
