import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

export class CompileMarketingTemplateDto {
  @IsString()
  @MaxLength(1_000_000)
  mjmlSource: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  preheader?: string;

  @IsOptional()
  @IsObject()
  sampleData?: Record<string, unknown>;
}
