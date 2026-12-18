import { Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { SesMarketingProvider } from '../providers/ses-marketing.provider';

@Controller('marketing/provider')
export class MarketingProviderController {
  constructor(private readonly provider: SesMarketingProvider) {}

  @Get('status')
  status() {
    return this.provider.status();
  }

  @Post('prepare/:recipientId')
  prepare(@Param('recipientId', ParseIntPipe) recipientId: number) {
    return this.provider.prepareRecipient(recipientId);
  }
}
