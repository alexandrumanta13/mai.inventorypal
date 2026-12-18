import { IsEmail, IsObject, IsOptional, MaxLength } from 'class-validator';

export class CreateMarketingTestSendDto {
  @IsEmail()
  @MaxLength(255)
  recipient: string;

  @IsOptional()
  @IsObject()
  sampleData?: Record<string, unknown>;
}
