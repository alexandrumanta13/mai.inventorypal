import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { Domain } from '@modules/domains/entities/domain.entity';
import {
  CreateMarketingSegmentDto,
  PreviewMarketingSegmentDto,
  SplitMarketingSegmentDto,
  UpdateMarketingSegmentDto,
} from '../dto/marketing-segment.dto';
import {
  MarketingSegment,
  MarketingSegmentCondition,
  MarketingSegmentMatchMode,
  MarketingSegmentSourceType,
} from '../entities/marketing-segment.entity';
import { MarketingSegmentMember } from '../entities/marketing-segment-member.entity';
import {
  AudienceCrmAliases,
  buildConditionsGroupPredicate,
  buildSavedSegmentPredicate,
  detectRiskySegmentName,
} from './marketing-audience-sql.helper';

@Injectable()
export class MarketingSegmentsService {
  constructor(
    @InjectRepository(MarketingSegment)
    private readonly segmentRepository: Repository<MarketingSegment>,
    @InjectRepository(MarketingSegmentMember)
    private readonly memberRepository: Repository<MarketingSegmentMember>,
    private readonly dataSource: DataSource,
    @Optional()
    @InjectRepository(Domain)
    private readonly domainRepository?: Repository<Domain>,
  ) {}

  async findAll(domainId?: number): Promise<MarketingSegment[]> {
    if (domainId && Number(domainId) > 0) {
      return this.segmentRepository.find({
        where: [{ domainId: Number(domainId) }, { domainId: null as any }],
        order: { updatedAt: 'DESC' },
      });
    }
    return this.segmentRepository.find({
      order: { updatedAt: 'DESC' },
    });
  }

  async findOne(id: number): Promise<MarketingSegment> {
    const segment = await this.segmentRepository.findOne({ where: { id } });
    if (!segment) {
      throw new NotFoundException(`Marketing segment ${id} not found`);
    }
    return segment;
  }

  async findByIds(ids: number[]): Promise<MarketingSegment[]> {
    const uniqueIds = Array.from(new Set((ids || []).map(Number).filter((n) => n > 0)));
    if (!uniqueIds.length) return [];
    const segments = await this.segmentRepository.find({
      where: { id: In(uniqueIds) },
    });
    if (segments.length !== uniqueIds.length) {
      const found = new Set(segments.map((s) => Number(s.id)));
      const missing = uniqueIds.filter((id) => !found.has(id));
      throw new BadRequestException(`Segments not found: ${missing.join(', ')}`);
    }
    return uniqueIds.map((id) => segments.find((s) => Number(s.id) === id)!);
  }

  async previewRules(dto: PreviewMarketingSegmentDto) {
    const store = await this.resolveDomainScope(dto.domainId);
    const isRiskyName = detectRiskySegmentName(dto.name, dto.sourceLabel);

    if (dto.emails?.length) {
      const normalizedEmails = this.normalizeEmailList(dto.emails);
      if (!normalizedEmails.length) {
        return { total: 0, safeToSend: 0, unmatchedEmails: 0, isRiskyName };
      }
      const placeholders = normalizedEmails.map(() => '?').join(', ');
      const [row] = await this.dataSource.query(
        `
          SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN e.sendEligibility = 'safe_to_send' THEN 1 ELSE 0 END), 0) AS safeToSend
          FROM emails e
          WHERE e.email IN (${placeholders})
        `,
        normalizedEmails,
      );
      const total = Number(row?.total || 0);
      return {
        total,
        safeToSend: Number(row?.safeToSend || 0),
        unmatchedEmails: Math.max(0, normalizedEmails.length - total),
        isRiskyName,
      };
    }

    const counts = await this.countDynamicRules(
      dto.conditions || [],
      dto.matchMode || 'all',
      store.domainId,
      store.shopDomain,
    );
    return {
      ...counts,
      isRiskyName,
    };
  }

