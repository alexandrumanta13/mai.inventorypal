import { Controller, Get, Query } from '@nestjs/common';
import { MarketingRecoveryAttributionStatus } from '../entities/marketing-customer-recovery-event.entity';
import { MarketingCustomerRecoveryService } from '../services/marketing-customer-recovery.service';

@Controller('marketing/customer-recoveries')
export class MarketingCustomerRecoveryController {
  constructor(private readonly recoveryService: MarketingCustomerRecoveryService) {}

  @Get()
  list(
    @Query('search') search?: string,
    @Query('shopDomain') shopDomain?: string,
    @Query('attributionStatus') attributionStatus?: MarketingRecoveryAttributionStatus,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.recoveryService.list({
      search,
      shopDomain,
      attributionStatus,
      page,
      limit,
    });
  }

  @Get('summary')
  summary() {
    return this.recoveryService.summary();
  }
}
