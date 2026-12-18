import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, Observable, of } from 'rxjs';
import { GmailScanProgressComponent } from '../../shared/components/gmail-scan-progress.component';

interface EmailStats {
  total: number;
  byStatus: Record<string, number>;
}

interface QueueStats {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  total: number;
}

interface ImportJob {
  id: number;
  sourceType: string;
  status: string;
  importedEmails: number;
  duplicateEmails: number;
  createdAt: string;
  completedAt?: string;
}

interface SendEligibilityAnalytics {
  total: number;
  byEligibility: Record<string, number>;
  byReason: {
    reason: string;
    count: number;
    eligibility: string;
  }[];
  pendingOlderThan7Days: number;
  reviewNeedsAction: number;
}

interface GmailStatus {
  configured?: boolean;
  hasRefreshToken?: boolean;
  message?: string;
}

interface GmailScanStats {
  total: number;
  scanned: number;
  notScanned: number;
  byCategory: {
    unsubscribe: number;
    order: number;
    abuse: number;
    bounce: number;
    clean: number;
  };
  withNames: number;
  withMessageDate: number;
  recentScans: {
    last24h: number;
    last7days: number;
    last30days: number;
  };
}

interface AttentionItem {
  id: string;
  tone: 'danger' | 'warning' | 'neutral';
  title: string;
  detail: string;
  action?: string;
  link?: string;
  query?: Record<string, string>;
}

const VERIFY_BATCH = 1000;

const REASON_LABELS: Record<string, string> = {
  unsubscribed: 'Unsubscribed',
  invalid: 'Invalid address',
  bounce: 'Bounced',
  disposable: 'Disposable domain',
  typo_ignored: 'Typo correction rejected',
  typo_pending: 'Typo to confirm',
  typo_accepted_external_validation_required: 'Corrected, needs external check',
  role_based: 'Shared inbox (info@, office@)',
  unknown: 'Result unclear',
  risky: 'Risky',
  abuse_detected: 'Abuse report',
  low_quality_score: 'Low quality score',
};

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink, GmailScanProgressComponent],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss']
})
export class DashboardComponent implements OnInit {
  readonly states = [
    { key: 'safe_to_send', label: 'Safe to send', hint: 'verified' },
    { key: 'pending', label: 'Pending', hint: 'not decided yet' },
    { key: 'review', label: 'Review', hint: 'needs a decision' },
    { key: 'do_not_send', label: 'Do not send', hint: 'always excluded' },
  ];

  // null means "could not be loaded", which must never be shown as zero.
  stats: EmailStats | null = null;
  queue: QueueStats | null = null;
  sendEligibility: SendEligibilityAnalytics | null = null;
  gmailStatus: GmailStatus | null = null;
  gmailScanStats: GmailScanStats | null = null;
  importJobs: ImportJob[] = [];
  importsLoaded = false;

  attention: AttentionItem[] = [];
  reasons: SendEligibilityAnalytics['byReason'] = [];
  unavailable: string[] = [];

  loading = true;
  actionLoading = false;
  errorMessage = '';
  actionMessage = '';
  lastUpdated: Date | null = null;

  constructor(private http: HttpClient) {}

  ngOnInit() {
    this.loadCockpit();
  }

  loadCockpit() {
    this.loading = true;
    this.errorMessage = '';
    const unavailable: string[] = [];
    const load = <T>(name: string, url: string): Observable<T | null> =>
      this.http.get<T>(url).pipe(
        catchError(() => {
          unavailable.push(name);
          return of(null);
        }),
      );

    forkJoin({
      stats: load<EmailStats>('verification totals', '/api/emails/stats'),
      queue: load<{ queue: QueueStats }>('verification queue', '/api/verification/queue-stats'),
      imports: load<{ jobs: ImportJob[] }>('imports', '/api/imports/jobs'),
      sendEligibility: load<SendEligibilityAnalytics>('send eligibility', '/api/emails/analytics/send-eligibility'),
      gmail: load<GmailStatus>('Gmail status', '/api/gmail/status'),
      gmailStats: load<{ stats: GmailScanStats }>('Gmail scan', '/api/gmail/scan/stats'),
    }).subscribe(({ stats, queue, imports, sendEligibility, gmail, gmailStats }) => {
      this.stats = stats;
      this.queue = queue?.queue ?? null;
      this.importsLoaded = imports !== null;
      this.importJobs = (imports?.jobs ?? []).slice(0, 6);
      this.sendEligibility = sendEligibility;
      this.gmailStatus = gmail;
      this.gmailScanStats = gmailStats?.stats ?? null;
      this.unavailable = unavailable;
      this.reasons = (sendEligibility?.byReason ?? [])
        .filter((reason) => reason.eligibility !== 'safe_to_send')
        .sort((a, b) => b.count - a.count)
        .slice(0, 6);
      this.attention = this.buildAttention();
      this.lastUpdated = new Date();
      this.loading = false;
    });
  }

