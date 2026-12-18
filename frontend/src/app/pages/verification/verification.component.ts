import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { VerificationOverviewComponent } from './components/verification-overview.component';
import { VerificationRecoveryComponent } from './components/verification-recovery.component';
import { VerificationExternalComponent } from './components/verification-external.component';
import { VerificationSuppressionComponent } from './components/verification-suppression.component';

interface IntakeOverview {
  totals: {
    emails: number;
    pendingValidation: number;
    safeToSend: number;
    riskyOrReview: number;
    doNotSend: number;
    typoReview: number;
    bounceInvalid: number;
  };
  byStatus: Record<string, number>;
  topCommercialDomains: Array<{
    domain: string;
    count: number;
    pendingValidation: number;
    validated: number;
  }>;
}

interface QueueStats {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  total: number;
}

interface TypoScanJob {
  id: string;
  state: string;
  progress: any;
  data: any;
  result: any;
}

interface SuppressionOverview {
  totals: {
    doNotSend: number;
    elasticSuppressionRows: number;
    elasticDoNotSendRows: number;
    bounceAfterUnsubscribe: number;
    gmailBounces: number;
    gmailUnsubscribes: number;
    gmailAbuse: number;
    elasticEvents: number;
  };
  doNotSendByReason: Record<string, number>;
  doNotSendBySource: Record<string, number>;
  elasticEventsByStatus: Record<string, number>;
  elasticEventsByReason: Record<string, number>;
  gmailByCategory: Record<string, number>;
}

interface MapRow {
  key: string;
  count: number;
}

type VerificationView = 'gate' | 'recovery' | 'external' | 'audit';

@Component({
  selector: 'app-verification',
  standalone: true,
  imports: [
    CommonModule,
    VerificationOverviewComponent,
    VerificationRecoveryComponent,
    VerificationExternalComponent,
    VerificationSuppressionComponent,
  ],
  templateUrl: './verification.component.html',
  styleUrls: ['./verification.component.scss']
})
export class VerificationComponent implements OnInit {
  loading = false;
  actionLoading = '';
  errorMessage = '';
  actionMessage = '';
  lastUpdated: Date | null = null;
  activeView: VerificationView = 'gate';

  overview: IntakeOverview = this.createEmptyOverview();
  queue: QueueStats = {
    waiting: 0,
    active: 0,
    completed: 0,
    failed: 0,
    total: 0,
  };
  typoScanJob: TypoScanJob | null = null;
  recoveryPendingCount = 0;
  recoveryRefreshToken = 0;
  externalCredits: number | null = null;
  externalRefreshToken = 0;
  suppressionOverview: SuppressionOverview = this.createEmptySuppressionOverview();
  doNotSendReasonRows: MapRow[] = [];
  doNotSendSourceRows: MapRow[] = [];
  elasticEventStatusRows: MapRow[] = [];
  elasticEventReasonRows: MapRow[] = [];
  gmailSignalRows: MapRow[] = [];
  private gateDetailsLoaded = false;
  private auditLoaded = false;

  constructor(private readonly http: HttpClient) {}

  ngOnInit() {
    this.loadValidation();
  }

  setActiveView(view: VerificationView) {
    this.activeView = view;
    this.loadActiveViewDetails();
  }

  loadValidation() {
    this.loading = true;
    this.errorMessage = '';

    forkJoin({
      overview: this.http.get<any>('/api/verification/intake-overview', {
        params: { includeDomains: 'false' },
      }).pipe(
        catchError(() => {
          this.errorMessage = 'Validation totals could not be loaded. Zeros below are not real values. Refresh to try again.';
          return of({ overview: this.createEmptyOverview() });
        }),
      ),
      queue: this.http.get<any>('/api/verification/queue-stats').pipe(
        catchError(() => of({ queue: this.queue })),
      ),
      typo: this.http.get<any>('/api/verification/typo-audit/full-scan/status').pipe(
        catchError(() => of({ job: null })),
      ),
    }).subscribe({
      next: (response) => {
        this.overview = response.overview.overview || this.createEmptyOverview();
        this.queue = response.queue.queue || this.queue;
        this.typoScanJob = response.typo.job || null;
        this.lastUpdated = new Date();
        this.loading = false;
        this.loadActiveViewDetails(true);
      },
      error: () => {
        this.errorMessage = 'Validation data could not be loaded.';
        this.loading = false;
      }
    });
  }

  reloadDashboard() {
    if (this.activeView === 'recovery') {
      this.recoveryRefreshToken += 1;
    }
    if (this.activeView === 'external') {
      this.externalRefreshToken += 1;
    }
    this.loadValidation();
  }

  invalidateExternalQueue() {
    this.externalRefreshToken += 1;
  }

