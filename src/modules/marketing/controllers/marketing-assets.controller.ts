import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import { Public } from '@modules/auth/decorators/public.decorator';
import { CreateMarketingAssetDto } from '../dto/create-marketing-asset.dto';
import { UploadMarketingAssetDto } from '../dto/upload-marketing-asset.dto';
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

  @Post('upload')
  upload(@Body() dto: UploadMarketingAssetDto) {
    return this.assetsService.upload(dto);
  }

  @Public()
  @Get('files/:filename')
  serveFile(@Param('filename') filename: string, @Res() reply: any) {
    const { buffer, mimeType } = this.assetsService.readUploadedFile(filename);
    return reply
      .header('Content-Type', mimeType)
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .send(buffer);
  }
}
