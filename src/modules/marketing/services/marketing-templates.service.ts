import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import mjml2html = require('mjml');
import { CreateMarketingTemplateDto } from '../dto/create-marketing-template.dto';
import { CompileMarketingTemplateDto } from '../dto/compile-marketing-template.dto';
import { UpdateMarketingTemplateDto } from '../dto/update-marketing-template.dto';
import {
  MarketingTemplate,
  MarketingTemplateStatus,
} from '../entities/marketing-template.entity';
import { MarketingTemplateVersion } from '../entities/marketing-template-version.entity';
import { MarketingTemplateContentService } from './marketing-template-content.service';

const DEFAULT_MJML = `<mjml>
  <mj-head>
    <mj-title>MailPal campaign</mj-title>
    <mj-preview>Preview text</mj-preview>
    <mj-attributes>
      <mj-all font-family="Arial, sans-serif" />
      <mj-text color="#17233a" font-size="16px" line-height="24px" />
      <mj-button background-color="#0f8278" color="#ffffff" border-radius="4px" />
    </mj-attributes>
  </mj-head>
  <mj-body background-color="#eef3f5">
    <mj-section background-color="#ffffff" padding="32px 24px">
      <mj-column>
        <mj-text font-size="26px" font-weight="700">Salut, {{first_name}}</mj-text>
        <mj-text>Construiește aici conținutul campaniei.</mj-text>
        <mj-button href="https://example.com">Vezi oferta</mj-button>
      </mj-column>
    </mj-section>
    <mj-section padding="20px 24px">
      <mj-column>
        <mj-text align="center" color="#66758d" font-size="12px">
          Nu mai dorești aceste mesaje? <a href="{{unsubscribe_url}}">Dezabonare</a>
        </mj-text>
      </mj-column>
    </mj-section>
  </mj-body>
</mjml>`;

@Injectable()
export class MarketingTemplatesService {
  constructor(
    @InjectRepository(MarketingTemplate)
    private readonly templateRepository: Repository<MarketingTemplate>,
    @InjectRepository(MarketingTemplateVersion)
    private readonly versionRepository: Repository<MarketingTemplateVersion>,
    private readonly dataSource: DataSource,
    private readonly contentService: MarketingTemplateContentService,
  ) {}

  mergeTags() {
    return this.contentService.catalog();
  }

  async findAll(): Promise<MarketingTemplate[]> {
    return this.templateRepository.find({
      order: { updatedAt: 'DESC' },
    });
  }

  async findOne(id: number): Promise<MarketingTemplate> {
    const template = await this.templateRepository.findOne({
      where: { id },
      relations: ['versions'],
      order: { versions: { version: 'DESC' } },
    });

    if (!template) {
      throw new NotFoundException(`Marketing template ${id} not found`);
    }

    return template;
  }

  async create(dto: CreateMarketingTemplateDto): Promise<MarketingTemplate> {
    const mjmlSource = dto.mjmlSource?.trim() || DEFAULT_MJML;
    const compiled = await this.compile(mjmlSource);
    const template = this.templateRepository.create({
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      subject: dto.subject?.trim() || '',
      preheader: dto.preheader?.trim() || '',
      builderProject: dto.builderProject || null,
      variablesSchema: dto.variablesSchema || this.contentService.schemaFor({
        subject: dto.subject || '',
        preheader: dto.preheader || '',
        mjmlSource,
      }),
      mjmlSource,
      compiledHtml: compiled.html,
      status: MarketingTemplateStatus.DRAFT,
    });

    return this.templateRepository.save(template);
  }

