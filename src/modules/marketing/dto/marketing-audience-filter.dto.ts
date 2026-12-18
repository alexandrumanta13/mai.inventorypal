import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  IsEnum,
} from 'class-validator';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';

export class MarketingAudienceFilterDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  shopDomain?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  emailDomain?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  acquisitionSource?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  minQualityScore?: number;

  @IsOptional()
  @IsBoolean()
  customerOnly?: boolean;

  @IsOptional()
  @IsEnum(MarketingConsentState)
  marketingPermission?: MarketingConsentState;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  limit?: number;
}
