import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UploadMarketingAssetDto {
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  name: string;

  @IsString()
  @MaxLength(8_000_000)
  dataUrl: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  altText?: string;
}
