import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { Public } from '@modules/auth/decorators/public.decorator';
import { UnsubscribeRateLimitGuard } from '@modules/auth/guards/rate-limit.guard';
import { IssueUnsubscribeTokenDto } from '../dto/issue-unsubscribe-token.dto';
import { MarketingUnsubscribeService } from '../services/marketing-unsubscribe.service';

@Controller('marketing/unsubscribe')
export class MarketingUnsubscribeController {
  constructor(private readonly unsubscribeService: MarketingUnsubscribeService) {}

  @Post('tokens')
  issue(@Body() dto: IssueUnsubscribeTokenDto) {
    return this.unsubscribeService.issue(dto);
  }

  @Public()
  @UseGuards(UnsubscribeRateLimitGuard)
  @Get(':token')
  preview(@Param('token') token: string) {
    return this.unsubscribeService.preview(token);
  }

  @Public()
  @UseGuards(UnsubscribeRateLimitGuard)
  @HttpCode(200)
  @Post(':token')
  unsubscribe(@Param('token') token: string) {
    return this.unsubscribeService.unsubscribe(token);
  }
}
