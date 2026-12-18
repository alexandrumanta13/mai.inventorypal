import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MarketingEventsService, UnsubscribePreview } from '../../../services/marketing-events.service';

@Component({
  selector: 'app-unsubscribe',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './unsubscribe.component.html',
  styleUrl: './unsubscribe.component.scss',
})
export class UnsubscribeComponent implements OnInit {
  token = '';
  preview: UnsubscribePreview | null = null;
  loading = true;
  submitting = false;
  completed = false;
  errorMessage = '';

  constructor(
    private readonly route: ActivatedRoute,
    private readonly eventsService: MarketingEventsService,
  ) {}

  ngOnInit(): void {
    this.token = this.route.snapshot.paramMap.get('token') || '';
    this.eventsService.unsubscribePreview(this.token).subscribe({
      next: (preview) => {
        this.preview = preview;
        this.completed = preview.alreadyUnsubscribed;
        this.loading = false;
      },
      error: (error) => {
        this.errorMessage = error?.error?.message || 'This unsubscribe link is not available.';
        this.loading = false;
      },
    });
  }

  confirm(): void {
    if (this.submitting || this.completed) return;
    this.submitting = true;
    this.errorMessage = '';
    this.eventsService.unsubscribe(this.token).subscribe({
      next: () => {
        this.completed = true;
        this.submitting = false;
      },
      error: (error) => {
        this.errorMessage = error?.error?.message || 'Unsubscribe could not be completed.';
        this.submitting = false;
      },
    });
  }
}
