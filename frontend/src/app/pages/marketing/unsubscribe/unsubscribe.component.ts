import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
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
  unavailable = false;
  confirmFailed = false;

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
      error: () => {
        this.unavailable = true;
        this.loading = false;
      },
    });
  }

  confirm(): void {
    if (this.submitting || this.completed) return;
    this.submitting = true;
    this.confirmFailed = false;
    this.eventsService.unsubscribe(this.token).subscribe({
      next: () => {
        this.completed = true;
        this.submitting = false;
      },
      error: (error: HttpErrorResponse) => {
        // 404 and 410 mean the link itself is dead; anything else is worth a retry.
        this.unavailable = [404, 410].includes(error.status);
        this.confirmFailed = !this.unavailable;
        this.submitting = false;
      },
    });
  }
}
