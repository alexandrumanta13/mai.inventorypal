import { createHash } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateMarketingTestSendDto } from '../dto/create-marketing-test-send.dto';
import {
  MarketingTestSend,
  MarketingTestSendStatus,
} from '../entities/marketing-test-send.entity';
import {
  MARKETING_TEST_PROVIDER,
  MarketingTestProvider,
} from '../providers/marketing-test-provider';
import { MarketingTemplateContentService } from './marketing-template-content.service';
import { MarketingTemplatesService } from './marketing-templates.service';

@Injectable()
export class MarketingTestSendsService {
  constructor(
    @InjectRepository(MarketingTestSend)
    private readonly testSendRepository: Repository<MarketingTestSend>,
    private readonly configService: ConfigService,
    private readonly templatesService: MarketingTemplatesService,
    private readonly contentService: MarketingTemplateContentService,
    @Inject(MARKETING_TEST_PROVIDER)
    private readonly provider: MarketingTestProvider,
  ) {}

  history(templateId: number): Promise<MarketingTestSend[]> {
    return this.testSendRepository.find({
      where: { templateId },
      order: { createdAt: 'DESC' },
      take: 25,
    });
  }

  async create(
    templateId: number,
    dto: CreateMarketingTestSendDto,
    requestedBy: string,
  ): Promise<MarketingTestSend> {
    const template = await this.templatesService.findOne(templateId);
    const recipient = dto.recipient.trim().toLowerCase();
    const requester = requestedBy.trim().toLowerCase();
    const allowlist = this.getAllowlist();
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    const recipientAllowed = allowlist.length
      ? allowlist.includes(recipient)
      : nodeEnv !== 'production' && recipient === requester;

    if (!allowlist.length && nodeEnv === 'production') {
      await this.storeBlocked(template, recipient, requester, dto.sampleData, 'allowlist_not_configured');
      throw new ServiceUnavailableException(
        'Marketing test sends require MARKETING_TEST_RECIPIENT_ALLOWLIST in production.',
      );
    }
    if (!recipientAllowed) {
      await this.storeBlocked(template, recipient, requester, dto.sampleData, 'recipient_not_allowlisted');
      throw new ForbiddenException('Recipient is not in the marketing test allowlist.');
    }

    const validation = this.contentService.validate({
      subject: template.subject,
      preheader: template.preheader,
      mjmlSource: template.mjmlSource,
    });
    if (!validation.valid) {
      await this.storeBlocked(
        template,
        recipient,
        requester,
        dto.sampleData,
        'content_validation_failed',
        { validation },
      );
      throw new BadRequestException({
        message: 'Template has blocking content issues.',
        validation,
      });
    }

    const renderedSubject = this.contentService.render(template.subject, dto.sampleData);
    const renderedMjml = this.contentService.render(template.mjmlSource, dto.sampleData);
    const compiled = await this.templatesService.compile(renderedMjml);
    const contentChecksum = createHash('sha256')
      .update(JSON.stringify({ recipient, renderedSubject, html: compiled.html }))
      .digest('hex');
    const pending = await this.testSendRepository.save(this.testSendRepository.create({
      templateId: template.id,
      templateRevision: template.revision,
      templateVersion: template.currentVersion || null,
      recipient,
      requestedBy: requester,
      provider: 'noop',
      status: MarketingTestSendStatus.PENDING,
      renderedSubject,
      contentChecksum,
      sampleData: dto.sampleData || null,
    }));

    try {
      const result = await this.provider.send({
        recipient,
        subject: renderedSubject,
        html: compiled.html,
        idempotencyKey: `marketing-test:${pending.id}:${contentChecksum}`,
      });
      pending.provider = result.provider;
      pending.providerMessageId = result.providerMessageId;
      pending.status = result.status === 'sent'
        ? MarketingTestSendStatus.SENT
        : MarketingTestSendStatus.SIMULATED;
      pending.metadata = result.metadata || null;
      pending.completedAt = new Date();
      return this.testSendRepository.save(pending);
    } catch (error: any) {
      pending.status = MarketingTestSendStatus.FAILED;
      pending.errorMessage = error?.message || 'Test provider failed.';
      pending.completedAt = new Date();
      await this.testSendRepository.save(pending);
      throw error;
    }
  }

  private getAllowlist(): string[] {
    const configured = this.configService.get<string>('MARKETING_TEST_RECIPIENT_ALLOWLIST', '');
    return configured
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
  }

  private async storeBlocked(
    template: any,
    recipient: string,
    requestedBy: string,
    sampleData: Record<string, unknown> | undefined,
    reason: string,
    metadata: Record<string, unknown> | null = null,
  ): Promise<void> {
    await this.testSendRepository.save(this.testSendRepository.create({
      templateId: template.id,
      templateRevision: template.revision,
      templateVersion: template.currentVersion || null,
      recipient,
      requestedBy,
      provider: 'noop',
      status: MarketingTestSendStatus.BLOCKED,
      renderedSubject: this.contentService.render(template.subject, sampleData),
      sampleData: sampleData || null,
      metadata,
      errorMessage: reason,
      completedAt: new Date(),
    }));
  }
}
