import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CampaignsComponent } from './campaigns.component';

describe('CampaignsComponent', () => {
  const campaign = {
    id: '7',
    name: 'Warm-Up Decembrie',
    status: 'draft',
    domainId: 1,
    templateId: '3',
    revision: 1,
    audienceFilter: null,
    snapshotAt: null,
    snapshotCount: 0,
    snapshotExcludedCount: 0,
    dryRunAt: null,
    dryRunSuppressedCount: 0,
    template: { id: '3', name: 'Winter', domainId: 1, status: 'active', currentVersion: 2 },
    templateVersion: { version: 2, subject: 'Salut', preheader: 'Oferte noi', mjmlSource: '<mjml></mjml>' },
  };
  const preview = {
    filter: { limit: 1000 },
    total: 2000,
    eligible: 1500,
    technicallySafe: 1600,
    excluded: 500,
    snapshotSize: 1000,
    byEligibility: { safe_to_send: 1600, review: 100, pending: 200, do_not_send: 100 },
    byPermission: { unknown: 0 },
  };
  const compiled = (issues: object[] = []) => ({
    html: '<p>Hi</p>',
    renderedSubject: 'Salut',
    renderedPreheader: 'Oferte noi',
    validation: { valid: !issues.length, errors: issues.length, warnings: 0, usedTags: [], issues },
  });
  const previewUrl = '/api/marketing/campaigns/7/audience/preview';
  let http: HttpTestingController;

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'marketing/campaigns', component: CampaignsComponent }]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl(
      '/marketing/campaigns?campaign=7&step=check',
      CampaignsComponent,
    );
    http.expectOne('/api/marketing/campaigns').flush([campaign]);
    http.expectOne('/api/marketing/templates').flush([campaign.template]);
    http.expectOne('/api/marketing/segments').flush([]);
    http.expectOne('/api/marketing/segments/traceability').flush([]);
    http.expectOne('/api/marketing/warmup').flush([]);
    http.expectOne('/api/marketing/catalog/brand-kits').flush([]);
    http.expectOne('/api/marketing/templates/3/stock-check').flush({
      checkedSkus: 0,
      allInStock: true,
      outOfStock: [],
      lowStock: [],
      products: [],
    });
    http.expectOne('/api/marketing/analytics/opens-by-hour?domainId=1').flush({
      timezone: 'Europe/Bucharest',
      totalEvents: 0,
      recommendedHour: 10,
      recommendedLabel: '10:00',
      hours: [],
    });
    return { component, harness };
  }

  it('accounts for every matched contact and allows freezing when checks pass', async () => {
    const { component, harness } = await open();
    expect(component.canFreeze).toBeFalse();
    http.expectOne(previewUrl).flush(preview);
    http.expectOne('/api/marketing/templates/3/compile').flush(compiled());
    harness.detectChanges();

    const leftOut = component.exits.reduce((sum, exit) => sum + exit.count, 0);
    expect(leftOut + component.recipientCount!).toBe(component.matchedCount);
    expect(component.exits.map((exit) => exit.label)).toContain('Peste limita campaniei');
    expect(component.canFreeze).toBeTrue();
  });

  it('blocks freezing on a content error', async () => {
    const { component } = await open();
    http.expectOne(previewUrl).flush(preview);
    http
      .expectOne('/api/marketing/templates/3/compile')
      .flush(
        compiled([
          { code: 'x', severity: 'error', field: 'content', message: 'Lipsește linkul de dezabonare.' },
        ]),
      );

    expect(component.problemCount).toBe(1);
    expect(component.canFreeze).toBeFalse();
    component.freezeAudience();
    http.expectNone('/api/marketing/campaigns/7/audience/snapshot');
  });
});
