import { BadRequestException } from '@nestjs/common';
import { MarketingConsentState } from '../entities/marketing-consent-event.entity';
import { MarketingCampaignsService } from './marketing-campaigns.service';

describe('MarketingCampaignsService consent markers & optional gate', () => {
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

  it('keeps all safe_to_send addresses eligible by default while recording permission markers', () => {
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
    expect(where.clause).not.toContain("consent.state IN ('consented', 'existing_customer_basis')");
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
    expect(where.clause).toContain("consent.state IN ('consented', 'existing_customer_basis')");

    expect(() =>
      (service as any).buildAudienceWhere(
        { marketingPermission: MarketingConsentState.NOT_CONSENTED },
        true,
      ),
    ).toThrow(BadRequestException);
  });
});
