import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { UpdateDomainWarmupDto } from '../dto/marketing-delivery.dto';
import { MarketingAnalyticsService } from '../services/marketing-analytics.service';
import { MarketingDeliveryService } from '../services/marketing-delivery.service';

@Controller('marketing')
export class MarketingDeliveryController {
  constructor(
    private readonly deliveryService: MarketingDeliveryService,
    private readonly analyticsService: MarketingAnalyticsService,
  ) {}

  @Get('warmup')
  listWarmup() {
    return this.deliveryService.listWarmupStates();
  }

  @Patch('warmup/:domainId')
  updateWarmup(
    @Param('domainId', ParseIntPipe) domainId: number,
    @Body() dto: UpdateDomainWarmupDto,
  ) {
    return this.deliveryService.updateWarmupState(domainId, dto);
  }

  @Get('analytics/opens-by-hour')
  opensByHour(@Query('domainId') domainId?: string) {
    return this.analyticsService.getOpensByHour(domainId ? Number(domainId) : undefined);
  }
}
