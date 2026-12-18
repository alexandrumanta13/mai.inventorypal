import {
  IsEmail,
  IsEnum,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MarketingConsentAction,
  MarketingConsentLegalBasis,
  MarketingConsentSource,
} from '../entities/marketing-consent-event.entity';

export class RecordMarketingConsentDto {
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsEnum(MarketingConsentAction)
  action: MarketingConsentAction;

  @IsEnum(MarketingConsentSource)
  source: MarketingConsentSource;

  @IsString()
  @MaxLength(191)
  sourceEventId: string;

  @IsOptional()
  @IsEnum(MarketingConsentLegalBasis)
  legalBasis?: MarketingConsentLegalBasis;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  shopDomain?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(191)
  orderReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  policyVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  noticeText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(45)
  ipAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
