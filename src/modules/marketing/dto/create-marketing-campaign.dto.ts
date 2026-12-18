import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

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
}
