import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { VerificationExternalHistoryComponent } from './verification-external-history.component';

type RecoveryExportSegment = 'recovery_all' | 'recovery_domain_typo' | 'recovery_name_typo' | 'recovery_manual_edit';
type ZeroBounceSegment = 'smtp_failed_internal' | 'typo_resolved' | 'external_review';
type ExternalPane = 'queue' | 'history';

interface RecoveryExportPreview {
  segment: RecoveryExportSegment;
  batch: number;
  limit: number;
  offset: number;
  total: number;
  totalBatches: number;
  rows: Array<{
    email: string;
    originalEmail: string;
    emailId: number;
    exportDomain: string;
    segment: RecoveryExportSegment;
    verificationStatus: string;
    qualityScore: number;
    acquisitionSource: string;
    recoveryReason?: string;
    recoveryConfidence?: string;
    recoverySource?: string;
    sendEligibility?: string;
    doNotSendReason?: string;
  }>;
}

interface ExternalResultImportSummary {
  dryRun: boolean;
  provider: 'zerobounce' | 'neverbounce';
  received: number;
  processed: number;
  matched: number;
  missing: number;
  updated: number;
  byMappedStatus: Record<string, number>;
  rows: Array<Record<string, unknown>>;
}

interface ZeroBounceCredits {
  configured: boolean;
  credits: number | null;
  validKey: boolean | null;
}

interface ZeroBouncePreview {
  configured: boolean;
  validKey: boolean | null;
  segment: ZeroBounceSegment;
  limit: number;
  offset: number;
  search: string;
  total: number;
  estimatedCredits: number;
  credits: number | null;
  rows: Array<{
    id: number;
    email: string;
    originalEmail: string;
    verificationStatus: string;
    sendEligibility: string;
    doNotSendReason: string | null;
    lastValidationSource: string | null;
    lastValidationAt: string | null;
    source: string | null;
  }>;
}

interface ZeroBounceRunResult {
  dryRun: boolean;
  preview: ZeroBouncePreview;
  submitted: number;
  creditsBefore: number | null;
  importResult: ExternalResultImportSummary | null;
}

interface ExternalValidationBatchAudit {
  id: number;
  provider: string;
  status: string;
  sourceSegment: string;
  name: string | null;
  totalRecords: number;
  submittedRecords: number;
  processedRecords: number;
  validCount: number;
  invalidCount: number;
  riskyCount: number;
  unknownCount: number;
  errorMessage: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  submittedRows: Array<{
    id?: number;
    email: string;
    source?: string | null;
    verificationStatus?: string;
    sendEligibility?: string;
    doNotSendReason?: string | null;
  }>;
  providerResponseSummary: {
    rows?: number;
    errors?: number;
    byStatus?: Record<string, number>;
  } | null;
  providerResponseRows: Array<{
    address?: string;
    email_address?: string;
    email?: string;
    status?: string;
    sub_status?: string;
  }>;
  providerErrors: unknown[];
  metadata: {
    source?: string | null;
    segment?: string | null;
    creditsBefore?: number | null;
    submitted?: number;
    providerResponseReceivedAt?: string | null;
    failedAt?: string | null;
    error?: string | null;
  };
}

@Component({
  selector: 'app-verification-external',
  standalone: true,
  imports: [CommonModule, FormsModule, VerificationExternalHistoryComponent],
  templateUrl: './verification-external.component.html',
  styleUrls: ['./verification-external.component.scss'],
})
export class VerificationExternalComponent implements OnChanges {
  @Input() refreshToken = 0;

  @Output() creditsChange = new EventEmitter<number | null>();
  @Output() overviewChanged = new EventEmitter<void>();

  externalPane: ExternalPane = 'queue';
  showManualExternalFlow = false;
  actionLoading = '';
  actionMessage = '';
  errorMessage = '';

  recoveryExportSegment: RecoveryExportSegment = 'recovery_all';
  recoveryExportBatch = 1;
  recoveryExportLimit = 1000;
  recoveryExportPreview: RecoveryExportPreview | null = null;
  recoveryExportLoading = false;
  recoveryExportDownloading = false;

  externalImportProvider: 'zerobounce' | 'neverbounce' = 'zerobounce';
  externalImportCsv = '';
  externalImportPreview: ExternalResultImportSummary | null = null;
  externalImportLoading = false;

