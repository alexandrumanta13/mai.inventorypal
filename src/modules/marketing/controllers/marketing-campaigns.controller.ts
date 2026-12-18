import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { CreateMarketingCampaignDto } from '../dto/create-marketing-campaign.dto';
import { MarketingAudienceFilterDto } from '../dto/marketing-audience-filter.dto';
import { MarketingCampaignsService } from '../services/marketing-campaigns.service';

@Controller('marketing/campaigns')
export class MarketingCampaignsController {
  constructor(private readonly campaignsService: MarketingCampaignsService) {}

  @Get()
  findAll() {
    return this.campaignsService.findAll();
  }

  @Post()
  create(@Body() dto: CreateMarketingCampaignDto, @Req() request: any) {
    return this.campaignsService.create(dto, request.user.email);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.campaignsService.findOne(id);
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
  ) {
    return this.campaignsService.snapshot(id, filter);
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
}