  refreshOverviewTotals() {
    this.http.get<any>('/api/verification/intake-overview', {
      params: { includeDomains: 'false' },
    }).subscribe({
      next: (response) => {
        this.overview = response.overview || this.overview;
        this.lastUpdated = new Date();
      },
      error: () => {
        this.errorMessage = 'Validation totals could not be refreshed.';
      },
    });
  }

  startPendingValidation(request: { limit: number; skipSmtp: boolean }) {
    if (!confirm(`Queue up to ${request.limit} pending emails for internal validation?`)) {
      return;
    }

    this.actionLoading = 'validation';
    this.actionMessage = '';
    this.errorMessage = '';

    this.http.post<any>('/api/verification/start', {
      limit: request.limit,
      skipSmtp: request.skipSmtp,
    }).subscribe({
      next: (response) => {
        this.actionMessage = `Queued ${response.jobsAdded || 0} pending emails for validation.`;
        this.actionLoading = '';
        this.gateDetailsLoaded = false;
        this.loadValidation();
      },
      error: () => {
        this.errorMessage = 'Pending validation could not be started.';
        this.actionLoading = '';
      }
    });
  }

  refreshQueue() {
    this.actionLoading = 'refresh';
    forkJoin({
      queue: this.http.get<any>('/api/verification/queue-stats'),
      typo: this.http.get<any>('/api/verification/typo-audit/full-scan/status'),
    }).subscribe({
      next: (response) => {
        this.queue = response.queue.queue || this.queue;
        this.typoScanJob = response.typo.job || null;
        this.actionLoading = '';
        this.lastUpdated = new Date();
      },
      error: () => {
        this.errorMessage = 'Queue status could not be refreshed.';
        this.actionLoading = '';
      }
    });
  }

  getGateWorkflowLabel(): string {
    const active = Number(this.queue.active || 0);
    return active > 0 ? `${active} active` : 'Ready';
  }
  private createEmptyOverview(): IntakeOverview {
    return {
      totals: {
        emails: 0,
        pendingValidation: 0,
        safeToSend: 0,
        riskyOrReview: 0,
        doNotSend: 0,
        typoReview: 0,
        bounceInvalid: 0,
      },
      byStatus: {},
      topCommercialDomains: [],
    };
  }

  private createEmptySuppressionOverview(): SuppressionOverview {
    return {
      totals: {
        doNotSend: 0,
        elasticSuppressionRows: 0,
        elasticDoNotSendRows: 0,
        bounceAfterUnsubscribe: 0,
        gmailBounces: 0,
        gmailUnsubscribes: 0,
        gmailAbuse: 0,
        elasticEvents: 0,
      },
      doNotSendByReason: {},
      doNotSendBySource: {},
      elasticEventsByStatus: {},
      elasticEventsByReason: {},
      gmailByCategory: {},
    };
  }

  private setSuppressionOverview(overview: SuppressionOverview) {
    this.suppressionOverview = overview;
    this.doNotSendReasonRows = this.toMapRows(overview.doNotSendByReason, 6);
    this.doNotSendSourceRows = this.toMapRows(overview.doNotSendBySource, 6);
    this.elasticEventStatusRows = this.toMapRows(overview.elasticEventsByStatus, 6);
    this.elasticEventReasonRows = this.toMapRows(overview.elasticEventsByReason, 6);
    this.gmailSignalRows = this.toMapRows(overview.gmailByCategory, 6);
  }

  private toMapRows(map: Record<string, number>, limit: number): MapRow[] {
    return Object.entries(map || {})
      .map(([key, count]) => ({ key, count: Number(count || 0) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  private loadActiveViewDetails(force = false) {
    if (this.activeView === 'gate') {
      this.loadGateDetails(force);
      return;
    }

    if (this.activeView === 'audit') {
      this.loadAuditData(force);
    }
  }

  private loadGateDetails(force = false) {
    if (this.gateDetailsLoaded && !force) {
      return;
    }

    this.gateDetailsLoaded = true;
  }

  private loadAuditData(force = false) {
    if (this.auditLoaded && !force) {
      return;
    }

    forkJoin({
      overview: this.http.get<any>('/api/verification/intake-overview', {
        params: { includeDomains: 'false' },
      }).pipe(
        catchError(() => of({ overview: this.overview })),
      ),
      suppression: this.http.get<any>('/api/verification/suppression-overview').pipe(
        catchError(() => of({ overview: this.createEmptySuppressionOverview() })),
      ),
    }).subscribe((response) => {
      this.overview = response.overview.overview || this.overview;
      this.setSuppressionOverview(
        response.suppression.overview || this.createEmptySuppressionOverview(),
      );
      this.auditLoaded = true;
      this.lastUpdated = new Date();
    });
  }
}
