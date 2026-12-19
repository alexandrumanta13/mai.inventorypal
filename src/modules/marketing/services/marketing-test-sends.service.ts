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
import { google } from 'googleapis';
import { Repository } from 'typeorm';
import {
  createMailPalGmailAuth,
  resolveMailPalGmailMailbox,
} from '../../gmail/services/gmail-mailbox-config';
import { CreateMarketingTestSendDto } from '../dto/create-marketing-test-send.dto';
import {
  MarketingTestSend,
  MarketingTestSendStatus,
} from '../entities/marketing-test-send.entity';
import {
  MARKETING_TEST_PROVIDER,
  MarketingTestProvider,
} from '../providers/marketing-test-provider';
import { getBrandKitByDomainId } from './marketing-brand-kits';
import { MarketingTemplateContentService } from './marketing-template-content.service';
import { MarketingTemplatesService } from './marketing-templates.service';

const INTERNAL_TEST_DOMAINS = new Set([
  'fabricadeasternuturi.ro',
  'fabrica-pucioasa.ro',
  'asternuturi-pucioasa.ro',
  'depozituldeasternuturi.ro',
  'inventorypal.ro',
]);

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
    const recipientDomain = recipient.split('@')[1] || '';
    const isInternalAddress =
      (requester && recipient === requester) || INTERNAL_TEST_DOMAINS.has(recipientDomain);
    const recipientAllowed = allowlist.length
      ? allowlist.includes(recipient) || isInternalAddress
      : isInternalAddress;

    if (!recipientAllowed) {
      await this.storeBlocked(template, recipient, requester, dto.sampleData, 'recipient_not_allowlisted');
      throw new ForbiddenException(
        'Testul poate fi trimis doar pe adresa operatorului logat sau pe adresele interne ale magazinelor.',
      );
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

    const domainId = Number(template.domainId || 1);
    const renderedSubject = this.contentService.render(template.subject, dto.sampleData, domainId);
    const renderedMjml = this.contentService.render(template.mjmlSource, dto.sampleData, domainId);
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
      const result = dto.deliverViaGmail
        ? await this.sendViaInternalGmail(template, recipient, renderedSubject, compiled.html)
        : await this.provider.send({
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

  private async sendViaInternalGmail(
    template: { domainId?: number | null },
    recipient: string,
    renderedSubject: string,
    compiledHtml: string,
  ): Promise<{
    status: 'sent';
    provider: string;
    providerMessageId: string | null;
    metadata: Record<string, unknown>;
  }> {
    const kit = getBrandKitByDomainId(Number(template.domainId || 1));
    const mailbox =
      resolveMailPalGmailMailbox(kit.replyToEmail)
      || resolveMailPalGmailMailbox(null);
    if (!mailbox) {
      throw new ServiceUnavailableException(
        'Nicio căsuță Google Workspace nu este configurată pentru trimiterea emailului de test.',
      );
    }

    const auth = createMailPalGmailAuth({
      ...mailbox,
      scopes: mailbox.scopes?.length
        ? Array.from(new Set([...mailbox.scopes, 'https://www.googleapis.com/auth/gmail.send']))
        : undefined,
    });
    const gmail = google.gmail({ version: 'v1', auth });
    const subjectHeader = `=?UTF-8?B?${Buffer.from(`[TEST] ${renderedSubject}`, 'utf8').toString('base64')}?=`;
    const fromNameHeader = `=?UTF-8?B?${Buffer.from(`${kit.shopName} (Test)`, 'utf8').toString('base64')}?=`;
    const htmlBase64 = Buffer.from(compiledHtml, 'utf8')
      .toString('base64')
      .replace(/(.{76})/g, '$1\r\n');
    const mime = [
      `From: ${fromNameHeader} <${mailbox.email}>`,
      `To: <${recipient}>`,
      `Subject: ${subjectHeader}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      htmlBase64,
    ].join('\r\n');
    const raw = Buffer.from(mime, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    try {
      const response = await gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw },
      });
      return {
        status: 'sent',
        provider: 'gmail-internal-test',
        providerMessageId: response.data.id || null,
        metadata: {
          delivered: true,
          senderMailbox: mailbox.email,
        },
      };
    } catch (err: any) {
      throw new ServiceUnavailableException(
        `Trimiterea prin Google Workspace (${mailbox.email}) a eșuat: ${err?.message || 'verifică permisiunea gmail.send în Google Admin DWD'}.`,
      );
    }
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
