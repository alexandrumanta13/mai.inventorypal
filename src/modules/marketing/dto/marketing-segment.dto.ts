import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  MarketingSegmentCondition,
  MarketingSegmentConditionField,
  MarketingSegmentMatchMode,
  MarketingSegmentOperator,
  MarketingSegmentSourceType,
} from '../entities/marketing-segment.entity';

const ALLOWED_CONDITION_FIELDS: ReadonlyArray<MarketingSegmentConditionField> = [
  'ordered_within_days',
  'not_ordered_within_days',
  'order_count',
  'total_spent',
  'average_order_value',
  'opened_within_days',
  'clicked_within_days',
  'not_opened_within_days',
  'acquisition_source',
  'email_domain',
  'city',
  'state',
  'quality_score',
  'marketing_permission',
  'send_eligibility',
];

const ALLOWED_OPERATORS: ReadonlyArray<MarketingSegmentOperator> = [
  'eq',
  'in',
  'gte',
  'lte',
  'gt',
  'lt',
];

export class MarketingSegmentConditionDto implements MarketingSegmentCondition {
  @IsIn(ALLOWED_CONDITION_FIELDS as unknown as string[])
  field: MarketingSegmentConditionField;

  @IsOptional()
  @IsIn(ALLOWED_OPERATORS as unknown as string[])
  operator?: MarketingSegmentOperator;

  @IsDefined()
  value: number | string | string[];
}

export class PreviewMarketingSegmentDto {
  @IsOptional()
  @IsString()
  @MaxLength(180)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  sourceLabel?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number;

  @IsOptional()
  @IsIn(['all', 'any'])
  matchMode?: MarketingSegmentMatchMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => MarketingSegmentConditionDto)
  conditions?: MarketingSegmentConditionDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50000)
  @IsString({ each: true })
  emails?: string[];
}

export class CreateMarketingSegmentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number;

  @IsOptional()
  @IsIn(['all', 'any'])
  matchMode?: MarketingSegmentMatchMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => MarketingSegmentConditionDto)
  conditions?: MarketingSegmentConditionDto[];

  @IsOptional()
  @IsIn(['rules', 'manual_upload'])
  sourceType?: MarketingSegmentSourceType;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  sourceLabel?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50000)
  @IsString({ each: true })
  emails?: string[];

  @IsOptional()
  @IsBoolean()
  isLocked?: boolean;
}

export class UpdateMarketingSegmentDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number | null;

  @IsOptional()
  @IsIn(['all', 'any'])
  matchMode?: MarketingSegmentMatchMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => MarketingSegmentConditionDto)
  conditions?: MarketingSegmentConditionDto[];

  @IsOptional()
  @IsString()
  @MaxLength(255)
  sourceLabel?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50000)
  @IsString({ each: true })
  emails?: string[];
}

export class SplitMarketingSegmentDto {
  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(60)
  parts?: number;

  @IsOptional()
  @IsInt()
  @Min(25)
  @Max(10000)
  batchSize?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  maxBatches?: number;

  @IsOptional()
  @IsBoolean()
  onlySafeToSend?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(140)
  namePrefix?: string;
}
