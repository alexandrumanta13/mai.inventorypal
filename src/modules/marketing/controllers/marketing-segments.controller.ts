import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  CreateMarketingSegmentDto,
  PreviewMarketingSegmentDto,
  SplitMarketingSegmentDto,
  UpdateMarketingSegmentDto,
} from '../dto/marketing-segment.dto';
import { MarketingSegmentsService } from '../services/marketing-segments.service';

@Controller('marketing/segments')
export class MarketingSegmentsController {
  constructor(private readonly segmentsService: MarketingSegmentsService) {}

  @Get()
  findAll(@Query('domainId') domainId?: string) {
    return this.segmentsService.findAll(domainId ? Number(domainId) : undefined);
  }

  @Get('traceability')
  traceability(@Query('domainId') domainId?: string) {
    return this.segmentsService.getTraceability(domainId ? Number(domainId) : undefined);
  }

  @Post('preview')
  preview(@Body() dto: PreviewMarketingSegmentDto) {
    return this.segmentsService.previewRules(dto);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.segmentsService.findOne(id);
  }

  @Post()
  create(@Body() dto: CreateMarketingSegmentDto, @Req() request: any) {
    return this.segmentsService.create(dto, request.user?.email || 'system');
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMarketingSegmentDto,
  ) {
    return this.segmentsService.update(id, dto);
  }

  @Post(':id/lock')
  lock(@Param('id', ParseIntPipe) id: number) {
    return this.segmentsService.lock(id);
  }

  @Post(':id/unlock')
  unlock(@Param('id', ParseIntPipe) id: number) {
    return this.segmentsService.unlock(id);
  }

  @Post(':id/recount')
  recount(@Param('id', ParseIntPipe) id: number) {
    return this.segmentsService.recount(id);
  }

  @Post(':id/split')
  split(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SplitMarketingSegmentDto,
    @Req() request: any,
  ) {
    return this.segmentsService.split(id, dto, request.user?.email || 'system');
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.segmentsService.remove(id);
  }
}
