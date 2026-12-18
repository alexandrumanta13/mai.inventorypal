import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { RecordMarketingConsentDto } from '../dto/record-marketing-consent.dto';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingConsentService } from '../services/marketing-consent.service';

@Controller('marketing/consent')
export class MarketingConsentController {
  constructor(private readonly consentService: MarketingConsentService) {}

  @Post('events')
  record(@Body() dto: RecordMarketingConsentDto, @Req() request: any) {
    return this.consentService.record(dto, request.user.email);
  }

  @Get('summary')
  summary() {
    return this.consentService.summary();
  }

  @Get()
  list(
    @Query('search') search?: string,
    @Query('state') state?: MarketingConsentState,
    @Query('shopDomain') shopDomain?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.consentService.list({ search, state, shopDomain, page, limit });
  }

  @Get(':emailId')
  current(
    @Param('emailId', ParseIntPipe) emailId: number,
    @Query('shopDomain') shopDomain?: string,
  ) {
    return this.consentService.current(emailId, shopDomain);
  }

  @Get(':emailId/history')
  history(
    @Param('emailId', ParseIntPipe) emailId: number,
    @Query('shopDomain') shopDomain?: string,
  ) {
    return this.consentService.history(emailId, shopDomain);
  }
}
