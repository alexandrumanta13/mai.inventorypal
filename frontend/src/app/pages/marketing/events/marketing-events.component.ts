import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import {
  MarketingEvent,
  MarketingEventProvider,
  MarketingEventSummary,
  MarketingEventType,
  MarketingEventsService,
  MarketingProviderStatus,
} from '../../../services/marketing-events.service';

@Component({
  selector: 'app-marketing-events',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './marketing-events.component.html',
  styleUrl: './marketing-events.component.scss',
})
export class MarketingEventsComponent implements OnInit {
  summary: MarketingEventSummary = {
    total: 0,
    last24Hours: 0,
    suppressionsApplied: 0,
    byType: {},
    byProvider: {},
  };
  providerStatus: MarketingProviderStatus | null = null;
  events: MarketingEvent[] = [];
  eventType: MarketingEventType | '' = '';
  provider: MarketingEventProvider | '' = '';
  total = 0;
  page = 1;
  limit = 50;
  loading = true;
  errorMessage = '';

  constructor(private readonly eventsService: MarketingEventsService) {}

  ngOnInit(): void {
    this.load(true);
  }

  load(includeSummary = false): void {
    this.loading = true;
    this.errorMessage = '';
    if (includeSummary) {
      forkJoin({
        summary: this.eventsService.summary(),
        page: this.eventsService.list(this.filters()),
        providerStatus: this.eventsService.providerStatus(),
      }).subscribe({
        next: ({ summary, page, providerStatus }) => {
          this.summary = summary;
          this.providerStatus = providerStatus;
          this.applyPage(page);
        },
        error: () => this.handleError(),
      });
      return;
    }
    this.eventsService.list(this.filters()).subscribe({
      next: (page) => this.applyPage(page),
      error: () => this.handleError(),
    });
  }

  applyFilters(): void {
    this.page = 1;
    this.load();
  }

  clearFilters(): void {
    this.eventType = '';
    this.provider = '';
    this.page = 1;
    this.load();
  }

  previousPage(): void {
    if (this.page <= 1) return;
    this.page -= 1;
    this.load();
  }

  nextPage(): void {
    if (this.page * this.limit >= this.total) return;
    this.page += 1;
    this.load();
  }

  count(type: MarketingEventType): number {
    return this.summary.byType[type] || 0;
  }

  label(value: string | null): string {
    return value ? value.replace(/_/g, ' ') : 'none';
  }

  transition(event: MarketingEvent): string {
    const before = this.label(event.eligibilityBefore);
    const after = this.label(event.eligibilityAfter);
    return before === after ? after : `${before} → ${after}`;
  }

  private filters() {
    return {
      eventType: this.eventType,
      provider: this.provider,
      page: this.page,
      limit: this.limit,
    };
  }

  private applyPage(result: { rows: MarketingEvent[]; total: number; page: number; limit: number }): void {
    this.events = result.rows;
    this.total = result.total;
    this.page = result.page;
    this.limit = result.limit;
    this.loading = false;
  }

  private handleError(): void {
    this.errorMessage = 'Delivery events could not be loaded.';
    this.loading = false;
  }
}
