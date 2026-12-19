import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CloneMarketingTemplateDto {
  @IsInt()
  @Min(1)
  targetDomainId: number;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  name?: string;
}
