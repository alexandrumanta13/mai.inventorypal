import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import mjml2html = require('mjml');
import { CloneMarketingTemplateDto } from '../dto/clone-marketing-template.dto';
import { CreateMarketingTemplateDto } from '../dto/create-marketing-template.dto';
import { CompileMarketingTemplateDto } from '../dto/compile-marketing-template.dto';
import { UpdateMarketingTemplateDto } from '../dto/update-marketing-template.dto';
import {
  MarketingTemplate,
  MarketingTemplateStatus,
} from '../entities/marketing-template.entity';
import { MarketingTemplateVersion } from '../entities/marketing-template-version.entity';
import { getBrandKitByDomainId } from './marketing-brand-kits';
import { MarketingCatalogService, SuppliKitCatalogProduct } from './marketing-catalog.service';
import {
  compileStudioDocumentToMjml,
  createStarterStudioDocument,
  extractProductSkusFromStudioDoc,
  GMAIL_CLIP_LIMIT_BYTES,
  GMAIL_CLIP_WARNING_BYTES,
  isStudioDocument,
  retargetStudioDocToStore,
  StudioDocument,
} from './marketing-studio-compiler';
import { MarketingTemplateContentService } from './marketing-template-content.service';

@Injectable()
export class MarketingTemplatesService {
  constructor(
    @InjectRepository(MarketingTemplate)
    private readonly templateRepository: Repository<MarketingTemplate>,
    @InjectRepository(MarketingTemplateVersion)
    private readonly versionRepository: Repository<MarketingTemplateVersion>,
    private readonly dataSource: DataSource,
    private readonly contentService: MarketingTemplateContentService,
    @Optional()
    private readonly catalogService?: MarketingCatalogService,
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
    const domainId = dto.domainId ? Number(dto.domainId) : 1;
    const kit = this.catalogService
      ? await this.catalogService.resolveBrandKit(domainId)
      : getBrandKitByDomainId(domainId);

    let builderProject: Record<string, unknown> | null = dto.builderProject || null;
    let mjmlSource = dto.mjmlSource?.trim() || '';

    if (!mjmlSource && !builderProject) {
      const starterDoc = createStarterStudioDocument(kit, dto.name);
      builderProject = starterDoc as unknown as Record<string, unknown>;
      mjmlSource = compileStudioDocumentToMjml(starterDoc, kit, {
        title: dto.subject || dto.name,
        preheader: dto.preheader || kit.announcementText,
      });
    } else if (!mjmlSource && isStudioDocument(builderProject)) {
      mjmlSource = compileStudioDocumentToMjml(builderProject, kit, {
        title: dto.subject || dto.name,
        preheader: dto.preheader || kit.announcementText,
      });
    }

    const compiled = await this.compile(mjmlSource);
    const subject = dto.subject?.trim() || '';
    const preheader = dto.preheader !== undefined ? dto.preheader.trim() : kit.announcementText;

    const template = this.templateRepository.create({
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      domainId: kit.domainId,
      subject,
      preheader,
      builderProject,
      variablesSchema: dto.variablesSchema || this.contentService.schemaFor({
        subject,
        preheader,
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
      if (dto.domainId !== undefined) {
        template.domainId = dto.domainId ? Number(dto.domainId) : null;
      }
      if (dto.subject !== undefined) template.subject = dto.subject.trim();
      if (dto.preheader !== undefined) template.preheader = dto.preheader.trim();
      if (dto.builderProject !== undefined) template.builderProject = dto.builderProject;
      if (dto.variablesSchema !== undefined) template.variablesSchema = dto.variablesSchema;

      let nextMjml = dto.mjmlSource;
      if (nextMjml === undefined && isStudioDocument(dto.builderProject)) {
        const kit = getBrandKitByDomainId(template.domainId || dto.builderProject.domainId);
        nextMjml = compileStudioDocumentToMjml(dto.builderProject, kit, {
          title: template.subject || template.name,
          preheader: template.preheader || kit.announcementText,
        });
      }

      if (nextMjml !== undefined) {
        const compiled = await this.compile(nextMjml);
        template.mjmlSource = nextMjml;
        template.compiledHtml = compiled.html;
      }

      if (
        dto.subject !== undefined
        || dto.preheader !== undefined
        || nextMjml !== undefined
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

  async cloneToStore(id: number, dto: CloneMarketingTemplateDto): Promise<MarketingTemplate> {
    const source = await this.findOne(id);
    const targetKit = this.catalogService
      ? await this.catalogService.resolveBrandKit(dto.targetDomainId)
      : getBrandKitByDomainId(dto.targetDomainId);
    const clonedName = (dto.name?.trim() || `${source.name} — ${targetKit.shopName}`).slice(0, 180);

    let builderProject: Record<string, unknown> | null = source.builderProject
      ? JSON.parse(JSON.stringify(source.builderProject))
      : null;
    let mjmlSource = source.mjmlSource;

    if (isStudioDocument(builderProject)) {
      const skus = extractProductSkusFromStudioDoc(builderProject);
      const productsBySku = new Map<string, SuppliKitCatalogProduct>();
      if (skus.length > 0 && this.catalogService) {
        const catalogRes = await this.catalogService.searchProducts({
          domainId: targetKit.domainId,
          shopDomain: targetKit.shopDomain,
          skus,
          inStockOnly: false,
          limit: Math.max(24, skus.length),
        });
        for (const prod of catalogRes.data) {
          productsBySku.set(prod.sku, prod);
        }
      }

      const retargetedDoc: StudioDocument = retargetStudioDocToStore(
        builderProject,
        targetKit,
        productsBySku,
        clonedName,
      );
      builderProject = retargetedDoc as unknown as Record<string, unknown>;
      mjmlSource = compileStudioDocumentToMjml(retargetedDoc, targetKit, {
        title: source.subject || clonedName,
        preheader: source.preheader || targetKit.announcementText,
      });
    }

    const compiled = await this.compile(mjmlSource);
    const created = await this.templateRepository.save(
      this.templateRepository.create({
        name: clonedName,
        description: source.description,
        domainId: targetKit.domainId,
        subject: source.subject,
        preheader: source.preheader,
        builderProject,
        mjmlSource,
        compiledHtml: compiled.html,
        variablesSchema: this.contentService.schemaFor({
          subject: source.subject,
          preheader: source.preheader,
          mjmlSource,
        }),
        status: MarketingTemplateStatus.DRAFT,
      }),
    );

    return this.findOne(created.id);
  }

  async checkStock(id: number) {
    const template = await this.findOne(id);
    const skus = extractProductSkusFromStudioDoc(template.builderProject);
    const kit = this.catalogService
      ? await this.catalogService.resolveBrandKit(template.domainId)
      : getBrandKitByDomainId(template.domainId);

    if (!skus.length || !this.catalogService) {
      return {
        checkedSkus: skus.length,
        allInStock: true,
        outOfStock: [] as Array<{ sku: string; title: string; stock: number }>,
        lowStock: [] as Array<{ sku: string; title: string; stock: number }>,
        products: [] as SuppliKitCatalogProduct[],
      };
    }

    const result = await this.catalogService.searchProducts({
      domainId: kit.domainId,
      shopDomain: kit.shopDomain,
      skus,
      inStockOnly: false,
      limit: Math.max(24, skus.length),
    });

    const bySku = new Map(result.data.map((p) => [p.sku, p]));
    const outOfStock: Array<{ sku: string; title: string; stock: number }> = [];
    const lowStock: Array<{ sku: string; title: string; stock: number }> = [];

    for (const sku of skus) {
      const live = bySku.get(sku);
      if (!live || !live.inStock || live.stock <= 0) {
        outOfStock.push({
          sku,
          title: live?.title || sku,
          stock: live?.stock ?? 0,
        });
      } else if (live.stock <= 5) {
        lowStock.push({
          sku,
          title: live.title,
          stock: live.stock,
        });
      }
    }

    return {
      checkedSkus: skus.length,
      allInStock: outOfStock.length === 0,
      outOfStock,
      lowStock,
      products: result.data,
    };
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
    const renderedMjml = this.contentService.render(
      dto.mjmlSource,
      dto.sampleData,
      template.domainId,
    );
    const compiled = await this.compile(renderedMjml);
    const htmlBytes = Buffer.byteLength(compiled.html, 'utf8');
    const gmailClippingStatus: 'safe' | 'warning' | 'clipped' =
      htmlBytes >= GMAIL_CLIP_LIMIT_BYTES
        ? 'clipped'
        : htmlBytes >= GMAIL_CLIP_WARNING_BYTES
          ? 'warning'
          : 'safe';

    const validation = this.contentService.validate({
      subject,
      preheader,
      mjmlSource: dto.mjmlSource,
      compiledHtml: compiled.html,
    });

    return {
      ...compiled,
      htmlBytes,
      gmailClipLimitBytes: GMAIL_CLIP_LIMIT_BYTES,
      gmailClippingStatus,
      validation,
      renderedSubject: this.contentService.render(subject, dto.sampleData, template.domainId),
      renderedPreheader: this.contentService.render(preheader, dto.sampleData, template.domainId),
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

      const compiled = await this.compile(lockedTemplate.mjmlSource);
      const validation = this.contentService.validate({
        subject: lockedTemplate.subject,
        preheader: lockedTemplate.preheader,
        mjmlSource: lockedTemplate.mjmlSource,
        compiledHtml: compiled.html,
      });
      if (!validation.valid) {
        throw new BadRequestException({
          message: 'Template has blocking content issues.',
          validation,
        });
      }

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

  async archive(id: number): Promise<MarketingTemplate> {
    const template = await this.findOne(id);
    const activeCampaigns: Array<{ id: number; name: string; status: string }> =
      await this.dataSource.query(
        `
          SELECT id, name, status
          FROM marketing_campaigns
          WHERE templateId = ? AND status NOT IN ('completed', 'cancelled')
          ORDER BY updatedAt DESC
        `,
        [template.id],
      );
    if (activeCampaigns.length > 0) {
      const names = activeCampaigns.map((c) => `"${c.name}"`).join(', ');
      throw new ConflictException({
        message: `Șablonul este folosit în campanii active sau ciorne (${names}). Schimbă șablonul acelor campanii înainte de arhivare.`,
        campaigns: activeCampaigns,
      });
    }
    template.status = MarketingTemplateStatus.ARCHIVED;
    template.revision += 1;
    await this.templateRepository.save(template);
    return this.findOne(template.id);
  }

  async remove(id: number): Promise<{ deleted: boolean; archived: boolean; id: number }> {
    const template = await this.findOne(id);
    const referencingCampaigns: Array<{ id: number; name: string; status: string }> =
      await this.dataSource.query(
        `
          SELECT id, name, status
          FROM marketing_campaigns
          WHERE templateId = ?
          ORDER BY updatedAt DESC
        `,
        [template.id],
      );
    const blocking = referencingCampaigns.filter(
      (c) => !['completed', 'cancelled'].includes(String(c.status)),
    );
    if (blocking.length > 0) {
      const names = blocking.map((c) => `"${c.name}"`).join(', ');
      throw new ConflictException({
        message: `Șablonul este folosit în campanii active sau ciorne (${names}).`,
        campaigns: blocking,
      });
    }

    if (referencingCampaigns.length > 0) {
      template.status = MarketingTemplateStatus.ARCHIVED;
      template.revision += 1;
      await this.templateRepository.save(template);
      return { deleted: false, archived: true, id: Number(id) };
    }

    await this.versionRepository.delete({ templateId: template.id });
    await this.templateRepository.delete(template.id);
    return { deleted: true, archived: false, id: Number(id) };
  }
}
