import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketingTemplatesController } from './controllers/marketing-templates.controller';
import { MarketingAssetsController } from './controllers/marketing-assets.controller';
import { MarketingCatalogController } from './controllers/marketing-catalog.controller';
import { MarketingDeliveryController } from './controllers/marketing-delivery.controller';
import { MarketingTrackingController } from './controllers/marketing-tracking.controller';
import { MarketingAsset } from './entities/marketing-asset.entity';
import { MarketingDomainWarmupState } from './entities/marketing-domain-warmup-state.entity';
import { MarketingTestSend } from './entities/marketing-test-send.entity';
import { MarketingTemplate } from './entities/marketing-template.entity';
import { MarketingTemplateVersion } from './entities/marketing-template-version.entity';
import { MarketingTemplatesService } from './services/marketing-templates.service';
import { MarketingTemplateContentService } from './services/marketing-template-content.service';
import { MarketingAssetsService } from './services/marketing-assets.service';
import { MarketingCatalogService } from './services/marketing-catalog.service';
import { MarketingTestSendsService } from './services/marketing-test-sends.service';
import { MARKETING_TEST_PROVIDER } from './providers/marketing-test-provider';
import { NoopMarketingTestProvider } from './providers/noop-marketing-test.provider';
import { MarketingCampaignsController } from './controllers/marketing-campaigns.controller';
import { MarketingSegmentsController } from './controllers/marketing-segments.controller';
import { MarketingCampaign } from './entities/marketing-campaign.entity';
import { MarketingCampaignRecipient } from './entities/marketing-campaign-recipient.entity';
import { MarketingDeliveryAttempt } from './entities/marketing-delivery-attempt.entity';
import { MarketingSegment } from './entities/marketing-segment.entity';
import { MarketingSegmentMember } from './entities/marketing-segment-member.entity';
import { MarketingAnalyticsService } from './services/marketing-analytics.service';
import { MarketingCampaignsService } from './services/marketing-campaigns.service';
import { MarketingDeliveryService } from './services/marketing-delivery.service';
import { MarketingSegmentsService } from './services/marketing-segments.service';
import { MarketingTrackingService } from './services/marketing-tracking.service';
import { Email } from '@modules/emails/entities/email.entity';
import { Domain } from '@modules/domains/entities/domain.entity';
import { EmailVerificationModule } from '@modules/email-verification/email-verification.module';
import { MarketingEventsController } from './controllers/marketing-events.controller';
import { MarketingUnsubscribeController } from './controllers/marketing-unsubscribe.controller';
import { MarketingEvent } from './entities/marketing-event.entity';
import { MarketingUnsubscribeToken } from './entities/marketing-unsubscribe-token.entity';
import { MarketingEventsService } from './services/marketing-events.service';
import { MarketingUnsubscribeService } from './services/marketing-unsubscribe.service';
import { MarketingProviderController } from './controllers/marketing-provider.controller';
import { MARKETING_DELIVERY_PROVIDER } from './providers/marketing-delivery-provider';
import { SesMarketingProvider } from './providers/ses-marketing.provider';
import { SesSnsWebhookService } from './services/ses-sns-webhook.service';
import { SnsSignatureVerifierService } from './services/sns-signature-verifier.service';
import { MarketingConsentController } from './controllers/marketing-consent.controller';
import { MarketingConsentEvent } from './entities/marketing-consent-event.entity';
import { MarketingConsentCurrentState } from './entities/marketing-consent-state.entity';
import { MarketingConsentService } from './services/marketing-consent.service';
import { MarketingCustomerRecoveryController } from './controllers/marketing-customer-recovery.controller';
import { MarketingCustomerRecoveryEvent } from './entities/marketing-customer-recovery-event.entity';
import { MarketingCustomerRecoveryService } from './services/marketing-customer-recovery.service';
import { MarketingShopConsentController } from './controllers/marketing-shop-consent.controller';
import { MarketingConsentWebhookReceipt } from './entities/marketing-consent-webhook-receipt.entity';
import { MarketingShopConsentService } from './services/marketing-shop-consent.service';

@Module({
  imports: [
    EmailVerificationModule,
    TypeOrmModule.forFeature([
    Domain,
    Email,
    MarketingAsset,
    MarketingCampaign,
    MarketingCampaignRecipient,
    MarketingConsentCurrentState,
    MarketingConsentEvent,
    MarketingConsentWebhookReceipt,
    MarketingCustomerRecoveryEvent,
    MarketingDeliveryAttempt,
    MarketingDomainWarmupState,
    MarketingEvent,
    MarketingSegment,
    MarketingSegmentMember,
    MarketingTestSend,
    MarketingTemplate,
    MarketingTemplateVersion,
    MarketingUnsubscribeToken,
  ])],
  controllers: [
    MarketingTemplatesController,
    MarketingAssetsController,
    MarketingCatalogController,
    MarketingDeliveryController,
    MarketingTrackingController,
    MarketingCampaignsController,
    MarketingSegmentsController,
    MarketingConsentController,
    MarketingCustomerRecoveryController,
    MarketingShopConsentController,
    MarketingEventsController,
    MarketingProviderController,
    MarketingUnsubscribeController,
  ],
  providers: [
    MarketingAnalyticsService,
    MarketingCampaignsService,
    MarketingDeliveryService,
    MarketingSegmentsService,
    MarketingTrackingService,
    MarketingConsentService,
    MarketingCustomerRecoveryService,
    MarketingShopConsentService,
    MarketingEventsService,
    MarketingUnsubscribeService,
    SesMarketingProvider,
    SesSnsWebhookService,
    SnsSignatureVerifierService,
    MarketingTemplatesService,
    MarketingTemplateContentService,
    MarketingAssetsService,
    MarketingCatalogService,
    MarketingTestSendsService,
    {
      provide: MARKETING_TEST_PROVIDER,
      useClass: NoopMarketingTestProvider,
    },
    {
      provide: MARKETING_DELIVERY_PROVIDER,
      useExisting: SesMarketingProvider,
    },
  ],
  exports: [
    MarketingTemplatesService,
    MarketingCampaignsService,
    MarketingDeliveryService,
    MarketingAnalyticsService,
    MarketingTrackingService,
    MarketingSegmentsService,
    MarketingConsentService,
    MarketingCustomerRecoveryService,
    MarketingEventsService,
    MarketingUnsubscribeService,
  ],
})
export class MarketingModule {}
