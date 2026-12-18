import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-verification-external-history',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './verification-external-history.component.html',
  styleUrls: ['./verification-external-history.component.scss'],
})
export class VerificationExternalHistoryComponent {
  @Input() batches: any[] = [];
  @Input() loading = false;

  @Output() refreshRequested = new EventEmitter<void>();

  batchTitle(batch: any): string {
    return batch.name || `ZeroBounce ${this.formatLabel(batch.sourceSegment)}`;
  }

  batchStatusLabel(batch: any): string {
    return this.hasMissingResponse(batch) ? 'Response unavailable' : this.formatLabel(batch.status);
  }

  batchStatusClass(batch: any): string {
    if (this.hasMissingResponse(batch)) {
      return 'ui-badge--pending';
    }
    if (batch.status === 'completed') {
      return 'ui-badge--success';
    }
    return batch.status === 'failed' ? 'ui-badge--danger' : 'ui-badge--pending';
  }

  statusRows(batch: any): Array<{ key: string; count: number }> {
    return Object.entries(batch.providerResponseSummary?.byStatus || {})
      .map(([key, count]) => ({ key, count: Number(count || 0) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }

  providerEmail(row: any): string {
    return row.address || row.email_address || row.email || '-';
  }

  private hasMissingResponse(batch: any): boolean {
    return Boolean(batch.errorMessage) && (!batch.providerResponseRows || batch.providerResponseRows.length === 0);
  }

  formatLabel(value: string): string {
    return String(value || 'unknown').replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());
  }
}
