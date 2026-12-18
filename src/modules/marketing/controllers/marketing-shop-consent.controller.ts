import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { Public } from '@modules/auth/decorators/public.decorator';
import { RecordMarketingConsentDto } from '../dto/record-marketing-consent.dto';
import { MarketingShopConsentService } from '../services/marketing-shop-consent.service';

@Controller('marketing/consent')
export class MarketingShopConsentController {
  constructor(private readonly shopConsentService: MarketingShopConsentService) {}

  @Public()
  @Post('shop-events')
  @HttpCode(202)
  receive(
    @Headers('x-mailpal-shop') shopDomain: string,
    @Headers('x-mailpal-timestamp') timestamp: string,
    @Headers('x-mailpal-nonce') nonce: string,
    @Headers('x-mailpal-signature') signature: string,
    @Req() request: RawBodyRequest<FastifyRequest>,
    @Body() dto: RecordMarketingConsentDto,
  ) {
    return this.shopConsentService.receive({
      shopDomain,
      timestamp,
      nonce,
      signature,
      rawBody: request.rawBody,
      dto,
    });
  }
}
