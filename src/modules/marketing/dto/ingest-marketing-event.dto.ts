import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MarketingBounceType,
  MarketingEventProvider,
  MarketingEventType,
} from '../entities/marketing-event.entity';

export class IngestMarketingEventDto {
  @IsEnum(MarketingEventProvider)
  provider: MarketingEventProvider;

  @IsString()
  @MaxLength(255)
  providerEventId: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  providerMessageId?: string;

  @IsEnum(MarketingEventType)
  eventType: MarketingEventType;

  @IsOptional()
  @IsEnum(MarketingBounceType)
  bounceType?: MarketingBounceType;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  eventSubtype?: string;

  @IsEmail()
  @MaxLength(255)
  recipientEmail: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  campaignId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  shopDomain?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  recipientId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  deliveryAttemptId?: number;

  @IsOptional()
  @IsDateString()
  occurredAt?: string;

  @IsOptional()
  @IsObject()
  rawPayload?: Record<string, unknown>;
}