  async create(dto: CreateMarketingSegmentDto, createdBy: string): Promise<MarketingSegment> {
    const store = await this.resolveDomainScope(dto.domainId);
    const sourceType: MarketingSegmentSourceType =
      dto.sourceType === 'manual_upload' || (dto.emails && dto.emails.length > 0)
        ? 'manual_upload'
        : 'rules';

    if (sourceType === 'rules' && (!dto.conditions || dto.conditions.length === 0)) {
      throw new BadRequestException('Rule-based segments require at least one condition.');
    }
    if (sourceType === 'manual_upload' && (!dto.emails || dto.emails.length === 0)) {
      throw new BadRequestException('Manual segments require at least one email address.');
    }

    const matchMode: MarketingSegmentMatchMode = dto.matchMode || 'all';
    const isRiskyName = detectRiskySegmentName(dto.name, dto.sourceLabel);
    const shouldLock = sourceType === 'manual_upload' || Boolean(dto.isLocked);

    const saved = await this.segmentRepository.save(
      this.segmentRepository.create({
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        domainId: store.domainId,
        shopDomain: store.shopDomain,
        matchMode,
        conditions: sourceType === 'rules' ? (dto.conditions as MarketingSegmentCondition[]) : null,
        sourceType,
        sourceLabel: dto.sourceLabel?.trim() || null,
        isLocked: shouldLock,
        lockedAt: shouldLock ? new Date() : null,
        cachedCount: 0,
        isRiskyName,
        createdBy: createdBy.trim().toLowerCase(),
      }),
    );

    if (sourceType === 'manual_upload') {
      const count = await this.replaceManualMembers(saved.id, dto.emails || []);
      saved.cachedCount = count;
      await this.segmentRepository.save(saved);
    } else if (shouldLock) {
      const count = await this.materializeDynamicMembers(saved);
      saved.cachedCount = count;
      await this.segmentRepository.save(saved);
    } else {
      const counts = await this.countDynamicRules(
        saved.conditions || [],
        saved.matchMode,
        saved.domainId,
        saved.shopDomain,
      );
      saved.cachedCount = counts.total;
      await this.segmentRepository.save(saved);
    }

    return this.findOne(saved.id);
  }

  async update(id: number, dto: UpdateMarketingSegmentDto): Promise<MarketingSegment> {
    const segment = await this.findOne(id);
    const wantsRuleOrMemberMutation =
      dto.conditions !== undefined
      || dto.matchMode !== undefined
      || dto.domainId !== undefined
      || dto.emails !== undefined;

    if (segment.isLocked && segment.sourceType === 'rules' && wantsRuleOrMemberMutation) {
      throw new ConflictException('Unlock the segment before changing its rules.');
    }
    if (segment.sourceType === 'split' && wantsRuleOrMemberMutation) {
      throw new ConflictException('Split segments have fixed membership and cannot change rules.');
    }

    if (dto.name !== undefined) segment.name = dto.name.trim();
    if (dto.description !== undefined) segment.description = dto.description?.trim() || null;
    if (dto.sourceLabel !== undefined) segment.sourceLabel = dto.sourceLabel?.trim() || null;

    if (dto.domainId !== undefined) {
      const store = await this.resolveDomainScope(dto.domainId ?? undefined);
      segment.domainId = store.domainId;
      segment.shopDomain = store.shopDomain;
    }
    if (dto.matchMode !== undefined && segment.sourceType === 'rules') {
      segment.matchMode = dto.matchMode;
    }
    if (dto.conditions !== undefined && segment.sourceType === 'rules') {
      if (!dto.conditions.length) {
        throw new BadRequestException('Rule-based segments require at least one condition.');
      }
      segment.conditions = dto.conditions as MarketingSegmentCondition[];
    }

    segment.isRiskyName = detectRiskySegmentName(segment.name, segment.sourceLabel);

    if (segment.sourceType === 'manual_upload' && dto.emails !== undefined) {
      segment.cachedCount = await this.replaceManualMembers(segment.id, dto.emails);
    } else if (segment.sourceType === 'rules' && !segment.isLocked) {
      const counts = await this.countDynamicRules(
        segment.conditions || [],
        segment.matchMode,
        segment.domainId,
        segment.shopDomain,
      );
      segment.cachedCount = counts.total;
    }

    await this.segmentRepository.save(segment);
    return this.findOne(segment.id);
  }

