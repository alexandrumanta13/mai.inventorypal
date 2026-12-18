import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

type SuppressionPane = 'reasons' | 'sources' | 'signals';
type MapRow = { key: string; count: number };

@Component({
  selector: 'app-verification-suppression',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './verification-suppression.component.html',
  styleUrls: ['./verification-suppression.component.scss'],
})
export class VerificationSuppressionComponent {
  @Input({ required: true }) overview!: any;
  @Input({ required: true }) suppression!: any;
  @Input() reasonRows: MapRow[] = [];
  @Input() sourceRows: MapRow[] = [];
  @Input() elasticRows: MapRow[] = [];
  @Input() gmailRows: MapRow[] = [];

  activePane: SuppressionPane = 'reasons';
  readonly statuses = ['pending', 'valid', 'risky', 'invalid', 'disposable', 'unsubscribed', 'unknown'];

  elasticShare(): number {
    const total = Number(this.suppression?.totals?.doNotSend || 0);
    const elastic = Number(this.suppression?.totals?.elasticDoNotSendRows || 0);
    return total ? Math.round((elastic / total) * 1000) / 10 : 0;
  }

  gmailSignalTotal(): number {
    const totals = this.suppression?.totals || {};
    return Number(totals.gmailBounces || 0) + Number(totals.gmailUnsubscribes || 0) + Number(totals.gmailAbuse || 0);
  }

  statusCount(status: string): number {
    return Number(this.overview?.byStatus?.[status] || 0);
  }

  label(value: string): string {
    return String(value || 'unknown').replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());
  }
}