  async update(id: number, dto: UpdateMarketingTemplateDto): Promise<MarketingTemplate> {
    await this.dataSource.transaction(async (manager) => {
      const templateRepository = manager.getRepository(MarketingTemplate);
      const template = await templateRepository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });

      if (!template) {
        throw new NotFoundException(`Marketing template ${id} not found`);
      }
      if (dto.revision !== undefined && dto.revision !== template.revision) {
        throw new ConflictException({
          message: 'Template changed in another session.',
          currentRevision: template.revision,
        });
      }

      if (dto.name !== undefined) template.name = dto.name.trim();
      if (dto.description !== undefined) {
        template.description = dto.description.trim() || null;
      }
      if (dto.subject !== undefined) template.subject = dto.subject.trim();
      if (dto.preheader !== undefined) template.preheader = dto.preheader.trim();
      if (dto.builderProject !== undefined) template.builderProject = dto.builderProject;
      if (dto.variablesSchema !== undefined) template.variablesSchema = dto.variablesSchema;
      if (dto.mjmlSource !== undefined) {
        const compiled = await this.compile(dto.mjmlSource);
        template.mjmlSource = dto.mjmlSource;
        template.compiledHtml = compiled.html;
      }

      if (
        dto.subject !== undefined
        || dto.preheader !== undefined
        || dto.mjmlSource !== undefined
      ) {
        template.variablesSchema = this.contentService.schemaFor({
          subject: template.subject,
          preheader: template.preheader,
          mjmlSource: template.mjmlSource,
        });
      }

      template.revision += 1;
      await templateRepository.save(template);
    });

    return this.findOne(id);
  }

  async compile(mjmlSource: string): Promise<{ html: string; errors: unknown[] }> {
    try {
      const result = await mjml2html(mjmlSource, {
        validationLevel: 'strict',
      });

      return {
        html: result.html,
        errors: result.errors || [],
      };
    } catch (error: any) {
      const messages = error?.getMessages?.()
        || error?.errors?.map((item: any) => item.formattedMessage || item.message)
        || [error?.message || 'Invalid MJML source.'];
      throw new BadRequestException({
        message: 'MJML validation failed.',
        errors: messages,
      });
    }
  }

  async compilePreview(id: number, dto: CompileMarketingTemplateDto) {
    const template = await this.findOne(id);
    const subject = dto.subject ?? template.subject;
    const preheader = dto.preheader ?? template.preheader;
    const validation = this.contentService.validate({
      subject,
      preheader,
      mjmlSource: dto.mjmlSource,
    });
    const renderedMjml = this.contentService.render(dto.mjmlSource, dto.sampleData);
    const compiled = await this.compile(renderedMjml);

    return {
      ...compiled,
      validation,
      renderedSubject: this.contentService.render(subject, dto.sampleData),
      renderedPreheader: this.contentService.render(preheader, dto.sampleData),
    };
  }

  async validateDraft(id: number, dto: CompileMarketingTemplateDto) {
    const template = await this.findOne(id);
    return this.contentService.validate({
      subject: dto.subject ?? template.subject,
      preheader: dto.preheader ?? template.preheader,
      mjmlSource: dto.mjmlSource,
    });
  }

  async publish(id: number): Promise<MarketingTemplateVersion> {
    return this.dataSource.transaction(async (manager) => {
      const templateRepository = manager.getRepository(MarketingTemplate);
      const versionRepository = manager.getRepository(MarketingTemplateVersion);
      const lockedTemplate = await templateRepository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });

      if (!lockedTemplate) {
        throw new NotFoundException(`Marketing template ${id} not found`);
      }

      const validation = this.contentService.validate({
        subject: lockedTemplate.subject,
        preheader: lockedTemplate.preheader,
        mjmlSource: lockedTemplate.mjmlSource,
      });
      if (!validation.valid) {
        throw new BadRequestException({
          message: 'Template has blocking content issues.',
          validation,
        });
      }

      const compiled = await this.compile(lockedTemplate.mjmlSource);

      const version = lockedTemplate.currentVersion + 1;
      const checksum = createHash('sha256')
        .update(JSON.stringify({
          subject: lockedTemplate.subject,
          preheader: lockedTemplate.preheader,
          mjmlSource: lockedTemplate.mjmlSource,
          compiledHtml: compiled.html,
        }))
        .digest('hex');

      const published = versionRepository.create({
        templateId: lockedTemplate.id,
        version,
        subject: lockedTemplate.subject,
        preheader: lockedTemplate.preheader,
        builderProject: lockedTemplate.builderProject,
        mjmlSource: lockedTemplate.mjmlSource,
        compiledHtml: compiled.html,
        plainText: lockedTemplate.plainText,
        variablesSchema: lockedTemplate.variablesSchema,
        checksum,
      });

      lockedTemplate.currentVersion = version;
      lockedTemplate.status = MarketingTemplateStatus.ACTIVE;
      lockedTemplate.compiledHtml = compiled.html;
      lockedTemplate.variablesSchema = this.contentService.schemaFor({
        subject: lockedTemplate.subject,
        preheader: lockedTemplate.preheader,
        mjmlSource: lockedTemplate.mjmlSource,
      });
      await templateRepository.save(lockedTemplate);

      return versionRepository.save(published);
    });
  }
}
