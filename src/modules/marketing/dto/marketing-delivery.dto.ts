import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ScheduleMarketingCampaignDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  scheduledAt?: string; // ISO string or omitted for immediate start

  @IsOptional()
  @IsString()
  @MaxLength(60)
  scheduleTimezone?: string;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(2000)
  batchSize?: number;

  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(3600)
  batchIntervalSeconds?: number;

  @IsOptional()
  @IsBoolean()
  rehearsal?: boolean;
}

export class ProcessCampaignBatchDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;

  @IsOptional()
  @IsBoolean()
  rehearsal?: boolean;
}

export class UpdateDomainWarmupDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(6)
  warmupStage?: number;

  @IsOptional()
  @IsInt()
  @Min(50)
  @Max(100000)
  dailyCap?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  maxUnengagedSharePercent?: number;

  @IsOptional()
  @IsBoolean()
  autoAdvanceEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  resetCircuitBreaker?: boolean;
}
