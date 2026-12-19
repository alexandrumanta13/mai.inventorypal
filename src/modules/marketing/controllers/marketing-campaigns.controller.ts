import {
  Body,
  Controller,
  Get,
  Optional,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { CreateMarketingCampaignDto } from '../dto/create-marketing-campaign.dto';
import { MarketingAudienceFilterDto } from '../dto/marketing-audience-filter.dto';
import {
  ProcessCampaignBatchDto,
  ScheduleMarketingCampaignDto,
} from '../dto/marketing-delivery.dto';
import { UpdateMarketingCampaignDto } from '../dto/update-marketing-campaign.dto';
import { MarketingAnalyticsService } from '../services/marketing-analytics.service';
import { MarketingCampaignsService } from '../services/marketing-campaigns.service';
import { MarketingDeliveryService } from '../services/marketing-delivery.service';

@Controller('marketing/campaigns')
export class MarketingCampaignsController {
  constructor(
    private readonly campaignsService: MarketingCampaignsService,
    @Optional()
    private readonly deliveryService?: MarketingDeliveryService,
    @Optional()
    private readonly analyticsService?: MarketingAnalyticsService,
  ) {}

  @Get()
  findAll() {
    return this.campaignsService.findAll();
  }

  @Post()
  create(@Body() dto: CreateMarketingCampaignDto, @Req() request: any) {
    return this.campaignsService.create(dto, request.user?.email || 'system');
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.campaignsService.findOne(id);
  }

  @Patch(':id')
  updateDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMarketingCampaignDto,
    @Req() request: any,
  ) {
    return this.campaignsService.updateDraft(id, dto, request.user?.email || 'system');
  }

  @Post(':id/audience/preview')
  preview(
    @Param('id', ParseIntPipe) id: number,
    @Body() filter: MarketingAudienceFilterDto,
  ) {
    return this.campaignsService.preview(id, filter);
  }

  @Post(':id/audience/snapshot')
  snapshot(
    @Param('id', ParseIntPipe) id: number,
    @Body() filter: MarketingAudienceFilterDto,
    @Req() request: any,
  ) {
    return this.campaignsService.snapshot(id, filter, request.user?.email || 'system');
  }

  @Get(':id/recipients')
  recipients(
    @Param('id', ParseIntPipe) id: number,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.campaignsService.recipients(id, Number(page || 1), Number(limit || 50));
  }

  @Post(':id/dry-run')
  dryRun(@Param('id', ParseIntPipe) id: number) {
    return this.campaignsService.dryRun(id);
  }

  @Get(':id/results')
  results(@Param('id', ParseIntPipe) id: number) {
    return this.analyticsService!.getCampaignResults(id);
  }

  @Post(':id/schedule')
  schedule(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ScheduleMarketingCampaignDto,
  ) {
    return this.deliveryService!.scheduleCampaign(id, dto);
  }

  @Post(':id/pause')
  pause(@Param('id', ParseIntPipe) id: number) {
    return this.deliveryService!.pauseCampaign(id);
  }

  @Post(':id/cancel')
  cancel(@Param('id', ParseIntPipe) id: number) {
    return this.deliveryService!.cancelCampaign(id);
  }

  @Post(':id/process-batch')
  processBatch(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ProcessCampaignBatchDto,
  ) {
    return this.deliveryService!.processNextBatch(id, dto);
  }
}
