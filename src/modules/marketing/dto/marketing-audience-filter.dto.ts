import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === '' || value === null ? undefined : value;

export class MarketingAudienceFilterDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(1)
  domainId?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(100)
  shopDomain?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(100)
  emailDomain?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(100)
  acquisitionSource?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsNumber()
  @Min(0)
  @Max(100)
  minQualityScore?: number;

  @IsOptional()
  @IsBoolean()
  customerOnly?: boolean;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(MarketingConsentState)
  marketingPermission?: MarketingConsentState;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(1)
  @Max(3650)
  orderedWithinDays?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(1)
  @Max(3650)
  notOrderedWithinDays?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(0)
  @Max(100000)
  minOrders?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(0)
  @Max(100000)
  maxOrders?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsNumber()
  @Min(0)
  minTotalSpent?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsNumber()
  @Min(0)
  maxTotalSpent?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsNumber()
  @Min(0)
  minAverageOrderValue?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(1)
  @Max(3650)
  openedWithinDays?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(1)
  @Max(3650)
  clickedWithinDays?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  includeSegmentIds?: number[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  excludeSegmentIds?: number[];

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(1)
  @Max(90)
  skipEmailedWithinDays?: number;

  @IsOptional()
  @IsBoolean()
  confirmRiskySegments?: boolean;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsInt()
  @Min(1)
  @Max(10000)
  limit?: number;
}