  zeroBounceCredits: ZeroBounceCredits = { configured: false, credits: null, validKey: null };
  zeroBounceSegment: ZeroBounceSegment = 'external_review';
  zeroBounceBulkCount = 500;
  zeroBouncePageSize = 25;
  zeroBouncePage = 1;
  zeroBounceSearch = '';
  zeroBounceAppliedSearch = '';
  selectedZeroBounceIds = new Set<number>();
  zeroBouncePreview: ZeroBouncePreview | null = null;
  zeroBounceRunResult: ZeroBounceRunResult | null = null;
  zeroBounceLoading = '';
  externalBatchAudit: ExternalValidationBatchAudit[] = [];
  private historyLoaded = false;

  constructor(private readonly http: HttpClient) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['refreshToken']) {
      this.loadWorkspace();
    }
  }

  setExternalPane(pane: ExternalPane): void {
    this.externalPane = pane;
    if (pane === 'history') {
      this.loadExternalHistory();
    }
  }

  toggleManualExternalFlow(): void {
    this.showManualExternalFlow = !this.showManualExternalFlow;
  }

  refreshZeroBounceCredits(): void {
    this.zeroBounceLoading = 'credits';
    this.errorMessage = '';
    this.http.get<any>('/api/verification/zerobounce/credits').subscribe({
      next: (response) => {
        this.setCredits(response.result || this.zeroBounceCredits);
        this.zeroBounceLoading = '';
      },
      error: () => {
        this.errorMessage = 'ZeroBounce credits could not be loaded.';
        this.zeroBounceLoading = '';
      },
    });
  }

  previewZeroBounceSegment(preserveMessage = false): void {
    this.zeroBounceLoading = 'preview';
    this.zeroBounceRunResult = preserveMessage ? this.zeroBounceRunResult : null;
    if (!preserveMessage) {
      this.clearMessages();
    }

    this.http.get<any>('/api/verification/zerobounce/segments/preview', {
      params: {
        segment: this.zeroBounceSegment,
        limit: String(this.normalizePageSize()),
        offset: String((this.zeroBouncePage - 1) * this.normalizePageSize()),
        search: this.zeroBounceAppliedSearch,
      },
    }).subscribe({
      next: (response) => {
        this.zeroBouncePreview = response.result || null;
        this.setCredits({
          configured: this.zeroBouncePreview?.configured || false,
          credits: this.zeroBouncePreview?.credits ?? this.zeroBounceCredits.credits,
          validKey: this.zeroBouncePreview?.validKey ?? this.zeroBounceCredits.validKey,
        });
        if (!preserveMessage) {
          this.actionMessage = `ZeroBounce queue loaded: ${this.zeroBouncePreview?.rows.length || 0} rows on this page.`;
        }
        this.zeroBounceLoading = '';
      },
      error: () => {
        this.errorMessage = 'ZeroBounce preview could not be loaded.';
        this.zeroBounceLoading = '';
      },
    });
  }

  runZeroBounceValidation(): void {
    const emailIds = Array.from(this.selectedZeroBounceIds);
    if (!emailIds.length) {
      this.errorMessage = 'Select the emails you want to validate first.';
      return;
    }
    if (this.zeroBounceCredits.credits !== null && emailIds.length > this.zeroBounceCredits.credits) {
      this.errorMessage = `The selection needs ${emailIds.length} credits, but the account has ${this.zeroBounceCredits.credits}.`;
      return;
    }

    const balance = this.zeroBounceCredits.credits === null ? 'unknown' : String(this.zeroBounceCredits.credits);
    if (!confirm(`Validate exactly ${emailIds.length} selected emails with ZeroBounce? Maximum cost: ${emailIds.length} credits. Current balance: ${balance}.`)) {
      return;
    }

    this.zeroBounceLoading = 'run';
    this.clearMessages();
    this.http.post<any>('/api/verification/zerobounce/validate', {
      segment: this.zeroBounceSegment,
      emailIds,
      dryRun: false,
    }).subscribe({
      next: (response) => {
        this.zeroBounceRunResult = response.result || null;
        this.externalImportPreview = this.zeroBounceRunResult?.importResult || this.externalImportPreview;
        this.actionMessage = `ZeroBounce processed ${this.zeroBounceRunResult?.submitted || 0} selected emails; ${this.zeroBounceRunResult?.importResult?.updated || 0} rows were updated.`;
        this.selectedZeroBounceIds.clear();
        this.historyLoaded = false;
        this.overviewChanged.emit();
        this.previewZeroBounceSegment(true);
      },
      error: (error) => {
        this.errorMessage = error?.error?.message || 'ZeroBounce validation could not be completed.';
        this.zeroBounceLoading = '';
      },
    });
  }

  exportZeroBounceCsv(): void {
    this.zeroBounceLoading = 'export';
    this.clearMessages();
    this.http.get('/api/verification/zerobounce/export-csv', {
      params: {
        segment: this.zeroBounceSegment,
        search: this.zeroBounceAppliedSearch,
      },
      responseType: 'blob',
      observe: 'response',
    }).subscribe({
      next: (response) => {
        const blob = response.body;
        if (!blob) {
          this.errorMessage = 'ZeroBounce CSV export returned empty data.';
          this.zeroBounceLoading = '';
          return;
        }
        const disposition = response.headers.get('content-disposition') || '';
        const filenameMatch = disposition.match(/filename="([^"]+)"/);
        const filename = filenameMatch?.[1] || `mailpal-zerobounce-${this.zeroBounceSegment}.csv`;
        const total = response.headers.get('x-export-total') || '';

        const url = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.URL.revokeObjectURL(url);

        this.actionMessage = `Downloaded ${filename}${total ? ` (${Number(total).toLocaleString()} real customer emails)` : ''}.`;
        this.zeroBounceLoading = '';
      },
      error: () => {
        this.errorMessage = 'ZeroBounce CSV export could not be downloaded.';
        this.zeroBounceLoading = '';
      },
    });
  }

  runZeroBounceBulkValidation(): void {
    const requested = Math.min(Math.max(Math.trunc(Number(this.zeroBounceBulkCount) || 500), 1), 2000);
    const available = this.zeroBounceCredits.credits;
    if (available !== null && available <= 0) {
      this.errorMessage = 'ZeroBounce has 0 available credits. Top up credits or use Export CSV.';
      return;
    }
    const effective = available !== null ? Math.min(requested, available) : requested;
    if (!confirm(`Auto-validate up to ${effective} customer emails in "${this.zeroBounceSegment}" via ZeroBounce API (in batches of 100)?`)) {
      return;
    }

    this.zeroBounceLoading = 'bulk';
    this.clearMessages();
    this.http.post<any>('/api/verification/zerobounce/validate-bulk', {
      segment: this.zeroBounceSegment,
      maxCount: effective,
      search: this.zeroBounceAppliedSearch,
    }).subscribe({
      next: (response) => {
        const res = response.result || {};
        this.actionMessage = `ZeroBounce bulk completed (${res.batchesRun || 0} batches): ${res.submitted || 0} submitted, ${res.updated || 0} updated. Remaining credits: ${res.creditsRemaining ?? 'unknown'}.`;
        this.selectedZeroBounceIds.clear();
        this.historyLoaded = false;
        this.overviewChanged.emit();
        this.refreshZeroBounceCredits();
        this.previewZeroBounceSegment(true);
      },
      error: (error) => {
        this.errorMessage = error?.error?.message || 'ZeroBounce bulk validation failed.';
        this.zeroBounceLoading = '';
      },
    });
  }

  excludeZeroBounceRow(row: ZeroBouncePreview['rows'][number]): void {
    if (!confirm(`Exclude ${row.email} from ZeroBounce validation and mark it as do-not-send?`)) {
      return;
    }

    this.zeroBounceLoading = `exclude-${row.id}`;
    this.clearMessages();
    this.http.post<any>('/api/verification/zerobounce/exclude', {
      emailId: row.id,
      note: 'Manual exclusion from ZeroBounce preview',
    }).subscribe({
      next: (response) => {
        this.actionMessage = `Excluded ${response.result?.email || row.email} from ZeroBounce validation.`;
        this.selectedZeroBounceIds.delete(row.id);
        this.overviewChanged.emit();
        this.previewZeroBounceSegment(true);
      },
      error: (error) => {
        this.errorMessage = error?.error?.message || `Could not exclude ${row.email}.`;
        this.zeroBounceLoading = '';
      },
    });
  }

  onZeroBounceSegmentChange(): void {
    this.zeroBouncePage = 1;
    this.zeroBounceSearch = '';
    this.zeroBounceAppliedSearch = '';
    this.zeroBouncePreview = null;
    this.zeroBounceRunResult = null;
    this.selectedZeroBounceIds.clear();
    this.previewZeroBounceSegment();
  }

  searchZeroBounceQueue(): void {
    this.zeroBounceAppliedSearch = this.zeroBounceSearch.trim();
    this.zeroBouncePage = 1;
    this.selectedZeroBounceIds.clear();
    this.previewZeroBounceSegment();
  }

  moveZeroBouncePage(delta: number): void {
    this.zeroBouncePage = Math.min(Math.max(this.zeroBouncePage + delta, 1), this.getZeroBounceTotalPages());
    this.previewZeroBounceSegment();
  }

  toggleZeroBounceRow(emailId: number, selected: boolean): void {
    if (selected && this.selectedZeroBounceIds.size >= 100) {
      this.errorMessage = 'A ZeroBounce batch can contain at most 100 emails.';
      return;
    }
    selected ? this.selectedZeroBounceIds.add(emailId) : this.selectedZeroBounceIds.delete(emailId);
  }

  toggleZeroBouncePage(selected: boolean): void {
    const rows = this.zeroBouncePreview?.rows || [];
    if (!selected) {
      rows.forEach((row) => this.selectedZeroBounceIds.delete(row.id));
      return;
    }
    rows.forEach((row) => {
      if (this.selectedZeroBounceIds.size < 100) {
        this.selectedZeroBounceIds.add(row.id);
      }
    });
  }

  selectZeroBouncePilot(): void {
    this.selectedZeroBounceIds.clear();
    (this.zeroBouncePreview?.rows || []).slice(0, 5).forEach((row) => this.selectedZeroBounceIds.add(row.id));
  }

  clearZeroBounceSelection(): void { this.selectedZeroBounceIds.clear(); }
  isZeroBounceRowSelected(emailId: number): boolean { return this.selectedZeroBounceIds.has(emailId); }
  isZeroBouncePageSelected(): boolean {
    const rows = this.zeroBouncePreview?.rows || [];
    return rows.length > 0 && rows.every((row) => this.selectedZeroBounceIds.has(row.id));
  }
  getZeroBounceSelectedCount(): number { return this.selectedZeroBounceIds.size; }
  getZeroBounceTotalPages(): number {
    return Math.max(Math.ceil(Number(this.zeroBouncePreview?.total || 0) / this.normalizePageSize()), 1);
  }
  getZeroBouncePageLabel(): string { return `Page ${this.zeroBouncePage} of ${this.getZeroBounceTotalPages()}`; }
  canValidateZeroBounceSelection(): boolean {
    const selected = this.getZeroBounceSelectedCount();
    return selected > 0 && selected <= 100 && this.zeroBounceCredits.configured
      && this.zeroBounceCredits.validKey !== false
      && (this.zeroBounceCredits.credits === null || selected <= this.zeroBounceCredits.credits);
  }

  refreshExternalValidationAudit(): void { this.loadExternalHistory(true); }

  getZeroBounceStatusRows(): Array<{ key: string; count: number }> {
    return this.mapRows(this.zeroBounceRunResult?.importResult?.byMappedStatus || {}, 8);
  }
  onRecoveryExportSegmentChange(): void {
    this.recoveryExportBatch = 1;
    this.recoveryExportPreview = null;
  }

  loadRecoveryExportPreview(): void {
    this.recoveryExportLoading = true;
    this.clearMessages();
    this.http.get<RecoveryExportPreview>('/api/emails/neverbounce/preview', {
      params: this.recoveryExportParams(),
    }).subscribe({
      next: (response) => {
        this.recoveryExportPreview = response;
        this.actionMessage = `Recovery export preview loaded: ${response.rows.length} rows in batch ${response.batch} of ${response.totalBatches || 1}.`;
        this.recoveryExportLoading = false;
      },
      error: () => {
        this.errorMessage = 'Recovery export preview could not be loaded.';
        this.recoveryExportLoading = false;
      },
    });
  }

  downloadRecoveryExportCsv(): void {
    this.recoveryExportDownloading = true;
    this.clearMessages();
    this.http.get('/api/emails/neverbounce/export.csv', {
      params: this.recoveryExportParams(),
      responseType: 'blob',
      observe: 'response',
    }).subscribe({
      next: (response) => {
        const blob = response.body || new Blob([], { type: 'text/csv' });
        const disposition = response.headers.get('content-disposition') || '';
        const filename = disposition.match(/filename="([^"]+)"/)?.[1] || this.recoveryExportFilename();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        window.URL.revokeObjectURL(url);
        this.actionMessage = `Downloaded ${filename}. Import the provider result after verification.`;
        this.recoveryExportDownloading = false;
      },
      error: () => {
        this.errorMessage = 'Recovery export CSV could not be downloaded.';
        this.recoveryExportDownloading = false;
      },
    });
  }

  previewExternalResultImport(): void { this.runExternalResultImport(true); }
  applyExternalResultImport(): void {
    if (confirm('Apply external validation results to email statuses and send eligibility?')) {
      this.runExternalResultImport(false);
    }
  }

  getRecoveryExportSegmentLabel(segment: RecoveryExportSegment): string {
    return ({
      recovery_all: 'All approved recovery',
      recovery_domain_typo: 'Domain typo recovery',
      recovery_name_typo: 'Name typo recovery',
      recovery_manual_edit: 'Manual edits',
    } as Record<RecoveryExportSegment, string>)[segment];
  }
  getExternalImportStatusRows(): Array<{ key: string; count: number }> {
    return this.mapRows(this.externalImportPreview?.byMappedStatus || {}, 8);
  }
  formatMapLabel(value: string): string {
    return String(value || 'unknown').replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());
  }

  private loadWorkspace(): void {
    this.zeroBounceLoading = 'credits';
    this.clearMessages();
    this.http.get<any>('/api/verification/zerobounce/credits').subscribe({
      next: (response) => {
        this.setCredits(response.result || this.zeroBounceCredits);
        this.previewZeroBounceSegment();
      },
      error: () => {
        this.zeroBounceLoading = '';
        this.errorMessage = 'ZeroBounce workspace could not be loaded.';
      },
    });
  }

  private loadExternalHistory(force = false): void {
    if (this.historyLoaded && !force) {
      return;
    }
    this.zeroBounceLoading = 'history';
    this.http.get<any>('/api/verification/external-validation-batches', {
      params: { provider: 'zerobounce', limit: '10' },
    }).subscribe({
      next: (response) => {
        this.externalBatchAudit = response.result || [];
        this.historyLoaded = true;
        this.zeroBounceLoading = '';
      },
      error: () => {
        this.errorMessage = 'ZeroBounce batch history could not be loaded.';
        this.zeroBounceLoading = '';
      },
    });
  }

  private runExternalResultImport(dryRun: boolean): void {
    if (!this.externalImportCsv.trim()) {
      this.errorMessage = 'Paste the external validation CSV before importing.';
      return;
    }
    this.externalImportLoading = true;
    this.clearMessages();
    this.http.post<any>(`/api/verification/external-results/${dryRun ? 'preview' : 'import'}`, {
      provider: this.externalImportProvider,
      csv: this.externalImportCsv,
      sourceSegment: 'bounce_recovery',
      batchName: `${this.externalImportProvider} recovery result import`,
    }).subscribe({
      next: (response) => {
        this.externalImportPreview = response.result || null;
        this.actionMessage = dryRun
          ? `External result preview ready: ${this.externalImportPreview?.matched || 0} matched rows.`
          : `External results imported: ${this.externalImportPreview?.updated || 0} email rows updated.`;
        this.externalImportLoading = false;
        if (!dryRun) {
          this.historyLoaded = false;
          this.overviewChanged.emit();
          this.previewZeroBounceSegment(true);
        }
      },
      error: () => {
        this.errorMessage = 'External validation results could not be processed.';
        this.externalImportLoading = false;
      },
    });
  }

  private setCredits(credits: ZeroBounceCredits): void {
    this.zeroBounceCredits = credits;
    this.creditsChange.emit(credits.credits);
  }
  private normalizePageSize(): number {
    return Math.min(Math.max(Math.floor(Number(this.zeroBouncePageSize) || 25), 1), 100);
  }
  private recoveryExportParams(): Record<string, string> {
    return {
      segment: this.recoveryExportSegment,
      batch: String(Math.max(Number(this.recoveryExportBatch) || 1, 1)),
      limit: String(Math.min(Math.max(Number(this.recoveryExportLimit) || 1000, 1), 1000)),
    };
  }
  private recoveryExportFilename(): string {
    return `external-validation-${this.recoveryExportSegment.replace(/_/g, '-')}-batch-${String(this.recoveryExportBatch).padStart(3, '0')}.csv`;
  }
  private mapRows(map: Record<string, number>, limit: number): Array<{ key: string; count: number }> {
    return Object.entries(map || {})
      .map(([key, count]) => ({ key, count: Number(count || 0) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }
  private clearMessages(): void {
    this.actionMessage = '';
    this.errorMessage = '';
  }
}
