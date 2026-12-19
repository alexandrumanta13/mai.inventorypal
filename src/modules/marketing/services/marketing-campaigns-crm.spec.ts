import { ConflictException } from '@nestjs/common';
import { CustomersService } from '@modules/customers/services/customers.service';
import { CAMPAIGN_RECENCY_ORDERING } from './marketing-audience-sql.helper';
import { MarketingCampaignsService } from './marketing-campaigns.service';

describe('MarketingCampaignsService Pasul 5 CRM filters, fatigue guard, draft PATCH & recency order', () => {
  const originalGateFlag = process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT;

  afterEach(() => {
    if (originalGateFlag === undefined) {
      delete process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT;
    } else {
      process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT = originalGateFlag;
    }
  });

  it('keeps byEligibility summing to total while separating skippedRecentEmailCount, withoutPermissionCount and overLimitCount', () => {
    delete process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT;
    const service = new MarketingCampaignsService({} as any, {} as any, {} as any, {} as any, {} as any);

    const preview = (service as any).buildPreviewResult(
      [
        { eligibility: 'safe_to_send', permission: 'unknown', recentlyEmailed: 0, count: 1200 },
        { eligibility: 'safe_to_send', permission: 'consented', recentlyEmailed: 0, count: 300 },
        { eligibility: 'safe_to_send', permission: 'unknown', recentlyEmailed: 1, count: 150 },
        { eligibility: 'safe_to_send', permission: 'unsubscribed', recentlyEmailed: 0, count: 40 },
        { eligibility: 'review', permission: 'unknown', recentlyEmailed: 0, count: 60 },
        { eligibility: 'pending', permission: 'unknown', recentlyEmailed: 0, count: 25 },
        { eligibility: 'do_not_send', permission: 'unknown', recentlyEmailed: 0, count: 225 },
      ],
      { limit: 1000, skipEmailedWithinDays: 3 },
      { domainId: 1, shopDomain: 'fabricadeasternuturi.ro' },
      {
        excludedBySegmentsCount: 18,
        segmentBreakdown: [
          { segmentId: 1, name: 'Cumpărători 30z', total: 1400, unique: 900, isRiskyName: false },
          { segmentId: 2, name: 'Fideli 2+ comenzi', total: 1100, unique: 600, isRiskyName: false },
        ],
      },
    );

    const sumByEligibility =
      preview.byEligibility.safe_to_send
      + preview.byEligibility.review
      + preview.byEligibility.pending
      + preview.byEligibility.do_not_send;

    expect(preview.total).toBe(2000);
    expect(sumByEligibility).toBe(preview.total);
    expect(preview.technicallySafe).toBe(1690);
    expect(preview.withoutPermissionCount).toBe(40);
    expect(preview.skippedRecentEmailCount).toBe(150);
    expect(preview.eligible).toBe(1500);
    expect(preview.snapshotSize).toBe(1000);
    expect(preview.overLimitCount).toBe(500);
    expect(preview.excludedBySegmentsCount).toBe(18);
    expect(preview.ordering).toBe(CAMPAIGN_RECENCY_ORDERING);
    expect(preview.segmentBreakdown).toHaveLength(2);
  });

  it('omits compiledHtml and builderProject in findAll() list query while retaining template & version metadata', async () => {
    const addedSelects: string[][] = [];
    const qb: any = {
      leftJoin: jest.fn().mockReturnThis(),
      addSelect: jest.fn((cols: string[]) => {
        addedSelects.push(cols);
        return qb;
      }),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const service = new MarketingCampaignsService(
      { createQueryBuilder: jest.fn().mockReturnValue(qb) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await service.findAll();
    const flatCols = addedSelects.flat();
    expect(flatCols).toContain('template.name');
    expect(flatCols).toContain('template.currentVersion');
    expect(flatCols).toContain('templateVersion.version');
    expect(flatCols).toContain('templateVersion.subject');
    expect(flatCols).toContain('templateVersion.preheader');
    expect(flatCols).toContain('templateVersion.mjmlSource');
    expect(flatCols).not.toContain('template.compiledHtml');
    expect(flatCols).not.toContain('template.builderProject');
    expect(flatCols).not.toContain('templateVersion.compiledHtml');
    expect(flatCols).not.toContain('templateVersion.builderProject');
  });

  it('validates revision and snapshot freeze on PATCH updateDraft()', async () => {
    let storedCampaign: any = {
      id: 7,
      name: 'Draft inițial',
      domainId: 1,
      shopDomain: 'fabricadeasternuturi.ro',
      templateId: 3,
      templateVersionId: 5,
      templateChecksum: 'abc',
      audienceFilter: null,
      snapshotAt: null,
      revision: 2,
    };
    const campaignRepo = {
      findOne: jest.fn(async () => ({ ...storedCampaign })),
      save: jest.fn(async (updated) => {
        storedCampaign = { ...updated };
        return storedCampaign;
      }),
    };
    const service = new MarketingCampaignsService(
      campaignRepo as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(
      service.updateDraft(7, { revision: 1, name: 'Stale write' }, 'alex@test.ro'),
    ).rejects.toThrow(ConflictException);

    const updated = await service.updateDraft(
      7,
      {
        revision: 2,
        name: 'Campanie iarnă 0-60z',
        audienceFilter: { orderedWithinDays: 60, minOrders: 2, skipEmailedWithinDays: 3, limit: 500 },
      },
      'alex@test.ro',
    );
    expect(updated.revision).toBe(3);
    expect(updated.name).toBe('Campanie iarnă 0-60z');
    expect(updated.audienceFilter).toMatchObject({
      domainId: 1,
      orderedWithinDays: 60,
      minOrders: 2,
      skipEmailedWithinDays: 3,
      limit: 500,
    });

    storedCampaign.snapshotAt = new Date();
    await expect(
      service.updateDraft(7, { revision: 3, name: 'După înghețare' }, 'alex@test.ro'),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks snapshot on risky segment names until confirmRiskySegments=true and orders by recency DESC', async () => {
    const executedSql: string[] = [];
    let savedCampaign: any = null;

    const riskySegment = {
      id: 99,
      name: 'Export dezabonati vechi',
      domainId: 1,
      shopDomain: 'fabricadeasternuturi.ro',
      matchMode: 'all',
      conditions: null,
      sourceType: 'manual_upload',
      sourceLabel: 'dezabonati.csv',
      isLocked: true,
      isRiskyName: true,
    };

    const manager: any = {
      getRepository: jest.fn((entity: any) => {
        if (entity.name === 'MarketingCampaign') {
          return {
            findOne: jest.fn().mockResolvedValue({
              id: 42,
              name: 'Test Snapshot',
              domainId: 1,
              shopDomain: 'fabricadeasternuturi.ro',
              templateId: 3,
              templateVersionId: 9,
              snapshotAt: null,
              revision: 1,
            }),
            save: jest.fn(async (c) => {
              savedCampaign = c;
              return c;
            }),
          };
        }
        if (entity.name === 'MarketingSegment') {
          return {
            find: jest.fn().mockResolvedValue([riskySegment]),
          };
        }
        return {
          findOne: jest.fn().mockResolvedValue({ id: 1, domain_name: 'fabricadeasternuturi.ro' }),
        };
      }),
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes('SELECT COUNT(*) AS count FROM marketing_campaign_recipients')) {
          return [{ count: 120 }];
        }
        if (sql.includes('GROUP BY e.sendEligibility')) {
          return [{ eligibility: 'safe_to_send', permission: 'unknown', recentlyEmailed: 0, count: 120 }];
        }
        if (sql.includes('SELECT COUNT(*) AS total')) {
          return [{ total: 120 }];
        }
        return { affectedRows: 120 };
      }),
    };

    const dataSource = {
      transaction: jest.fn((cb: any) => cb(manager)),
    };
    const campaignRepo = {
      findOne: jest.fn(async () => savedCampaign),
    };

    const service = new MarketingCampaignsService(
      campaignRepo as any,
      {} as any,
      {} as any,
      {} as any,
      dataSource as any,
    );

    await expect(
      service.snapshot(42, { includeSegmentIds: [99], limit: 500 }, 'alex@fabricadeasternuturi.ro'),
    ).rejects.toThrow(ConflictException);

    const ok = await service.snapshot(
      42,
      { includeSegmentIds: [99], confirmRiskySegments: true, limit: 500 },
      'alex@fabricadeasternuturi.ro',
    );

    const insertSql = executedSql.find((s) => s.includes('INSERT INTO marketing_campaign_recipients'))!;
    expect(insertSql).toContain('ORDER BY GREATEST(COALESCE(store_cd.last_order_date');
    expect(insertSql).not.toContain('ORDER BY e.id\n');
    expect(ok.campaign.riskySegmentsConfirmedBy).toBe('alex@fabricadeasternuturi.ro');
    expect(ok.campaign.riskySegmentsConfirmedAt).toBeInstanceOf(Date);
    expect(ok.campaign.snapshotSummary).toMatchObject({
      ordering: CAMPAIGN_RECENCY_ORDERING,
      eligible: 120,
      snapshotSize: 120,
    });
  });

  it('never shrinks lifetime customer_domains order counts on incremental 7-day syncs and rolls up global totals', async () => {
    let domainRecord: any = {
      id: 1,
      customer_id: 500,
      domain_id: 1,
      woocommerce_customer_id: '101',
      order_count: 8,
      total_spent: 1600,
      first_order_date: new Date('2024-03-10'),
      last_order_date: new Date('2026-10-01'),
    };
    const otherDomainRecord: any = {
      id: 2,
      customer_id: 500,
      domain_id: 2,
      order_count: 2,
      total_spent: 400,
      first_order_date: new Date('2025-01-15'),
      last_order_date: new Date('2026-09-12'),
    };
    const customerUpdate = jest.fn().mockResolvedValue(undefined);
    const customerDomainRepo = {
      findOne: jest.fn(async () => domainRecord),
      update: jest.fn(async (_id: number, patch: any) => {
        domainRecord = { ...domainRecord, ...patch };
      }),
      find: jest.fn(async () => [domainRecord, otherDomainRecord]),
    };

    const customersService = new CustomersService(
      { update: customerUpdate } as any,
      customerDomainRepo as any,
    );

    await customersService.associateWithDomain(500, 1, {
      orderCount: 1,
      totalSpent: 250,
      firstOrderDate: new Date('2026-12-19'),
      lastOrderDate: new Date('2026-12-19'),
      isNewOrderIncrement: true,
      singleOrderTotal: 250,
    });

    expect(domainRecord.order_count).toBe(9);
    expect(domainRecord.total_spent).toBe(1850);
    expect(domainRecord.first_order_date).toEqual(new Date('2024-03-10'));
    expect(domainRecord.last_order_date).toEqual(new Date('2026-12-19'));
    expect(customerUpdate).toHaveBeenCalledWith(500, {
      total_orders: 11,
      total_spent: 2250,
      last_order_date: new Date('2026-12-19'),
    });
  });
});
