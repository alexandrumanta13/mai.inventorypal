import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MarketingAudienceFilterDto } from './marketing-audience-filter.dto';

export class UpdateMarketingCampaignDto {
  @IsInt()
  @Min(1)
  revision: number;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  templateId?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => MarketingAudienceFilterDto)
  audienceFilter?: MarketingAudienceFilterDto | null;

  @IsOptional()
  @IsBoolean()
  confirmRiskySegments?: boolean;
}