  async lock(id: number): Promise<MarketingSegment> {
    const segment = await this.findOne(id);
    if (segment.isLocked) return segment;
    const count = await this.materializeDynamicMembers(segment);
    segment.isLocked = true;
    segment.lockedAt = new Date();
    segment.cachedCount = count;
    await this.segmentRepository.save(segment);
    return this.findOne(segment.id);
  }

  async unlock(id: number): Promise<MarketingSegment> {
    const segment = await this.findOne(id);
    if (segment.sourceType !== 'rules') {
      throw new BadRequestException('Manual or split segments cannot be unlocked into dynamic rules.');
    }
    if (!segment.isLocked) return segment;

    await this.memberRepository.delete({ segmentId: segment.id });
    const counts = await this.countDynamicRules(
      segment.conditions || [],
      segment.matchMode,
      segment.domainId,
      segment.shopDomain,
    );
    segment.isLocked = false;
    segment.lockedAt = null;
    segment.cachedCount = counts.total;
    await this.segmentRepository.save(segment);
    return this.findOne(segment.id);
  }

  async split(
    id: number,
    dto: SplitMarketingSegmentDto,
    createdBy: string,
  ): Promise<MarketingSegment[]> {
    const parent = await this.findOne(id);
    const matchingRows = await this.loadMatchingMembers(parent);
    if (matchingRows.length < dto.parts) {
      throw new BadRequestException(
        `Segment has only ${matchingRows.length} contacts and cannot be split into ${dto.parts} parts.`,
      );
    }

    const prefix = (dto.namePrefix?.trim() || parent.name).slice(0, 140);
    const buckets: Array<Array<{ id: number; email: string }>> = Array.from(
      { length: dto.parts },
      () => [],
    );
    matchingRows.forEach((row, idx) => {
      buckets[idx % dto.parts].push({ id: Number(row.id), email: String(row.email) });
    });

    const createdSegments: MarketingSegment[] = [];
    for (let i = 0; i < dto.parts; i++) {
      const partName = `${prefix} — Partea ${i + 1}/${dto.parts}`;
      const sourceLabel = `split:${parent.name}`;
      const child = await this.segmentRepository.save(
        this.segmentRepository.create({
          name: partName,
          description: `Împărțit din segmentul "${parent.name}" (${i + 1}/${dto.parts})`,
          domainId: parent.domainId,
          shopDomain: parent.shopDomain,
          matchMode: 'all',
          conditions: null,
          sourceType: 'split',
          sourceLabel,
          isLocked: true,
          lockedAt: new Date(),
          cachedCount: buckets[i].length,
          isRiskyName: parent.isRiskyName || detectRiskySegmentName(partName, sourceLabel),
          createdBy: createdBy.trim().toLowerCase(),
        }),
      );
      await this.bulkInsertMembers(child.id, buckets[i]);
      createdSegments.push(await this.findOne(child.id));
    }

    return createdSegments;
  }

  async remove(id: number): Promise<{ deleted: true; id: number }> {
    const segment = await this.findOne(id);
    await this.segmentRepository.delete(segment.id);
    return { deleted: true, id: Number(id) };
  }

  private normalizeEmailList(emails: string[]): string[] {
    return Array.from(
      new Set(
        (emails || [])
          .flatMap((line) => String(line || '').split(/[\s,;]+/))
          .map((item) => item.trim().toLowerCase())
          .filter((item) => item.includes('@')),
      ),
    );
  }