  startPendingVerification() {
    this.actionLoading = true;
    this.actionMessage = '';
    this.http.post<{ message?: string }>('/api/verification/start', { limit: VERIFY_BATCH, skipSmtp: false }).subscribe({
      next: (result) => {
        this.actionLoading = false;
        this.actionMessage = result?.message || 'Verification started.';
        this.loadCockpit();
      },
      error: () => {
        this.actionLoading = false;
        this.errorMessage = 'Verification could not be started. Check the queue on the Validation page, then try again.';
      }
    });
  }

  private buildAttention(): AttentionItem[] {
    const items: AttentionItem[] = [];
    const n = (value: number) => value.toLocaleString('en-US');
    const plural = (value: number, one: string, many: string) => `${n(value)} ${value === 1 ? one : many}`;

    if (this.queue?.failed) {
      items.push({
        id: 'failed-jobs',
        tone: 'danger',
        title: plural(this.queue.failed, 'verification job failed', 'verification jobs failed'),
        detail: 'Check the queue before you start another batch.',
        action: 'Open validation',
        link: '/verification',
      });
    }

    const failedImports = this.importJobs.filter((job) => job.status === 'failed').length;
    if (failedImports) {
      items.push({
        id: 'failed-imports',
        tone: 'danger',
        title: plural(failedImports, 'recent import failed', 'recent imports failed'),
        detail: 'New customers from that source may be missing.',
        action: 'Open imports',
        link: '/import',
      });
    }

    if (this.gmailStatus && !this.isGmailReady()) {
      items.push({
        id: 'gmail',
        tone: 'warning',
        title: 'Gmail is not connected',
        detail: this.gmailStatus.message || 'Replies, bounces and unsubscribe requests are not being read.',
      });
    }

    const review = this.getEligibilityCount('review');
    if (review) {
      items.push({
        id: 'review',
        tone: 'warning',
        title: plural(review, 'address needs a decision', 'addresses need a decision'),
        detail: 'They stay out of every campaign until reviewed.',
        action: 'Review addresses',
        link: '/emails',
        query: { eligibility: 'review' },
      });
    }

    // Same status the /verification/start endpoint picks from, not send eligibility.
    const pending = this.stats?.byStatus['pending'] ?? 0;
    if (pending) {
      const old = this.sendEligibility?.pendingOlderThan7Days;
      items.push({
        id: 'pending',
        tone: 'neutral',
        title: plural(pending, 'address not verified yet', 'addresses not verified yet'),
        detail: old
          ? `${n(old)} have been pending for more than 7 days.`
          : 'They stay out of campaigns until verified.',
        action: `Verify ${pending > VERIFY_BATCH ? 'next ' : ''}${n(Math.min(pending, VERIFY_BATCH))}`,
      });
    }

    return items;
  }

  isQueueBusy(): boolean {
    return !!this.queue && this.queue.waiting + this.queue.active > 0;
  }

  getEligibilityCount(eligibility: string): number {
    return this.sendEligibility?.byEligibility?.[eligibility] || 0;
  }

  share(count: number, total = this.sendEligibility?.total ?? 0): string {
    if (!total || !count) return '0%';
    const percent = (count / total) * 100;
    if (percent < 0.1) return '<0.1%';
    if (percent > 99.9 && count < total) return '>99.9%';
    return `${Number(percent.toFixed(1))}%`;
  }

  getEligibilityLabel(eligibility: string): string {
    return this.states.find((state) => state.key === eligibility)?.label ?? eligibility;
  }

  getReasonLabel(reason: string): string {
    const label = REASON_LABELS[reason] ?? reason.replace(/_/g, ' ');
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  getImportJobBadgeClass(status: string): string {
    const classes: Record<string, string> = {
      completed: 'ui-badge--success',
      running: 'ui-badge--info',
      pending: 'ui-badge--info',
      failed: 'ui-badge--danger'
    };

    return classes[status] || 'ui-badge--muted';
  }

  isGmailReady(): boolean {
    return !!(this.gmailStatus?.configured && this.gmailStatus?.hasRefreshToken);
  }

  getGmailScanCoverage(): string {
    return this.share(this.gmailScanStats?.scanned ?? 0, this.gmailScanStats?.total ?? 0);
  }
}
