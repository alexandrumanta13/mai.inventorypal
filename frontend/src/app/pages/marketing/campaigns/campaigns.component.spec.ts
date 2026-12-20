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

  async function open(
    url = '/marketing/campaigns?campaign=7&step=check',
    data: { segments?: object[]; warmup?: object[] } = {},
  ) {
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
      url,
      CampaignsComponent,
    );
    http.expectOne('/api/marketing/campaigns').flush([campaign]);
    http.expectOne('/api/marketing/templates').flush([campaign.template]);
    http.expectOne('/api/marketing/segments').flush(data.segments || []);
    http.expectOne('/api/marketing/segments/traceability').flush([]);
    http.expectOne('/api/marketing/warmup').flush(data.warmup || []);
    http.expectOne('/api/marketing/catalog/brand-kits').flush([]);
    if (!url.includes('campaign=7')) return { component, harness };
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
    expect(leftOut + component.recipientCount!).toBe(preview.total);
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

  const batch = (id: number, number: number) => ({
    id: String(id),
    name: `Clienți fideli — Batch #0${number} (500)`,
    domainId: 1,
    sourceType: 'split',
    sourceLabel: `batch:1:${number}`,
    isLocked: true,
    cachedCount: 480,
    conditions: null,
  });
  const segments = [
    batch(12, 2),
    batch(11, 1),
    { id: '1', name: 'Clienți fideli', domainId: 1, sourceType: 'rules', cachedCount: 2000, conditions: [] },
  ];

  it('creates without an audience, then saves the chosen batch on the draft', async () => {
    const { component } = await open('/marketing/campaigns', { segments });
    expect(component.segmentGroups.length).toBe(1);
    expect(component.segmentGroups[0].batches.map((item) => component.batchName(item))).toEqual([
      'Lotul 1',
      'Lotul 2',
    ]);

    component.openCreate(component.segmentGroups[0].batches[0]);
    component.createCampaign();
    const create = http.expectOne({ method: 'POST', url: '/api/marketing/campaigns' });
    expect(Object.keys(create.request.body).sort()).toEqual(['domainId', 'name', 'templateId']);
    create.flush({ ...campaign, id: '9' });
    await new Promise((resolve) => setTimeout(resolve));

    const save = http.expectOne({ method: 'PATCH', url: '/api/marketing/campaigns/9' });
    expect(save.request.body.audienceFilter.includeSegmentIds).toEqual([11]);
    expect(save.request.body.audienceFilter.limit).toBe(480);
  });

  it('never falls back to everybody when no segment is picked', async () => {
    const { component } = await open();
    http.expectOne(previewUrl).flush(preview);
    http.expectOne('/api/marketing/templates/3/compile').flush(compiled());
    expect(component.canFreeze).toBeTrue();

    component.setAudienceMode('segments');
    expect(component.recipientCount).toBeNull();
    expect(component.canFreeze).toBeFalse();
    component.saveDraft();
    http.expectNone({ method: 'PATCH' });
  });

  it('keeps the last change when the page is left before the save delay', async () => {
    const { component, harness } = await open();
    http.expectOne(previewUrl).flush(preview);
    component.setLimit(250);
    harness.fixture.destroy();
    const save = http.expectOne({ method: 'PATCH', url: '/api/marketing/campaigns/7' });
    expect(save.request.body.audienceFilter.limit).toBe(250);
  });

  it('stops on a tripped protection and warns over the daily quota', async () => {
    const state = { domainId: 1, shopDomain: 'x.ro', dailyCap: 500, sentTodayCount: 120, circuitTrippedAt: null };
    const { component } = await open(undefined, { warmup: [state] });
    http.expectOne(previewUrl).flush(preview);
    http.expectOne('/api/marketing/templates/3/compile').flush(compiled());
    expect(component.checks.find((check) => check.action?.limit)?.action?.limit).toBe(380);
    expect(component.problemCount).toBe(0);

    component.warmupStates = [{ ...component.warmupStates[0], circuitTrippedAt: '2026-12-20T08:00:00Z' }];
    expect(component.problemCount).toBe(1);
    expect(component.canFreeze).toBeFalse();
  });

  it('asks again for confirmation when another segment joins a confirmed risky one', async () => {
    const { component } = await open(undefined, { segments });
    http.expectOne(previewUrl).flush(preview);
    component.filter.confirmRiskySegments = true;
    component.toggleIncludeSegment(component.segments[0]);
    expect(component.filter.confirmRiskySegments).toBeUndefined();
  });
});
