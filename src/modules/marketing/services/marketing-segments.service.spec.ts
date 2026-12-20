import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  buildConditionsGroupPredicate,
  buildRecentRealDeliveryPredicate,
  buildSavedSegmentPredicate,
  detectRiskySegmentName,
} from './marketing-audience-sql.helper';
import { MarketingSegmentsService } from './marketing-segments.service';

describe('MarketingSegmentsService & CRM SQL helper', () => {
  it('flags risky segment names and uploaded filenames while allowing clean e-commerce names', () => {
    expect(detectRiskySegmentName('Lista dezabonati 2025')).toBe(true);
    expect(detectRiskySegmentName('Import CSV', 'unsubscribed_export.csv')).toBe(true);
    expect(detectRiskySegmentName('Hard bounce octombrie')).toBe(true);
    expect(detectRiskySegmentName('Opt-out clienti')).toBe(true);
    expect(detectRiskySegmentName('Spam complaints')).toBe(true);

    expect(detectRiskySegmentName('Clienți activi 0-60 zile — Fabrica de Așternuturi')).toBe(false);
    expect(detectRiskySegmentName('Clienți fideli 2+ comenzi', 'vip_buyers.csv')).toBe(false);
  });

  it('builds store-scoped vs global CRM rule predicates with AND/OR modes', () => {
    const storeAliases = {
      emailAlias: 'e',
      customerAlias: 'cust',
      storeCdAlias: 'store_cd',
      permissionExpr: "COALESCE(shop_consent.state, 'unknown')",
    };
    const andPred = buildConditionsGroupPredicate(
      [
        { field: 'ordered_within_days', value: 60 },
        { field: 'order_count', operator: 'gte', value: 2 },
        { field: 'average_order_value', operator: 'gte', value: 250 },
      ],
      'all',
      storeAliases,
    );
    expect(andPred.sql).toContain('store_cd.last_order_date >= DATE_SUB(CURDATE(), INTERVAL ? DAY)');
    expect(andPred.sql).toContain('COALESCE(store_cd.order_count, 0) >= ?');
    expect(andPred.sql).toContain('COALESCE(store_cd.total_spent, 0) / COALESCE(store_cd.order_count, 0)');
    expect(andPred.sql).toContain(' AND ');
    expect(andPred.params).toEqual([60, 2, 250]);

    const globalAliases = {
      emailAlias: 'e',
      customerAlias: 'cust',
      storeCdAlias: null,
      permissionExpr: "COALESCE(global_consent.state, 'unknown')",
    };
    const orPred = buildConditionsGroupPredicate(
      [
        { field: 'opened_within_days', value: 30 },
        { field: 'clicked_within_days', value: 30 },
      ],
      'any',
      globalAliases,
    );
    expect(orPred.sql).toContain("me_open.eventType = 'open'");
    expect(orPred.sql).toContain("me_click.eventType = 'click'");
    expect(orPred.sql).toContain(' OR ');
    expect(orPred.params).toEqual([30, 30]);
  });

  it('ignores simulated noop dry-run attempts in skipEmailedWithinDays predicate', () => {
    const recent = buildRecentRealDeliveryPredicate('e.id', 3);
    expect(recent.sql).toContain("me_del.eventType = 'delivery'");
    expect(recent.sql).toContain("mda_del.provider <> 'noop'");
    expect(recent.sql).toContain("mda_del.status IN ('sent', 'delivered')");
    expect(recent.params).toEqual([3, 3]);
  });

  it('uses static member table for locked or manual segments and dynamic SQL for unlocked rule segments', () => {
    const aliases = {
      emailAlias: 'e',
      customerAlias: 'cust',
      storeCdAlias: 'store_cd',
      permissionExpr: "'unknown'",
    };

    const lockedPred = buildSavedSegmentPredicate(
      {
        id: 12,
        domainId: 1,
        matchMode: 'all',
        conditions: [{ field: 'ordered_within_days', value: 30 }],
        sourceType: 'rules',
        isLocked: true,
      },
      aliases,
      1,
    );
    expect(lockedPred.sql).toContain('marketing_segment_members sm');
    expect(lockedPred.params).toEqual([12]);

    const dynamicPred = buildSavedSegmentPredicate(
      {
        id: 15,
        domainId: 1,
        matchMode: 'all',
        conditions: [{ field: 'ordered_within_days', value: 90 }],
        sourceType: 'rules',
        isLocked: false,
      },
      aliases,
      1,
    );
    expect(dynamicPred.sql).not.toContain('marketing_segment_members');
    expect(dynamicPred.sql).toContain('store_cd.last_order_date');
    expect(dynamicPred.params).toEqual([1, 90]);
  });

  it('refuses rule edits on locked segments and splits segments evenly into locked child parts', async () => {
    const savedSegments: any[] = [];
    let nextId = 100;
    const segmentRepo = {
      findOne: jest.fn(async ({ where: { id } }) => {
        if (id === 10) {
          return {
            id: 10,
            name: 'Cumpărători 60z',
            domainId: 1,
            shopDomain: 'fabricadeasternuturi.ro',
            matchMode: 'all',
            conditions: [{ field: 'ordered_within_days', value: 60 }],
            sourceType: 'rules',
            sourceLabel: null,
            isLocked: true,
            isRiskyName: false,
          };
        }
        if (id === 20) {
          return {
            id: 20,
            name: 'Manual CSV',
            domainId: 1,
            shopDomain: 'fabricadeasternuturi.ro',
            matchMode: 'all',
            conditions: null,
            sourceType: 'manual_upload',
            sourceLabel: 'vip.csv',
            isLocked: true,
            isRiskyName: false,
          };
        }
        return savedSegments.find((s) => s.id === id) || null;
      }),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => {
        const record = { ...v, id: v.id || ++nextId };
        savedSegments.push(record);
        return record;
      }),
    };
    const memberRepo = { delete: jest.fn() };
    const dataSource = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT e.id, e.email')) {
          return [
            { id: 1, email: 'a@example.com' },
            { id: 2, email: 'b@example.com' },
            { id: 3, email: 'c@example.com' },
            { id: 4, email: 'd@example.com' },
            { id: 5, email: 'e@example.com' },
          ];
        }
        return { affectedRows: 1 };
      }),
    };

    const service = new MarketingSegmentsService(
      segmentRepo as any,
      memberRepo as any,
      dataSource as any,
    );

    await expect(
      service.update(10, { conditions: [{ field: 'ordered_within_days', value: 30 }] }),
    ).rejects.toThrow(ConflictException);

    await expect(service.unlock(20)).rejects.toThrow(BadRequestException);

    const parts = await service.split(10, { parts: 2 }, 'alex@fabricadeasternuturi.ro');
    expect(parts).toHaveLength(2);
    expect(parts[0].name).toBe('Cumpărători 60z — Partea 1/2');
    expect(parts[0].cachedCount).toBe(3);
    expect(parts[0].isLocked).toBe(true);
    expect(parts[1].name).toBe('Cumpărători 60z — Partea 2/2');
    expect(parts[1].cachedCount).toBe(2);

    const batches = await service.split(
      10,
      { batchSize: 25, maxBatches: 5 },
      'alex@fabricadeasternuturi.ro',
    );
    expect(batches).toHaveLength(1);
    expect(batches[0].name).toBe('Cumpărători 60z — Batch #01 (5)');
    expect(batches[0].sourceLabel).toBe('batch:10:1');
    expect(batches[0].isLocked).toBe(true);
    expect(batches[0].countedAt).toBeInstanceOf(Date);
  });

  it('separates sent vs draft campaigns in traceability and refuses 409 when deleting a segment used by a draft', async () => {
    const segmentRepo = {
      find: jest.fn().mockResolvedValue([
        { id: 10, name: 'Batch #01', sourceType: 'split', sourceLabel: 'batch:1:1', isLocked: true, cachedCount: 500 },
      ]),
      findOne: jest.fn().mockResolvedValue({
        id: 10,
        name: 'Batch #01',
        sourceType: 'split',
        sourceLabel: 'batch:1:1',
        isLocked: true,
        cachedCount: 500,
      }),
      delete: jest.fn(),
    };
    const dataSource = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM marketing_segment_members msm')) {
          return [{ segmentId: 10, lockedMembersTotal: 500, activeSafeMembers: 492, cleanedPostSendMembers: 8, confirmedActiveMembers: 120 }];
        }
        if (sql.includes('FROM marketing_campaigns')) {
          return [
            {
              id: 1,
              name: 'Campanie Trimisă Noiembrie',
              status: 'completed',
              sentCount: 490,
              audienceFilter: JSON.stringify({ includeSegmentIds: [10] }),
              startedAt: '2026-12-01T10:00:00Z',
            },
            {
              id: 2,
              name: 'Ciornă Crăciun',
              status: 'draft',
              sentCount: 0,
              audienceFilter: JSON.stringify({ includeSegmentIds: [10] }),
              updatedAt: '2026-12-20T10:00:00Z',
            },
          ];
        }
        return [];
      }),
    };

    const service = new MarketingSegmentsService(segmentRepo as any, {} as any, dataSource as any);
    const trace = await service.getTraceability(1);
    expect(trace[0]).toMatchObject({
      segmentId: 10,
      campaignsCount: 2,
      sentCampaignsCount: 1,
      draftCampaignsCount: 1,
      lastSentCampaignName: 'Campanie Trimisă Noiembrie',
    });

    await expect(service.remove(10)).rejects.toThrow(ConflictException);
    expect(segmentRepo.delete).not.toHaveBeenCalled();
  });
});
