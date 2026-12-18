import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';

interface BounceRecoverySummary {
  byStatus: Record<string, number>;
  pendingByReason: Record<string, number>;
}

interface BounceRecoveryCandidate {
  id: number;
  bouncedEmail: string;
  suggestedEmail: string;
  reason: 'domain_typo' | 'name_localpart_typo';
  confidence: 'high' | 'medium';
  status: 'pending' | 'approved' | 'ignored';
  source: string;
  bouncedAt?: string;
  createdAt: string;
  emailId?: number;
  customerId?: number;
  customerName?: string;
  currentEmailStatus?: string;
  existingSuggestedStatus?: string;
}

type RecoveryStatus = 'pending' | 'approved' | 'ignored';

@Component({
  selector: 'app-verification-recovery',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './verification-recovery.component.html',
  styleUrls: ['./verification-recovery.component.scss'],
})
export class VerificationRecoveryComponent implements OnChanges {
  @Input() refreshToken = 0;

  @Output() pendingCountChange = new EventEmitter<number>();
  @Output() externalQueueChanged = new EventEmitter<void>();

  summary: BounceRecoverySummary = {
    byStatus: {},
    pendingByReason: {},
  };
  candidates: BounceRecoveryCandidate[] = [];
  total = 0;
  readonly limit = 25;
  offset = 0;
  status: RecoveryStatus = 'pending';
  search = '';
  editingId: number | null = null;
  editedEmail = '';
  loading = false;
  actionLoading = '';
  errorMessage = '';
  actionMessage = '';

