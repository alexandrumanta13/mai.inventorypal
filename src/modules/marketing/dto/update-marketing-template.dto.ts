import { IsInt, IsObject, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class UpdateMarketingTemplateDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  revision?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  domainId?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  preheader?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1_000_000)
  mjmlSource?: string;

  @IsOptional()
  @IsObject()
  builderProject?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  variablesSchema?: Record<string, unknown>;
}
