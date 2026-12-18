import { IsInt, Min } from 'class-validator';

export class IssueUnsubscribeTokenDto {
  @IsInt()
  @Min(1)
  recipientId: number;
}
