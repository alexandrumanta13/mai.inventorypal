import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MarketingAudienceFilterDto } from './marketing-audience-filter.dto';

export class CreateMarketingCampaignDto {
  @IsString()
  @MaxLength(180)
  name: string;

  @IsInt()
  @Min(1)
  templateId: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => MarketingAudienceFilterDto)
  audienceFilter?: MarketingAudienceFilterDto | null;

  @IsOptional()
  @IsBoolean()
  confirmRiskySegments?: boolean;
}
