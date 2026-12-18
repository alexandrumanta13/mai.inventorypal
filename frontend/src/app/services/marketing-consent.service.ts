import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

export type MarketingConsentState =
  | 'unknown'
  | 'not_consented'
  | 'consented'
  | 'existing_customer_basis'
  | 'objected'
  | 'unsubscribed'
  | 'legacy_unverified';

export type MarketingRecoveryAttribution = 'unattributed' | 'campaign_attributed';

export interface MarketingConsentSummary {
  totalEmails: number;
  marked: number;
  unmarked: number;
  byState: Record<string, number>;
  bySource: Record<string, number>;
  byShop: Record<string, number>;
  byPolicyVersion: Record<string, number>;
}

export interface MarketingConsentCurrentState {
  emailId: number;
  emailAddress: string;
  state: MarketingConsentState;
  legalBasis: string;
  source: string;
  lastEventId: number;
  shopDomain: string | null;
  policyVersion: string | null;
  evidenceAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingConsentEvent {
  id: number;
  emailId: number;
  emailAddress: string;
  customerId: number | null;
  action: string;
  resultingState: MarketingConsentState;
  legalBasis: string;
  source: string;
  sourceEventId: string;
  shopDomain: string | null;
  orderReference: string | null;
  policyVersion: string | null;
  noticeText: string | null;
  occurredAt: string;
  createdBy: string | null;
}

export interface MarketingConsentDetail {
  emailId: number;
  email: string;
  shopDomain?: string | null;
  state: MarketingConsentState;
  legalBasis: string;
  evidence: MarketingConsentCurrentState | null;
  states?: MarketingConsentCurrentState[];
  technicallySuppressed: boolean;
  suppressionReason: string | null;
}

export interface MarketingConsentPage {
  rows: MarketingConsentCurrentState[];
  total: number;
  page: number;
  limit: number;
}

export interface MarketingCustomerRecovery {
  id: number;
  emailId: number;
  customerId: number;
  emailAddress: string;
  recoveryType: string;
  orderSourceIdentifier: string;
  orderReference: string | null;
  shopDomain: string | null;
  permissionStateAtRecovery: MarketingConsentState;
  campaignId: number | null;
  campaignRecipientId: number | null;
  attributionStatus: MarketingRecoveryAttribution;
  occurredAt: string;
  createdAt: string;
}

export interface MarketingCustomerRecoveryPage {
  rows: MarketingCustomerRecovery[];
  total: number;
  page: number;
  limit: number;
}

export interface MarketingCustomerRecoverySummary {
  total: number;
  last30Days: number;
  byShop: Record<string, number>;
  byAttribution: Record<string, number>;
}

@Injectable({ providedIn: 'root' })
export class MarketingConsentService {
  constructor(private readonly http: HttpClient) {}

  summary(): Observable<MarketingConsentSummary> {
    return this.http.get<MarketingConsentSummary>('/api/marketing/consent/summary');
  }

  list(options: {
    search?: string;
    state?: MarketingConsentState | '';
    shopDomain?: string;
    page?: number;
    limit?: number;
  } = {}): Observable<MarketingConsentPage> {
    let params = new HttpParams()
      .set('page', options.page || 1)
      .set('limit', options.limit || 25);
    if (options.search?.trim()) params = params.set('search', options.search.trim());
    if (options.state) params = params.set('state', options.state);
    if (options.shopDomain) params = params.set('shopDomain', options.shopDomain);
    return this.http.get<MarketingConsentPage>('/api/marketing/consent', { params });
  }

  detail(emailId: number, shopDomain?: string): Observable<MarketingConsentDetail> {
    let params = new HttpParams();
    if (shopDomain?.trim()) params = params.set('shopDomain', shopDomain.trim());
    return this.http.get<MarketingConsentDetail>(`/api/marketing/consent/${emailId}`, { params });
  }

  history(emailId: number, shopDomain?: string): Observable<MarketingConsentEvent[]> {
    let params = new HttpParams();
    if (shopDomain?.trim()) params = params.set('shopDomain', shopDomain.trim());
    return this.http.get<MarketingConsentEvent[]>(`/api/marketing/consent/${emailId}/history`, { params });
  }

  recoverySummary(): Observable<MarketingCustomerRecoverySummary> {
    return this.http.get<MarketingCustomerRecoverySummary>(
      '/api/marketing/customer-recoveries/summary',
    );
  }

  recoveries(options: {
    search?: string;
    shopDomain?: string;
    attributionStatus?: MarketingRecoveryAttribution | '';
    page?: number;
    limit?: number;
  } = {}): Observable<MarketingCustomerRecoveryPage> {
    let params = new HttpParams()
      .set('page', options.page || 1)
      .set('limit', options.limit || 25);
    if (options.search?.trim()) params = params.set('search', options.search.trim());
    if (options.shopDomain) params = params.set('shopDomain', options.shopDomain);
    if (options.attributionStatus) {
      params = params.set('attributionStatus', options.attributionStatus);
    }
    return this.http.get<MarketingCustomerRecoveryPage>(
      '/api/marketing/customer-recoveries',
      { params },
    );
  }
}
