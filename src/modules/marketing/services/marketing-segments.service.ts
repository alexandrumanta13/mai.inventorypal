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

    const now = new Date();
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
        lockedAt: shouldLock ? now : null,
        cachedCount: 0,
        countedAt: now,
        isRiskyName,
        createdBy: createdBy.trim().toLowerCase(),
      }),
    );

    if (sourceType === 'manual_upload') {
      const count = await this.replaceManualMembers(saved.id, dto.emails || []);
      saved.cachedCount = count;
      saved.countedAt = new Date();
      await this.segmentRepository.save(saved);
    } else if (shouldLock) {
      const count = await this.materializeDynamicMembers(saved);
      saved.cachedCount = count;
      saved.countedAt = new Date();
      await this.segmentRepository.save(saved);
    } else {
      const counts = await this.countDynamicRules(
        saved.conditions || [],
        saved.matchMode,
        saved.domainId,
        saved.shopDomain,
      );
      saved.cachedCount = counts.total;
      saved.countedAt = new Date();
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
      segment.countedAt = new Date();
    } else if (segment.sourceType === 'rules' && !segment.isLocked) {
      const counts = await this.countDynamicRules(
        segment.conditions || [],
        segment.matchMode,
        segment.domainId,
        segment.shopDomain,
      );
      segment.cachedCount = counts.total;
      segment.countedAt = new Date();
    }

    await this.segmentRepository.save(segment);
    return this.findOne(segment.id);
  }

  async recount(id: number): Promise<MarketingSegment> {
    const segment = await this.findOne(id);
    if (segment.isLocked || segment.sourceType !== 'rules') {
      const [row] = await this.dataSource.query(
        'SELECT COUNT(*) AS cnt FROM marketing_segment_members WHERE segmentId = ?',
        [segment.id],
      );
      segment.cachedCount = Number(row?.cnt || 0);
    } else {
      const counts = await this.countDynamicRules(
        segment.conditions || [],
        segment.matchMode,
        segment.domainId,
        segment.shopDomain,
      );
      segment.cachedCount = counts.total;
    }
    segment.countedAt = new Date();
    await this.segmentRepository.save(segment);
    return this.findOne(segment.id);
  }

  async lock(id: number): Promise<MarketingSegment> {
    const segment = await this.findOne(id);
    if (segment.isLocked) return segment;
    const count = await this.materializeDynamicMembers(segment);
    const now = new Date();
    segment.isLocked = true;
    segment.lockedAt = now;
    segment.cachedCount = count;
    segment.countedAt = now;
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
    segment.countedAt = new Date();
    await this.segmentRepository.save(segment);
    return this.findOne(segment.id);
  }

  async split(
    id: number,
    dto: SplitMarketingSegmentDto,
    createdBy: string,
  ): Promise<MarketingSegment[]> {
    const parent = await this.findOne(id);
    const useFixedBatchSize = Number(dto.batchSize || 0) >= 25;
    const onlySafe = useFixedBatchSize ? dto.onlySafeToSend !== false : Boolean(dto.onlySafeToSend);
    const matchingRows = await this.loadMatchingMembers(parent, onlySafe);

    const prefix = (dto.namePrefix?.trim() || parent.name).slice(0, 130);
    const buckets: Array<Array<{ id: number; email: string }>> = [];
    let isBatchMode = false;

    if (useFixedBatchSize) {
      isBatchMode = true;
      const size = Number(dto.batchSize);
      const maxBatches = Math.min(60, Math.max(1, Number(dto.maxBatches || 40)));
      if (!matchingRows.length) {
        throw new BadRequestException(
          'Segmentul nu are contacte eligibile (safe_to_send) pentru împărțirea în batch-uri.',
        );
      }
      for (let offset = 0; offset < matchingRows.length && buckets.length < maxBatches; offset += size) {
        buckets.push(
          matchingRows.slice(offset, offset + size).map((row) => ({
            id: Number(row.id),
            email: String(row.email),
          })),
        );
      }
    } else {
      const parts = Number(dto.parts || 2);
      if (parts < 2 || parts > 60) {
        throw new BadRequestException('Numărul de părți trebuie să fie între 2 și 60.');
      }
      if (matchingRows.length < parts) {
        throw new BadRequestException(
          `Segment has only ${matchingRows.length} contacts and cannot be split into ${parts} parts.`,
        );
      }
      for (let i = 0; i < parts; i++) buckets.push([]);
      matchingRows.forEach((row, idx) => {
        buckets[idx % parts].push({ id: Number(row.id), email: String(row.email) });
      });
    }

    const createdSegments: MarketingSegment[] = [];
    for (let i = 0; i < buckets.length; i++) {
      const badgeNum = String(i + 1).padStart(2, '0');
      const partName = isBatchMode
        ? `${prefix} — Batch #${badgeNum} (${buckets[i].length})`
        : `${prefix} — Partea ${i + 1}/${buckets.length}`;
      const sourceLabel = isBatchMode
        ? `batch:${parent.id}:${i + 1}`
        : `split:${parent.name}`;
      const child = await this.segmentRepository.save(
        this.segmentRepository.create({
          name: partName,
          description: isBatchMode
            ? `Batch #${badgeNum} (${buckets[i].length} clienți ordonați după recență) din "${parent.name}"`
            : `Împărțit din segmentul "${parent.name}" (${i + 1}/${buckets.length})`,
          domainId: parent.domainId,
          shopDomain: parent.shopDomain,
          matchMode: 'all',
          conditions: null,
          sourceType: 'split',
          sourceLabel,
          isLocked: true,
          lockedAt: new Date(),
          cachedCount: buckets[i].length,
          countedAt: new Date(),
          isRiskyName: parent.isRiskyName || detectRiskySegmentName(partName, sourceLabel),
          createdBy: createdBy.trim().toLowerCase(),
        }),
      );
      await this.bulkInsertMembers(child.id, buckets[i]);
      createdSegments.push(await this.findOne(child.id));
    }

    return createdSegments;
  }

  async getTraceability(domainId?: number) {
    const segments = await this.findAll(domainId);
    if (!segments.length) return [];

    const segIds = segments.map((s) => Number(s.id));
    const placeholders = segIds.map(() => '?').join(', ');

    const [memberStatsRows, campaignRows] = await Promise.all([
      this.dataSource.query(
        `
          SELECT
            msm.segmentId AS segmentId,
            COUNT(*) AS lockedMembersTotal,
            COALESCE(SUM(CASE WHEN e.sendEligibility = 'safe_to_send' THEN 1 ELSE 0 END), 0) AS activeSafeMembers,
            COALESCE(SUM(CASE WHEN e.sendEligibility IN ('do_not_send', 'review') THEN 1 ELSE 0 END), 0) AS cleanedPostSendMembers,
            COALESCE(SUM(CASE WHEN EXISTS (
              SELECT 1 FROM marketing_events me
              WHERE me.emailId = msm.emailId AND me.eventType IN ('open', 'click')
            ) THEN 1 ELSE 0 END), 0) AS confirmedActiveMembers
          FROM marketing_segment_members msm
          LEFT JOIN emails e ON e.id = msm.emailId
          WHERE msm.segmentId IN (${placeholders})
          GROUP BY msm.segmentId
        `,
        segIds,
      ),
      this.dataSource.query(
        `
          SELECT
            id, name, status, sentCount, audienceFilter, startedAt, snapshotAt, updatedAt
          FROM marketing_campaigns
          WHERE audienceFilter IS NOT NULL
          ORDER BY COALESCE(startedAt, snapshotAt, updatedAt) DESC, id DESC
          LIMIT 300
        `,
      ),
    ]);

    const memberStatsBySeg = new Map<number, any>(
      memberStatsRows.map((r: any) => [Number(r.segmentId), r]),
    );

    const usageBySeg = new Map<
      number,
      {
        campaignsCount: number;
        sentCampaignsCount: number;
        draftCampaignsCount: number;
        lastCampaignId: number | null;
        lastCampaignName: string | null;
        lastCampaignStatus: string | null;
        lastUsedAt: string | null;
        lastSentCampaignId: number | null;
        lastSentCampaignName: string | null;
        lastSentAt: string | null;
      }
    >();

    for (const c of campaignRows) {
      let parsedFilter: any = c.audienceFilter;
      if (typeof parsedFilter === 'string') {
        try {
          parsedFilter = JSON.parse(parsedFilter);
        } catch {
          parsedFilter = null;
        }
      }
      const status = String(c.status || 'draft');
      if (status === 'cancelled') {
        continue;
      }
      const isSent =
        status === 'completed'
        || status === 'sending'
        || Number(c.sentCount || 0) > 0;
      const inc: number[] = Array.isArray(parsedFilter?.includeSegmentIds)
        ? parsedFilter.includeSegmentIds.map(Number)
        : [];
      for (const sid of inc) {
        const cur = usageBySeg.get(sid);
        const usedAt = c.startedAt || c.snapshotAt || c.updatedAt || null;
        const usedAtIso = usedAt ? new Date(usedAt).toISOString() : null;
        if (!cur) {
          usageBySeg.set(sid, {
            campaignsCount: 1,
            sentCampaignsCount: isSent ? 1 : 0,
            draftCampaignsCount: isSent ? 0 : 1,
            lastCampaignId: Number(c.id),
            lastCampaignName: String(c.name),
            lastCampaignStatus: status,
            lastUsedAt: usedAtIso,
            lastSentCampaignId: isSent ? Number(c.id) : null,
            lastSentCampaignName: isSent ? String(c.name) : null,
            lastSentAt: isSent ? usedAtIso : null,
          });
        } else {
          cur.campaignsCount += 1;
          if (isSent) {
            cur.sentCampaignsCount += 1;
            if (!cur.lastSentCampaignId) {
              cur.lastSentCampaignId = Number(c.id);
              cur.lastSentCampaignName = String(c.name);
              cur.lastSentAt = usedAtIso;
            }
          } else {
            cur.draftCampaignsCount += 1;
          }
        }
      }
    }

    return segments.map((seg) => {
      const m = memberStatsBySeg.get(Number(seg.id));
      const u = usageBySeg.get(Number(seg.id));
      return {
        segmentId: Number(seg.id),
        isBatch:
          Boolean(seg.sourceLabel?.startsWith('batch:')) || seg.sourceType === 'split',
        campaignsCount: u?.campaignsCount || 0,
        sentCampaignsCount: u?.sentCampaignsCount || 0,
        draftCampaignsCount: u?.draftCampaignsCount || 0,
        lastCampaignId: u?.lastCampaignId || null,
        lastCampaignName: u?.lastCampaignName || null,
        lastCampaignStatus: u?.lastCampaignStatus || null,
        lastUsedAt: u?.lastUsedAt || null,
        lastSentCampaignId: u?.lastSentCampaignId || null,
        lastSentCampaignName: u?.lastSentCampaignName || null,
        lastSentAt: u?.lastSentAt || null,
        lockedMembersTotal: Number(m?.lockedMembersTotal || (seg.isLocked ? seg.cachedCount : 0)),
        activeSafeMembers: Number(m?.activeSafeMembers || 0),
        cleanedPostSendMembers: Number(m?.cleanedPostSendMembers || 0),
        confirmedActiveMembers: Number(m?.confirmedActiveMembers || 0),
      };
    });
  }

  async remove(id: number): Promise<{ deleted: true; id: number }> {
    const segment = await this.findOne(id);
    const activeCampaignRows: Array<{
      id: number;
      name: string;
      status: string;
      audienceFilter: any;
    }> = await this.dataSource.query(
      `
        SELECT id, name, status, audienceFilter
        FROM marketing_campaigns
        WHERE audienceFilter IS NOT NULL
          AND status NOT IN ('completed', 'cancelled')
        ORDER BY updatedAt DESC
      `,
    );

    const targetId = Number(segment.id);
    const referencingDrafts: Array<{ id: number; name: string; status: string }> = [];
    for (const row of activeCampaignRows) {
      let filter = row.audienceFilter;
      if (typeof filter === 'string') {
        try {
          filter = JSON.parse(filter);
        } catch {
          filter = null;
        }
      }
      const inc: number[] = Array.isArray(filter?.includeSegmentIds)
        ? filter.includeSegmentIds.map(Number)
        : [];
      const exc: number[] = Array.isArray(filter?.excludeSegmentIds)
        ? filter.excludeSegmentIds.map(Number)
        : [];
      if (inc.includes(targetId) || exc.includes(targetId)) {
        referencingDrafts.push({
          id: Number(row.id),
          name: String(row.name),
          status: String(row.status),
        });
      }
    }

    if (referencingDrafts.length > 0) {
      const names = referencingDrafts.map((c) => `"${c.name}"`).join(', ');
      throw new ConflictException({
        message: `Segmentul "${segment.name}" este folosit în campaniile: ${names}. Scoate-l întâi din acele campanii înainte de ștergere.`,
        drafts: referencingDrafts.map((c) => c.name),
        campaigns: referencingDrafts,
      });
    }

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
    onlySafeToSend = false,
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

    const extraParams: unknown[] = [];
    let safeWhere = '';
    if (onlySafeToSend) {
      safeWhere += " AND e.sendEligibility = 'safe_to_send' AND COALESCE(global_consent.state, 'unknown') NOT IN ('unsubscribed', 'objected')";
      if (segment.shopDomain) {
        joins.push('LEFT JOIN marketing_consent_states seg_shop_consent ON seg_shop_consent.emailId = e.id AND seg_shop_consent.shopDomain = ?');
        joinParams.push(segment.shopDomain.trim().toLowerCase());
        safeWhere += " AND COALESCE(seg_shop_consent.state, 'unknown') NOT IN ('unsubscribed', 'objected')";
      }
    }

    return this.dataSource.query(
      `
        SELECT e.id, e.email
        FROM emails e
        ${joins.join('\n')}
        WHERE (${pred.sql})${safeWhere}
        ORDER BY COALESCE(${segment.domainId && !segment.isLocked && segment.sourceType === 'rules' ? 'store_cd.last_order_date' : 'cust.last_order_date'}, '1970-01-01') DESC, e.id DESC
      `,
      [...joinParams, ...pred.params, ...extraParams],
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