  constructor(private readonly http: HttpClient) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['refreshToken']) {
      this.refresh();
    }
  }

  refresh(preserveMessages = false): void {
    this.loading = true;
    if (!preserveMessages) {
      this.errorMessage = '';
    }

    forkJoin({
      summary: this.http.get<any>('/api/verification/bounce-recovery/summary'),
      list: this.http.get<any>(this.recoveryUrl()),
    }).subscribe({
      next: (response) => {
        this.summary = response.summary.summary || this.summary;
        this.total = Number(response.list.result?.total || 0);
        this.candidates = response.list.result?.items || [];
        this.pendingCountChange.emit(this.statusCount('pending'));
        this.loading = false;
        this.actionLoading = '';
      },
      error: () => {
        this.errorMessage = 'Bounce recovery could not be refreshed.';
        this.loading = false;
        this.actionLoading = '';
      },
    });
  }

  applyFilters(): void {
    this.offset = 0;
    this.refresh();
  }

  setStatus(status: RecoveryStatus): void {
    this.status = status;
    this.offset = 0;
    this.cancelEdit();
    this.refresh();
  }

  movePage(direction: -1 | 1): void {
    const nextOffset = this.offset + direction * this.limit;
    this.offset = Math.max(0, Math.min(nextOffset, Math.max(this.total - 1, 0)));
    this.cancelEdit();
    this.refresh();
  }

  approve(candidate: BounceRecoveryCandidate): void {
    if (!confirm(`Use ${candidate.suggestedEmail} and queue it for validation?`)) {
      return;
    }

    this.runAction(
      `approve-${candidate.id}`,
      `/api/verification/bounce-recovery/${candidate.id}/approve`,
      { note: 'Suggestion accepted from Bounce recovery UI' },
      (response) => {
        if (!response.result?.approved) {
          this.errorMessage = response.result?.reason || `Could not approve candidate #${candidate.id}.`;
          return false;
        }
        const queued = response.result?.validationQueued ? 'Queued for validation.' : 'Validation was not queued.';
        this.actionMessage = `Approved recovery candidate #${candidate.id}. ${queued}`;
        return true;
      },
      `Could not approve candidate #${candidate.id}.`,
    );
  }

  keepOriginal(candidate: BounceRecoveryCandidate): void {
    if (!confirm(`Keep ${candidate.bouncedEmail} as the recovery email and send it to the external validation queue?`)) {
      return;
    }

    this.actionLoading = `original-${candidate.id}`;
    this.clearMessages();

    this.http.post<any>(`/api/verification/bounce-recovery/${candidate.id}/take-original`, {
      note: 'Manual take-original decision from Bounce recovery UI',
    }).subscribe({
      next: (response) => {
        if (!response.result?.approved) {
          this.errorMessage = response.result?.reason || `Could not take original for candidate #${candidate.id}.`;
          this.actionLoading = '';
          return;
        }

        const external = response.result?.externalValidationRequired
          ? 'Added to external validation queue.'
          : 'Kept protected status; not queued for external validation.';
        this.actionMessage = `Accepted original ${response.result.originalEmail}. ${external}`;
        this.externalQueueChanged.emit();
        this.refresh(true);
      },
      error: (error) => {
        this.errorMessage = error?.error?.message || `Could not take original for candidate #${candidate.id}.`;
        this.actionLoading = '';
      },
    });
  }

  startEdit(candidate: BounceRecoveryCandidate): void {
    this.editingId = candidate.id;
    this.editedEmail = candidate.suggestedEmail || '';
    this.clearMessages();
  }

  cancelEdit(): void {
    this.editingId = null;
    this.editedEmail = '';
  }

  saveSuggestion(candidate: BounceRecoveryCandidate): void {
    const suggestedEmail = this.editedEmail.trim().toLowerCase();
    if (!suggestedEmail || !suggestedEmail.includes('@')) {
      this.errorMessage = 'Enter a valid suggested email before saving.';
      return;
    }

    this.actionLoading = `edit-${candidate.id}`;
    this.clearMessages();
    this.http.post<any>(`/api/verification/bounce-recovery/${candidate.id}/suggestion`, {
      suggestedEmail,
      note: 'Manual suggestion edit from Bounce recovery UI',
    }).subscribe({
      next: (response) => {
        if (!response.result?.updated) {
          this.errorMessage = response.result?.reason || `Could not update candidate #${candidate.id}.`;
          this.actionLoading = '';
          return;
        }

        this.approveEditedSuggestion(candidate, suggestedEmail);
      },
      error: () => {
        this.errorMessage = `Could not update candidate #${candidate.id}.`;
        this.actionLoading = '';
      },
    });
  }

  markDoNotSend(candidate: BounceRecoveryCandidate): void {
    if (!confirm(`Mark ${candidate.suggestedEmail} as do not send? This removes it from marketing eligibility.`)) {
      return;
    }

    this.runAction(
      `ignore-${candidate.id}`,
      `/api/verification/bounce-recovery/${candidate.id}/ignore`,
      { note: 'Marked do not send from Bounce recovery UI' },
      (response) => {
        if (!response.result?.ignored) {
          this.errorMessage = response.result?.reason || `Could not mark candidate #${candidate.id} as do not send.`;
          return false;
        }
        this.actionMessage = `Marked candidate #${candidate.id} as do not send.`;
        return true;
      },
      `Could not mark candidate #${candidate.id} as do not send.`,
    );
  }

  statusCount(status: RecoveryStatus): number {
    return Number(this.summary.byStatus?.[status] || 0);
  }

  reasonCount(reason: BounceRecoveryCandidate['reason']): number {
    return Number(this.summary.pendingByReason?.[reason] || 0);
  }

  pageLabel(): string {
    if (!this.total) {
      return '0 - 0 / 0';
    }

    return `${this.offset + 1} - ${Math.min(this.offset + this.limit, this.total)} / ${this.total}`;
  }

  reasonLabel(reason: BounceRecoveryCandidate['reason']): string {
    return reason === 'name_localpart_typo' ? 'Name typo' : 'Domain typo';
  }

  resolutionLabel(candidate: BounceRecoveryCandidate): string {
    if (candidate.status === 'approved') {
      return 'Accepted for validation';
    }
    if (candidate.status === 'ignored') {
      return 'Do not send';
    }
    return candidate.existingSuggestedStatus
      ? this.formatLabel(candidate.existingSuggestedStatus)
      : 'Awaiting decision';
  }

  formatLabel(value: string): string {
    return String(value || 'unknown')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (match) => match.toUpperCase());
  }

  trackCandidate(_: number, candidate: BounceRecoveryCandidate): number {
    return candidate.id;
  }

  private runAction(
    key: string,
    url: string,
    body: Record<string, unknown>,
    onSuccess: (response: any) => boolean,
    errorMessage: string,
  ): void {
    this.actionLoading = key;
    this.clearMessages();
    this.http.post<any>(url, body).subscribe({
      next: (response) => {
        if (!onSuccess(response)) {
          this.actionLoading = '';
          return;
        }
        this.refresh(true);
      },
      error: () => {
        this.errorMessage = errorMessage;
        this.actionLoading = '';
      },
    });
  }

  private recoveryUrl(): string {
    const params = new URLSearchParams({
      status: this.status,
      limit: String(this.limit),
      offset: String(this.offset),
    });
    if (this.search.trim()) {
      params.set('search', this.search.trim());
    }
    return `/api/verification/bounce-recovery?${params.toString()}`;
  }

  private approveEditedSuggestion(candidate: BounceRecoveryCandidate, suggestedEmail: string): void {
    this.http.post<any>(`/api/verification/bounce-recovery/${candidate.id}/approve`, {
      note: 'Manual suggestion edited and accepted from Bounce recovery UI',
    }).subscribe({
      next: (response) => {
        if (!response.result?.approved) {
          this.errorMessage = `Correction saved, but it could not be accepted: ${response.result?.reason || 'unknown reason'}`;
          this.actionLoading = '';
          this.cancelEdit();
          this.refresh(true);
          return;
        }

        const queued = response.result?.validationQueued ? 'Queued for validation.' : 'Validation was not queued.';
        this.actionMessage = `Saved and accepted ${suggestedEmail}. ${queued}`;
        this.cancelEdit();
        this.refresh(true);
      },
      error: () => {
        this.errorMessage = 'Correction saved, but it could not be accepted.';
        this.actionLoading = '';
        this.cancelEdit();
        this.refresh(true);
      },
    });
  }

  private clearMessages(): void {
    this.actionMessage = '';
    this.errorMessage = '';
  }
}
