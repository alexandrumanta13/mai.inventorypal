import { createHash, createHmac } from 'crypto';
import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MarketingCampaignRecipient } from '../entities/marketing-campaign-recipient.entity';
import { getBrandKitByDomainId, STORE_BRAND_KITS } from '../services/marketing-brand-kits';
import { MarketingUnsubscribeService } from '../services/marketing-unsubscribe.service';
import {
  MarketingDeliveryProvider,
  MarketingPreparedMessage,
  MarketingProviderStatus,
  MarketingSendResult,
} from './marketing-delivery-provider';

@Injectable()
export class SesMarketingProvider implements MarketingDeliveryProvider {
  constructor(
    @InjectRepository(MarketingCampaignRecipient)
    private readonly recipientRepository: Repository<MarketingCampaignRecipient>,
    private readonly unsubscribeService: MarketingUnsubscribeService,
    private readonly configService: ConfigService,
  ) {}

  isSendEnabled(): boolean {
    return this.value('MARKETING_SES_SEND_ENABLED') === 'true';
  }

  resolveStoreSender(domainId?: number | null) {
    const kit = getBrandKitByDomainId(domainId);
    return {
      domainId: kit.domainId,
      shopDomain: kit.shopDomain,
      shopName: kit.shopName,
      fromName: kit.senderName,
      fromEmail: kit.senderEmail,
      replyToEmail: kit.replyToEmail,
    };
  }

  status(): MarketingProviderStatus {
    const region = this.value('AWS_SES_REGION');
    const fromEmail = this.value('AWS_SES_FROM_EMAIL');
    const configurationSet = this.value('AWS_SES_CONFIGURATION_SET');
    const accessKeyId = this.value('AWS_ACCESS_KEY_ID') || this.value('AWS_SES_ACCESS_KEY_ID');
    const secretAccessKey =
      this.value('AWS_SECRET_ACCESS_KEY') || this.value('AWS_SES_SECRET_ACCESS_KEY');
    const topicArns = this.topicArns();
    const missingConfiguration: string[] = [];
    if (!region) missingConfiguration.push('AWS_SES_REGION');
    if (!fromEmail) missingConfiguration.push('AWS_SES_FROM_EMAIL');
    if (!configurationSet) missingConfiguration.push('AWS_SES_CONFIGURATION_SET');
    if (!topicArns.length) missingConfiguration.push('AWS_SES_SNS_TOPIC_ARNS');

    const sendEnabled = this.isSendEnabled();
    const sesModeEnv = this.value('AWS_SES_MODE');
    const mode: 'disabled' | 'sandbox' | 'production' = !sendEnabled
      ? 'disabled'
      : sesModeEnv === 'production'
        ? 'production'
        : 'sandbox';

    return {
      provider: 'ses',
      mode,
      sendEnabled,
      readyForSandbox: missingConfiguration.length === 0,
      missingConfiguration,
      region,
      fromEmail,
      configurationSet,
      snsTopics: topicArns.length,
      hasIamCredentials: Boolean(accessKeyId && secretAccessKey),
      storeIdentities: STORE_BRAND_KITS.map((kit) => ({
        domainId: kit.domainId,
        shopDomain: kit.shopDomain,
        shopName: kit.shopName,
        fromEmail: kit.senderEmail,
        replyToEmail: kit.replyToEmail,
      })),
    };
  }

