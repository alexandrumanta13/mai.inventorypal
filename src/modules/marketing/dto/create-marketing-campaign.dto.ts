import { IsInt, IsString, MaxLength, Min } from 'class-validator';

export class CreateMarketingCampaignDto {
  @IsString()
  @MaxLength(180)
  name: string;

  @IsInt()
  @Min(1)
  templateId: number;
}
