import { Body, Controller, Get, Post } from '@nestjs/common';
import { CreateMarketingAssetDto } from '../dto/create-marketing-asset.dto';
import { MarketingAssetsService } from '../services/marketing-assets.service';

@Controller('marketing/assets')
export class MarketingAssetsController {
  constructor(private readonly assetsService: MarketingAssetsService) {}

  @Get()
  findAll() {
    return this.assetsService.findAll();
  }

  @Post()
  create(@Body() dto: CreateMarketingAssetDto) {
    return this.assetsService.create(dto);
  }
}
