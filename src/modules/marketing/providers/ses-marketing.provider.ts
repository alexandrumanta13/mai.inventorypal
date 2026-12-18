import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MarketingCampaignRecipient } from '../entities/marketing-campaign-recipient.entity';
import { MarketingUnsubscribeService } from '../services/marketing-unsubscribe.service';
import {
  MarketingDeliveryProvider,
  MarketingPreparedMessage,
  MarketingProviderStatus,
} from './marketing-delivery-provider';

@Injectable()
export class SesMarketingProvider implements MarketingDeliveryProvider {
  constructor(
    @InjectRepository(MarketingCampaignRecipient)
    private readonly recipientRepository: Repository<MarketingCampaignRecipient>,
    private readonly unsubscribeService: MarketingUnsubscribeService,
    private readonly configService: ConfigService,
  ) {}

  status(): MarketingProviderStatus {
    const region = this.value('AWS_SES_REGION');
    const fromEmail = this.value('AWS_SES_FROM_EMAIL');
    const configurationSet = this.value('AWS_SES_CONFIGURATION_SET');
    const topicArns = this.topicArns();
    const missingConfiguration: string[] = [];
    if (!region) missingConfiguration.push('AWS_SES_REGION');
    if (!fromEmail) missingConfiguration.push('AWS_SES_FROM_EMAIL');
    if (!configurationSet) missingConfiguration.push('AWS_SES_CONFIGURATION_SET');
    if (!topicArns.length) missingConfiguration.push('AWS_SES_SNS_TOPIC_ARNS');

    return {
      provider: 'ses',
      mode: 'disabled',
      sendEnabled: false,
      readyForSandbox: missingConfiguration.length === 0,
      missingConfiguration,
      region,
      fromEmail,
      configurationSet,
      snsTopics: topicArns.length,
    };
  }

  async prepareRecipient(recipientId: number): Promise<MarketingPreparedMessage> {
    const recipient = await this.recipientRepository.findOne({ where: { id: recipientId } });
    if (!recipient) {
      throw new ServiceUnavailableException('Campaign recipient is not available for SES preparation.');
    }
    const unsubscribe = await this.unsubscribeService.issue({ recipientId });
    return {
      recipientId: Number(recipient.id),
      recipientEmail: recipient.recipientEmail,
      mergeData: {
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

  async send(_message: MarketingPreparedMessage): Promise<never> {
    throw new ServiceUnavailableException(
      'Amazon SES marketing delivery is disabled. Sandbox approval and a dedicated enablement change are required.',
    );
  }

  topicArns(): string[] {
    return (this.configService.get<string>('AWS_SES_SNS_TOPIC_ARNS') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  private value(key: string): string | null {
    return this.configService.get<string>(key)?.trim() || null;
  }
}
