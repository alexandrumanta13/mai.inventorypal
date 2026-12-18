import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DashboardComponent } from './dashboard.component';

describe('DashboardComponent', () => {
  function load(responses: Record<string, unknown>) {
    TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const component = TestBed.createComponent(DashboardComponent).componentInstance;
    const http = TestBed.inject(HttpTestingController);
    component.loadCockpit();
    for (const request of http.match(() => true)) {
      const body = responses[request.request.url];
      if (body) request.flush(body);
      else request.flush('', { status: 500, statusText: 'Server error' });
    }
    return component;
  }

  it('reports failed sources instead of showing them as zero', () => {
    const component = load({ '/api/imports/jobs': { jobs: [] } });

    expect(component.sendEligibility).toBeNull();
    expect(component.queue).toBeNull();
    expect(component.unavailable).toContain('send eligibility');
    expect(component.unavailable).not.toContain('imports');
    expect(component.lastUpdated).not.toBeNull();
  });

  it('lists only what needs action, failures first', () => {
    const component = load({
      '/api/emails/stats': { total: 3000, byStatus: { pending: 2500 } },
      '/api/verification/queue-stats': { queue: { waiting: 0, active: 0, completed: 9, failed: 1, total: 10 } },
      '/api/imports/jobs': { jobs: [] },
      '/api/emails/analytics/send-eligibility': {
        total: 3000,
        byEligibility: { safe_to_send: 1, review: 2 },
        byReason: [],
        pendingOlderThan7Days: 0,
        reviewNeedsAction: 2,
      },
      '/api/gmail/status': { configured: true, hasRefreshToken: true },
      '/api/gmail/scan/stats': { stats: null },
    });

    expect(component.attention.map((item) => item.id)).toEqual(['failed-jobs', 'review', 'pending']);
    expect(component.attention[0].title).toBe('1 verification job failed');
    expect(component.attention[2].action).toBe('Verify next 1,000');
    expect(component.share(1)).toBe('<0.1%');
  });
});
