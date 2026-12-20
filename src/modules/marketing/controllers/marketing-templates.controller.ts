import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { CloneMarketingTemplateDto } from '../dto/clone-marketing-template.dto';
import { CompileMarketingTemplateDto } from '../dto/compile-marketing-template.dto';
import { CreateMarketingTemplateDto } from '../dto/create-marketing-template.dto';
import { UpdateMarketingTemplateDto } from '../dto/update-marketing-template.dto';
import { MarketingTemplatesService } from '../services/marketing-templates.service';
import { CreateMarketingTestSendDto } from '../dto/create-marketing-test-send.dto';
import { MarketingTestSendsService } from '../services/marketing-test-sends.service';

@Controller('marketing/templates')
export class MarketingTemplatesController {
  constructor(
    private readonly templatesService: MarketingTemplatesService,
    private readonly testSendsService: MarketingTestSendsService,
  ) {}

  @Get()
  findAll() {
    return this.templatesService.findAll();
  }

  @Get('merge-tags')
  mergeTags() {
    return this.templatesService.mergeTags();
  }

  @Post()
  create(@Body() dto: CreateMarketingTemplateDto) {
    return this.templatesService.create(dto);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.templatesService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMarketingTemplateDto,
  ) {
    return this.templatesService.update(id, dto);
  }

  @Post(':id/clone')
  cloneToStore(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CloneMarketingTemplateDto,
  ) {
    return this.templatesService.cloneToStore(id, dto);
  }

  @Get(':id/stock-check')
  checkStock(@Param('id', ParseIntPipe) id: number) {
    return this.templatesService.checkStock(id);
  }

  @Post(':id/compile')
  async compile(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CompileMarketingTemplateDto,
  ) {
    return this.templatesService.compilePreview(id, dto);
  }

  @Post(':id/validate')
  validate(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CompileMarketingTemplateDto,
  ) {
    return this.templatesService.validateDraft(id, dto);
  }

  @Post(':id/publish')
  publish(@Param('id', ParseIntPipe) id: number) {
    return this.templatesService.publish(id);
  }

  @Post(':id/archive')
  archive(@Param('id', ParseIntPipe) id: number) {
    return this.templatesService.archive(id);
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.templatesService.remove(id);
  }

  @Get(':id/test-sends')
  testSendHistory(@Param('id', ParseIntPipe) id: number) {
    return this.testSendsService.history(id);
  }

  @Post(':id/test-send')
  testSend(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateMarketingTestSendDto,
    @Req() request: any,
  ) {
    return this.testSendsService.create(id, dto, request.user?.email || 'system');
  }
}
