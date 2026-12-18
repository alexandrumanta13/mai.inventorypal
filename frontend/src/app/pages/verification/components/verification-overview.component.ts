import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-verification-overview',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './verification-overview.component.html',
  styleUrls: ['./verification-overview.component.scss'],
})
export class VerificationOverviewComponent {
  @Input({ required: true }) totals!: {
    pendingValidation: number;
    doNotSend: number;
    riskyOrReview: number;
    typoReview: number;
    bounceInvalid: number;
  };
  @Input({ required: true }) queue!: {
    waiting: number;
    active: number;
    failed: number;
  };
  @Input() typoScanJob: any = null;
  @Input() actionLoading = '';

  @Output() refreshRequested = new EventEmitter<void>();
  @Output() validationRequested = new EventEmitter<{ limit: number; skipSmtp: boolean }>();

  validationLimit = 1000;
  skipSmtp = false;

  queuePressure(): number {
    const total = this.queue.waiting + this.queue.active + this.queue.failed;
    return total
      ? Math.min(100, Math.round(((this.queue.waiting + this.queue.active) / total) * 100))
      : 0;
  }

  typoScanLabel(): string {
    if (!this.typoScanJob) {
      return 'Idle';
    }

    if (this.typoScanJob.state === 'completed') {
      return 'Completed';
    }

    if (this.typoScanJob.state === 'active') {
      return 'Running';
    }

    return this.typoScanJob.state || 'Queued';
  }

  typoScanCount(scope: 'emails' | 'customers', key: 'scanned' | 'matches'): number {
    const progress = this.typoScanJob?.progress || this.typoScanJob?.result || {};
    return Number(progress?.[scope]?.[key] || 0);
  }

  queueBatch(): void {
    this.validationRequested.emit({
      limit: Math.min(Math.max(Number(this.validationLimit) || 1000, 1), 50000),
      skipSmtp: this.skipSmtp,
    });
  }
}
