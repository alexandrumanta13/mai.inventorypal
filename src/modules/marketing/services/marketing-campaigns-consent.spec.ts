import { BadRequestException } from '@nestjs/common';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingCampaignsService } from './marketing-campaigns.service';

describe('MarketingCampaignsService consent gate', () => {
  const service = new MarketingCampaignsService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );

  it('counts only safe_to_send addresses with consented or existing_customer_basis as campaign-eligible', () => {
    const preview = (service as any).buildPreviewResult([
      { eligibility: 'safe_to_send', permission: 'unknown', count: '7' },
      { eligibility: 'safe_to_send', permission: 'not_consented', count: '4' },
      { eligibility: 'safe_to_send', permission: 'consented', count: '3' },
      { eligibility: 'safe_to_send', permission: 'existing_customer_basis', count: '2' },
      { eligibility: 'do_not_send', permission: 'unsubscribed', count: '2' },
    ], { limit: 1000 });

    expect(preview.total).toBe(18);
    expect(preview.technicallySafe).toBe(16);
    expect(preview.eligible).toBe(5);
    expect(preview.excluded).toBe(13);
    expect(preview.snapshotSize).toBe(5);
    expect(preview.byPermission).toEqual({
      unknown: 7,
      not_consented: 4,
      consented: 3,
      existing_customer_basis: 2,
      unsubscribed: 2,
    });
    expect(preview.permissionMarked).toBe(11);
  });

  it('enforces eligible consent states in snapshot SQL and rejects non-eligible permission filters', () => {
    const where = (service as any).buildAudienceWhere({ customerOnly: true }, true);
    expect(where.clause).toContain("e.sendEligibility = 'safe_to_send'");
    expect(where.clause).toContain("consent.state IN ('consented', 'existing_customer_basis')");

    expect(() =>
      (service as any).buildAudienceWhere(
        { marketingPermission: MarketingConsentState.NOT_CONSENTED },
        true,
      ),
    ).toThrow(BadRequestException);
  });

  it('suppresses recipients during dryRun if marketing consent was withdrawn after snapshot', async () => {
    const campaign = {
      id: 14,
      snapshotAt: new Date(),
      templateVersionId: 3,
      templateChecksum: 'sha256-abc',
      revision: 1,
    };
    const queries: string[] = [];
    const manager = {
      getRepository: jest.fn().mockReturnValue({
        findOne: jest.fn().mockResolvedValue(campaign),
        save: jest.fn().mockImplementation(async (value) => value),
      }),
      query: jest.fn().mockImplementation(async (sql: string) => {
        queries.push(sql);
        if (sql.includes('INSERT IGNORE INTO marketing_delivery_attempts')) {
          return { affectedRows: 2 };
        }
        if (sql.includes('SELECT status, COUNT(*) AS count')) {
          return [
            { status: 'simulated', count: '2' },
            { status: 'suppressed', count: '1' },
          ];
        }
        return {};
      }),
    };
    const txService = new MarketingCampaignsService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { transaction: (cb: any) => cb(manager) } as any,
    );

    const result = await txService.dryRun(14);

    expect(result).toEqual({
      provider: 'noop',
      delivered: 0,
      attemptedNow: 2,
      eligible: 0,
      simulated: 2,
      suppressed: 1,
    });
    expect(queries[0]).toContain("COALESCE(consent.state, 'unknown') NOT IN ('consented', 'existing_customer_basis')");
    expect(queries[1]).toContain("consent.state IN ('consented', 'existing_customer_basis')");
    expect(queries[2]).toContain("consent.state IN ('consented', 'existing_customer_basis')");
  });
});
