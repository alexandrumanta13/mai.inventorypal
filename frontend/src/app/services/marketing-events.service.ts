import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

export type MarketingEventType = 'delivery' | 'bounce' | 'complaint' | 'unsubscribe';
export type MarketingEventProvider = 'internal' | 'ses' | 'sendgrid' | 'elastic_email' | 'manual';

export interface MarketingEvent {
  id: number;
  provider: MarketingEventProvider;
  providerEventId: string;
  providerMessageId: string | null;
  eventType: MarketingEventType;
  eventSubtype: string | null;
  campaignId: number | null;
  recipientId: number | null;
  deliveryAttemptId: number | null;
  emailId: number | null;
  recipientEmail: string;
  occurredAt: string;
  processingStatus: string;
  suppressionApplied: boolean;
  suppressionReason: string | null;
  emailStatusBefore: string | null;
  eligibilityBefore: string | null;
  reasonBefore: string | null;
  emailStatusAfter: string | null;
  eligibilityAfter: string | null;
  reasonAfter: string | null;
  createdAt: string;
}

export interface MarketingEventSummary {
  total: number;
  last24Hours: number;
  suppressionsApplied: number;
  byType: Record<string, number>;
  byProvider: Record<string, number>;
}

export interface MarketingEventPage {
  rows: MarketingEvent[];
  total: number;
  page: number;
  limit: number;
}

export interface UnsubscribePreview {
  status: 'active' | 'used';
  recipient: string;
  campaignId: number | null;
  domainId?: number | null;
  shopDomain?: string | null;
  shopName?: string | null;
  expiresAt: string;
  alreadyUnsubscribed: boolean;
}

export interface UnsubscribeResult {
  unsubscribed: boolean;
  alreadyUnsubscribed: boolean;
  recipient: string;
  domainId?: number | null;
  shopDomain?: string | null;
  shopName?: string | null;
}

export interface MarketingProviderStatus {
  provider: 'ses';
  mode: 'disabled' | 'sandbox' | 'production';
  sendEnabled: boolean;
  readyForSandbox: boolean;
  missingConfiguration: string[];
  region: string | null;
  fromEmail: string | null;
  configurationSet: string | null;
  snsTopics: number;
}

@Injectable({ providedIn: 'root' })
export class MarketingEventsService {
  constructor(private readonly http: HttpClient) {}

  summary(): Observable<MarketingEventSummary> {
    return this.http.get<MarketingEventSummary>('/api/marketing/events/summary');
  }

  providerStatus(): Observable<MarketingProviderStatus> {
    return this.http.get<MarketingProviderStatus>('/api/marketing/provider/status');
  }

  list(options: {
    eventType?: MarketingEventType | '';
    provider?: MarketingEventProvider | '';
    page?: number;
    limit?: number;
  } = {}): Observable<MarketingEventPage> {
    let params = new HttpParams()
      .set('page', options.page || 1)
      .set('limit', options.limit || 50);
    if (options.eventType) params = params.set('eventType', options.eventType);
    if (options.provider) params = params.set('provider', options.provider);
    return this.http.get<MarketingEventPage>('/api/marketing/events', { params });
  }

  unsubscribePreview(token: string): Observable<UnsubscribePreview> {
    return this.http.get<UnsubscribePreview>(`/api/marketing/unsubscribe/${token}`);
  }

  unsubscribe(token: string): Observable<UnsubscribeResult> {
    return this.http.post<UnsubscribeResult>(`/api/marketing/unsubscribe/${token}`, {});
  }
}