  private async replaceManualMembers(segmentId: number, emails: string[]): Promise<number> {
    await this.memberRepository.delete({ segmentId });
    const normalized = this.normalizeEmailList(emails);
    if (!normalized.length) return 0;

    const batchSize = 1000;
    let inserted = 0;
    for (let offset = 0; offset < normalized.length; offset += batchSize) {
      const chunk = normalized.slice(offset, offset + batchSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const result = await this.dataSource.query(
        `
          INSERT IGNORE INTO marketing_segment_members (segmentId, emailId, emailAddress, createdAt)
          SELECT ?, e.id, e.email, UTC_TIMESTAMP()
          FROM emails e
          WHERE e.email IN (${placeholders})
        `,
        [segmentId, ...chunk],
      );
      inserted += Number(result?.affectedRows || 0);
    }
    const [countRow] = await this.dataSource.query(
      'SELECT COUNT(*) AS cnt FROM marketing_segment_members WHERE segmentId = ?',
      [segmentId],
    );
    return Number(countRow?.cnt ?? inserted);
  }

  private async bulkInsertMembers(
    segmentId: number,
    rows: Array<{ id: number; email: string }>,
  ): Promise<void> {
    const batchSize = 1000;
    for (let offset = 0; offset < rows.length; offset += batchSize) {
      const chunk = rows.slice(offset, offset + batchSize);
      const valuesSql = chunk.map(() => '(?, ?, ?, UTC_TIMESTAMP())').join(', ');
      const params: unknown[] = [];
      for (const row of chunk) {
        params.push(segmentId, row.id, row.email);
      }
      await this.dataSource.query(
        `INSERT IGNORE INTO marketing_segment_members (segmentId, emailId, emailAddress, createdAt) VALUES ${valuesSql}`,
        params,
      );
    }
  }

  private buildDynamicSqlParts(
    conditions: MarketingSegmentCondition[],
    matchMode: MarketingSegmentMatchMode,
    domainId: number | null,
    shopDomain: string | null,
  ) {
    const normalizedShop = shopDomain && shopDomain !== 'global' ? shopDomain : null;
    const joins: string[] = ['LEFT JOIN customers cust ON cust.id = e.customer_id'];
    const joinParams: unknown[] = [];

    if (domainId) {
      joins.push('LEFT JOIN customer_domains store_cd ON store_cd.customer_id = e.customer_id AND store_cd.domain_id = ?');
      joinParams.push(domainId);
    }

    let permissionExpr = "COALESCE(global_consent.state, 'unknown')";
    if (normalizedShop) {
      joins.push('LEFT JOIN marketing_consent_states shop_consent ON shop_consent.emailId = e.id AND shop_consent.shopDomain = ?');
      joins.push("LEFT JOIN marketing_consent_states global_consent ON global_consent.emailId = e.id AND global_consent.shopDomain = 'global'");
      joinParams.push(normalizedShop);
      permissionExpr =
        "CASE WHEN global_consent.state IN ('unsubscribed', 'objected') THEN global_consent.state ELSE COALESCE(shop_consent.state, 'unknown') END";
    } else {
      joins.push("LEFT JOIN marketing_consent_states global_consent ON global_consent.emailId = e.id AND global_consent.shopDomain = 'global'");
    }

    const aliases: AudienceCrmAliases = {
      emailAlias: 'e',
      customerAlias: 'cust',
      storeCdAlias: domainId ? 'store_cd' : null,
      permissionExpr,
    };

    const whereParts: string[] = [];
    const whereParams: unknown[] = [];
    if (domainId) {
      whereParts.push('e.customer_id IS NOT NULL');
      whereParts.push('(store_cd.id IS NOT NULL OR cust.primary_domain_id = ?)');
      whereParams.push(domainId);
    }

    const builtGroup = buildConditionsGroupPredicate(conditions, matchMode, aliases);
    whereParts.push(builtGroup.sql);
    whereParams.push(...builtGroup.params);

    return {
      joins: joins.join('\n'),
      whereClause: `WHERE ${whereParts.join(' AND ')}`,
      params: [...joinParams, ...whereParams],
    };
  }

  private async countDynamicRules(
    conditions: MarketingSegmentCondition[],
    matchMode: MarketingSegmentMatchMode,
    domainId: number | null,
    shopDomain: string | null,
  ): Promise<{ total: number; safeToSend: number }> {
    const sqlParts = this.buildDynamicSqlParts(conditions, matchMode, domainId, shopDomain);
    const [row] = await this.dataSource.query(
      `
        SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN e.sendEligibility = 'safe_to_send' THEN 1 ELSE 0 END), 0) AS safeToSend
        FROM emails e
        ${sqlParts.joins}
        ${sqlParts.whereClause}
      `,
      sqlParts.params,
    );
    return {
      total: Number(row?.total || 0),
      safeToSend: Number(row?.safeToSend || 0),
    };
  }

  private async materializeDynamicMembers(segment: MarketingSegment): Promise<number> {
    await this.memberRepository.delete({ segmentId: segment.id });
    const sqlParts = this.buildDynamicSqlParts(
      segment.conditions || [],
      segment.matchMode,
      segment.domainId ? Number(segment.domainId) : null,
      segment.shopDomain,
    );
    await this.dataSource.query(
      `
        INSERT IGNORE INTO marketing_segment_members (segmentId, emailId, emailAddress, createdAt)
        SELECT ?, e.id, e.email, UTC_TIMESTAMP()
        FROM emails e
        ${sqlParts.joins}
        ${sqlParts.whereClause}
      `,
      [segment.id, ...sqlParts.params],
    );
    const [countRow] = await this.dataSource.query(
      'SELECT COUNT(*) AS cnt FROM marketing_segment_members WHERE segmentId = ?',
      [segment.id],
    );
    return Number(countRow?.cnt || 0);
  }

  private async loadMatchingMembers(
    segment: MarketingSegment,
  ): Promise<Array<{ id: number; email: string }>> {
    const aliases: AudienceCrmAliases = {
      emailAlias: 'e',
      customerAlias: 'cust',
      storeCdAlias: segment.domainId ? 'store_cd' : null,
      permissionExpr: "COALESCE(global_consent.state, 'unknown')",
    };
    const pred = buildSavedSegmentPredicate(
      segment,
      aliases,
      segment.domainId ? Number(segment.domainId) : null,
    );
    const joins: string[] = ['LEFT JOIN customers cust ON cust.id = e.customer_id'];
    const joinParams: unknown[] = [];
    if (segment.domainId && !segment.isLocked && segment.sourceType === 'rules') {
      joins.push('LEFT JOIN customer_domains store_cd ON store_cd.customer_id = e.customer_id AND store_cd.domain_id = ?');
      joinParams.push(Number(segment.domainId));
    }
    joins.push("LEFT JOIN marketing_consent_states global_consent ON global_consent.emailId = e.id AND global_consent.shopDomain = 'global'");

    return this.dataSource.query(
      `
        SELECT e.id, e.email
        FROM emails e
        ${joins.join('\n')}
        WHERE ${pred.sql}
        ORDER BY COALESCE(${segment.domainId && !segment.isLocked && segment.sourceType === 'rules' ? 'store_cd.last_order_date' : 'cust.last_order_date'}, '1970-01-01') DESC, e.id DESC
      `,
      [...joinParams, ...pred.params],
    );
  }

  private async resolveDomainScope(domainId?: number): Promise<{
    domainId: number | null;
    shopDomain: string | null;
  }> {
    if (!domainId) return { domainId: null, shopDomain: null };
    if (this.domainRepository?.findOne) {
      const domain = await this.domainRepository.findOne({
        where: { id: Number(domainId), is_active: true },
      });
      if (!domain) {
        throw new BadRequestException('Selected store domain is invalid or inactive.');
      }
      return {
        domainId: Number(domain.id),
        shopDomain: domain.domain_name.trim().toLowerCase(),
      };
    }
    return { domainId: Number(domainId), shopDomain: null };
  }
}
