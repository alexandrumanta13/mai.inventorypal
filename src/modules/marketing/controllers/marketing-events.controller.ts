import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseEnumPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Public } from '@modules/auth/decorators/public.decorator';
import { IngestMarketingEventDto } from '../dto/ingest-marketing-event.dto';
import {
  MarketingEventProvider,
  MarketingEventType,
} from '../entities/marketing-event.entity';
import { MarketingEventsService } from '../services/marketing-events.service';
import { SesSnsWebhookService } from '../services/ses-sns-webhook.service';
import { SnsEnvelope } from '../services/sns-signature-verifier.service';

@Controller('marketing/events')
export class MarketingEventsController {
  constructor(
    private readonly eventsService: MarketingEventsService,
    private readonly sesSnsWebhookService: SesSnsWebhookService,
  ) {}

  @Get()
  list(
    @Query('eventType') eventType?: MarketingEventType,
    @Query('provider') provider?: MarketingEventProvider,
    @Query('campaignId') campaignId?: number,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.eventsService.list({ eventType, provider, campaignId, page, limit });
  }

  @Get('summary')
  summary() {
    return this.eventsService.summary();
  }

  @Post('ingest')
  ingest(@Body() dto: IngestMarketingEventDto) {
    return this.eventsService.ingest(dto);
  }

  @Public()
  @HttpCode(200)
  @Post('webhook/:provider')
  webhook(
    @Param('provider', new ParseEnumPipe(MarketingEventProvider)) provider: MarketingEventProvider,
    @Body() dto: IngestMarketingEventDto,
    @Headers('x-marketing-event-secret') secret?: string,
  ) {
    this.eventsService.verifyWebhookSecret(secret);
    if (provider === MarketingEventProvider.SES) {
      throw new BadRequestException('Amazon SES events must use the signed /marketing/events/ses-sns endpoint.');
    }
    if (dto.provider !== provider) {
      throw new BadRequestException('Webhook provider path and payload do not match.');
    }
    return this.eventsService.ingest(dto);
  }

  @Public()
  @HttpCode(200)
  @Post('ses-sns')
  sesSns(@Body() envelope: SnsEnvelope) {
    return this.sesSnsWebhookService.handle(envelope);
  }
}