  async prepareRecipient(
    recipientId: number,
    domainId?: number | null,
  ): Promise<MarketingPreparedMessage> {
    const recipient = await this.recipientRepository.findOne({ where: { id: recipientId } });
    if (!recipient) {
      throw new ServiceUnavailableException('Campaign recipient is not available for SES preparation.');
    }
    const sender = this.resolveStoreSender(domainId);
    const unsubscribe = await this.unsubscribeService.issue({ recipientId });
    return {
      recipientId: Number(recipient.id),
      recipientEmail: recipient.recipientEmail,
      fromName: sender.fromName,
      fromEmail: sender.fromEmail,
      replyToEmail: sender.replyToEmail,
      shopDomain: sender.shopDomain,
      mergeData: {
        email: recipient.recipientEmail,
        shop_name: sender.shopName,
        shop_url: `https://${sender.shopDomain}`,
        support_email: sender.replyToEmail,
        unsubscribe_url: unsubscribe.unsubscribeUrl,
      },
      headers: {
        'List-Unsubscribe': `<${unsubscribe.oneClickUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      tokenId: Number(unsubscribe.tokenId),
      expiresAt: new Date(unsubscribe.expiresAt),
    };
  }

  async send(message: MarketingPreparedMessage): Promise<MarketingSendResult> {
    if (!this.isSendEnabled()) {
      throw new ServiceUnavailableException(
        'Amazon SES marketing delivery is disabled. Sandbox approval and a dedicated enablement change are required.',
      );
    }

    const region = this.value('AWS_SES_REGION') || 'eu-central-1';
    const accessKeyId = this.value('AWS_ACCESS_KEY_ID') || this.value('AWS_SES_ACCESS_KEY_ID');
    const secretAccessKey =
      this.value('AWS_SECRET_ACCESS_KEY') || this.value('AWS_SES_SECRET_ACCESS_KEY');
    const sessionToken = this.value('AWS_SESSION_TOKEN');
    const configurationSet = this.value('AWS_SES_CONFIGURATION_SET');

    if (!accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException('AWS SES IAM credentials are not configured.');
    }
    if (!message?.recipientEmail || !message?.subject || !message?.html) {
      throw new ServiceUnavailableException('Prepared SES message is missing recipient, subject, or HTML body.');
    }

    const rawFromEmail = message.fromEmail || this.value('AWS_SES_FROM_EMAIL');
    if (!rawFromEmail) {
      throw new ServiceUnavailableException('SES From email address is not configured.');
    }
    const formattedFrom = message.fromName
      ? `"${message.fromName.replace(/"/g, '')}" <${rawFromEmail}>`
      : rawFromEmail;

    const customHeaders = Object.entries(message.headers || {}).map(([Name, Value]) => ({
      Name,
      Value,
    }));

    const sesPayload: Record<string, unknown> = {
      FromEmailAddress: formattedFrom,
      ...(message.replyToEmail ? { ReplyToAddresses: [message.replyToEmail] } : {}),
      Destination: {
        ToAddresses: [message.recipientEmail],
      },
      Content: {
        Simple: {
          Subject: {
            Data: message.subject,
            Charset: 'UTF-8',
          },
          Body: {
            Html: {
              Data: message.html,
              Charset: 'UTF-8',
            },
          },
          ...(customHeaders.length ? { Headers: customHeaders } : {}),
        },
      },
      ...(configurationSet ? { ConfigurationSetName: configurationSet } : {}),
      EmailTags: [
        ...(message.campaignId ? [{ Name: 'campaignId', Value: String(message.campaignId) }] : []),
        ...(message.shopDomain
          ? [{ Name: 'shopDomain', Value: message.shopDomain.replace(/[^a-zA-Z0-9_-]/g, '_') }]
          : []),
      ],
    };

    const bodyJson = JSON.stringify(sesPayload);
    const host = `email.${region}.amazonaws.com`;
    const canonicalUri = '/v2/email/outbound-emails';
    const endpoint = `https://${host}${canonicalUri}`;
    const signedHeaders = this.signAwsV4Request({
      method: 'POST',
      service: 'ses',
      region,
      host,
      canonicalUri,
      body: bodyJson,
      accessKeyId,
      secretAccessKey,
      sessionToken,
    });

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: signedHeaders,
      body: bodyJson,
    });

    const responseText = await response.text();
    if (!response.ok) {
      throw new BadGatewayException(
        `Amazon SES SendEmail failed with HTTP ${response.status}: ${responseText.slice(0, 300)}`,
      );
    }

    let parsed: { MessageId?: string } = {};
    try {
      parsed = JSON.parse(responseText);
    } catch {
      // keep empty fallback
    }

    return {
      provider: 'ses',
      providerMessageId: String(parsed.MessageId || ''),
    };
  }

  topicArns(): string[] {
    return (this.configService.get<string>('AWS_SES_SNS_TOPIC_ARNS') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  private signAwsV4Request(params: {
    method: string;
    service: string;
    region: string;
    host: string;
    canonicalUri: string;
    body: string;
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string | null;
  }): Record<string, string> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = createHash('sha256').update(params.body, 'utf8').digest('hex');

    const headersMap: Array<[string, string]> = [
      ['content-type', 'application/json'],
      ['host', params.host],
      ['x-amz-content-sha256', payloadHash],
      ['x-amz-date', amzDate],
    ];
    if (params.sessionToken) {
      headersMap.push(['x-amz-security-token', params.sessionToken]);
    }
    headersMap.sort(([a], [b]) => a.localeCompare(b));

    const canonicalHeaders = headersMap.map(([k, v]) => `${k}:${v}\n`).join('');
    const signedHeaderNames = headersMap.map(([k]) => k).join(';');
    const canonicalRequest = [
      params.method,
      params.canonicalUri,
      '',
      canonicalHeaders,
      signedHeaderNames,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${params.region}/${params.service}/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      createHash('sha256').update(canonicalRequest, 'utf8').digest('hex'),
    ].join('\n');

    const kDate = createHmac('sha256', `AWS4${params.secretAccessKey}`).update(dateStamp).digest();
    const kRegion = createHmac('sha256', kDate).update(params.region).digest();
    const kService = createHmac('sha256', kRegion).update(params.service).digest();
    const kSigning = createHmac('sha256', kService).update('aws4_request').digest();
    const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

    const outHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Amz-Date': amzDate,
      'X-Amz-Content-Sha256': payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaderNames}, Signature=${signature}`,
    };
    if (params.sessionToken) {
      outHeaders['X-Amz-Security-Token'] = params.sessionToken;
    }
    return outHeaders;
  }

  private value(key: string): string | null {
    return this.configService.get<string>(key)?.trim() || null;
  }
}
