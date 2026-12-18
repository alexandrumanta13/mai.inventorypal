import { BadRequestException } from '@nestjs/common';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingCampaignsService } from './marketing-campaigns.service';

describe('MarketingCampaignsService consent markers & per-store opt-out', () => {
  const originalGateFlag = process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT;
  const service = new MarketingCampaignsService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );

  afterEach(() => {
    if (originalGateFlag === undefined) {
      delete process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT;
    } else {
      process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT = originalGateFlag;
    }
  });

  it('keeps all non-unsubscribed safe_to_send addresses eligible by default while recording permission markers', () => {
    delete process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT;
    const preview = (service as any).buildPreviewResult([
      { eligibility: 'safe_to_send', permission: 'unknown', count: '7' },
      { eligibility: 'safe_to_send', permission: 'not_consented', count: '4' },
      { eligibility: 'safe_to_send', permission: 'consented', count: '3' },
      { eligibility: 'do_not_send', permission: 'unsubscribed', count: '2' },
    ], { limit: 1000 });

    expect(preview.total).toBe(16);
    expect(preview.technicallySafe).toBe(14);
    expect(preview.eligible).toBe(14);
    expect(preview.excluded).toBe(2);
    expect(preview.snapshotSize).toBe(14);
    expect(preview.byPermission).toEqual({
      unknown: 7,
      not_consented: 4,
      consented: 3,
      unsubscribed: 2,
    });
    expect(preview.permissionMarked).toBe(9);

    const where = (service as any).buildAudienceWhere({ customerOnly: true }, true);
    expect(where.clause).toContain("e.sendEligibility = 'safe_to_send'");
    expect(where.clause).toContain("NOT IN ('unsubscribed', 'objected')");
    expect(where.clause).not.toContain("IN ('consented', 'existing_customer_basis')");
  });

  it('excludes per-store unsubscribed and objected recipients even when consent gate is disabled', () => {
    delete process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT;
    const preview = (service as any).buildPreviewResult([
      { eligibility: 'safe_to_send', permission: 'unknown', count: '7' },
      { eligibility: 'safe_to_send', permission: 'not_consented', count: '4' },
      { eligibility: 'safe_to_send', permission: 'consented', count: '3' },
      { eligibility: 'safe_to_send', permission: 'unsubscribed', count: '2' },
      { eligibility: 'safe_to_send', permission: 'objected', count: '1' },
      { eligibility: 'do_not_send', permission: 'unknown', count: '5' },
    ], { limit: 1000 }, { domainId: 3, shopDomain: 'asternuturi-pucioasa.ro' });

    expect(preview.total).toBe(22);
    expect(preview.technicallySafe).toBe(17);
    expect(preview.eligible).toBe(14);
    expect(preview.excluded).toBe(8);
    expect(preview.snapshotSize).toBe(14);

    const consentSql = (service as any).buildConsentJoinSql('asternuturi-pucioasa.ro', 'e.id');
    expect(consentSql.joins).toContain('shop_consent.shopDomain = ?');
    expect(consentSql.joinParams).toEqual(['asternuturi-pucioasa.ro']);

    const where = (service as any).buildAudienceWhere(
      { customerOnly: true },
      true,
      { domainId: 3, shopDomain: 'asternuturi-pucioasa.ro' },
      consentSql.permissionExpr,
    );
    expect(where.clause).toContain("NOT IN ('unsubscribed', 'objected')");
    expect(where.clause).toContain('customer_domains cd');
    expect(where.parameters).toEqual([3, 3]);
  });

  it('enforces strict consent gate only when MARKETING_CAMPAIGN_REQUIRE_CONSENT=true', () => {
    process.env.MARKETING_CAMPAIGN_REQUIRE_CONSENT = 'true';
    const preview = (service as any).buildPreviewResult([
      { eligibility: 'safe_to_send', permission: 'unknown', count: '7' },
      { eligibility: 'safe_to_send', permission: 'not_consented', count: '4' },
      { eligibility: 'safe_to_send', permission: 'consented', count: '3' },
      { eligibility: 'safe_to_send', permission: 'existing_customer_basis', count: '2' },
      { eligibility: 'do_not_send', permission: 'unsubscribed', count: '2' },
    ], { limit: 1000 });

    expect(preview.technicallySafe).toBe(16);
    expect(preview.eligible).toBe(5);
    expect(preview.snapshotSize).toBe(5);

    const where = (service as any).buildAudienceWhere({ customerOnly: true }, true);
    expect(where.clause).toContain("IN ('consented', 'existing_customer_basis')");

    expect(() =>
      (service as any).buildAudienceWhere(
        { marketingPermission: MarketingConsentState.NOT_CONSENTED },
        true,
      ),
    ).toThrow(BadRequestException);
  });
});
