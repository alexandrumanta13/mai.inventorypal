import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { Public } from '@modules/auth/decorators/public.decorator';
import {
  MarketingTrackingService,
  TRANSPARENT_1X1_GIF,
} from '../services/marketing-tracking.service';

@Controller('marketing/track')
export class MarketingTrackingController {
  constructor(private readonly trackingService: MarketingTrackingService) {}

  @Public()
  @Get('open/:tokenFile')
  async trackOpen(
    @Param('tokenFile') tokenFile: string,
    @Req() request: any,
    @Res() reply: any,
  ) {
    try {
      await this.trackingService.recordOpen(tokenFile, {
        ip: request.ip,
        userAgent: request.headers?.['user-agent'],
      });
    } catch {
      // Never break email image rendering even if a malformed client strips token characters
    }

    return reply
      .header('Content-Type', 'image/gif')
      .header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
      .header('Pragma', 'no-cache')
      .send(TRANSPARENT_1X1_GIF);
  }

  @Public()
  @Get('click/:token')
  async trackClick(
    @Param('token') token: string,
    @Req() request: any,
    @Res() reply: any,
  ) {
    const targetUrl = await this.trackingService.recordClickAndGetTarget(token, {
      ip: request.ip,
      userAgent: request.headers?.['user-agent'],
    });
    return reply.status(302).redirect(targetUrl);
  }
}
