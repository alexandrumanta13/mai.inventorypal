import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { MarketingTemplate, MarketingTemplateVersion } from './marketing-templates.service';

export type MarketingCampaignStatus = 'draft' | 'ready' | 'paused' | 'completed' | 'cancelled';
export type MarketingRecipientStatus =
  | 'eligible'
  | 'simulated'
  | 'suppressed'
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'bounced'
  | 'complained'
  | 'unsubscribed'
  | 'failed';

export type MarketingPermissionFilter =
  | 'consented'
  | 'existing_customer_basis'
  | 'not_consented'
  | 'unknown';

export interface MarketingAudienceFilter {
  emailDomain?: string;
  acquisitionSource?: string;
  minQualityScore?: number;
  customerOnly?: boolean;
  marketingPermission?: MarketingPermissionFilter | '';
  limit?: number;
}

export interface MarketingCampaign {
  id: number;
  name: string;
  status: MarketingCampaignStatus;
  templateId: number;
  templateVersionId: number;
  templateChecksum: string;
  audienceFilter: MarketingAudienceFilter | null;
  snapshotAt: string | null;
  snapshotCount: number;
  snapshotExcludedCount: number;
  dryRunAt: string | null;
  dryRunEligibleCount: number;
  dryRunSuppressedCount: number;
  revision: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  template: MarketingTemplate;
  templateVersion: MarketingTemplateVersion;
}

export interface MarketingAudiencePreview {
  filter: Required<Omit<MarketingAudienceFilter, 'marketingPermission'>> & {
    emailDomain: string | null;
    acquisitionSource: string | null;
    marketingPermission: string | null;
  };
  total: number;
  eligible: number;
  technicallySafe?: number;
  excluded: number;
  snapshotSize: number;
  byEligibility: Record<'safe_to_send' | 'review' | 'pending' | 'do_not_send', number>;
  byPermission?: Record<string, number>;
  permissionMarked?: number;
}

export interface MarketingAudienceSnapshot {
  campaign: MarketingCampaign;
  preview: MarketingAudiencePreview;
  snapshotCount: number;
}

export interface MarketingCampaignRecipient {
  id: number;
  recipientEmail: string;
  customerId: number | null;
  emailDomain: string | null;
  acquisitionSource: string | null;
  verificationStatus: string;
  qualityScore: number;
  sendEligibilityAtSnapshot: string;
  doNotSendReasonAtSnapshot: string | null;
  lastValidationSource: string | null;
  lastValidationAt: string | null;
  marketingPermissionAtSnapshot?: string;
  status: MarketingRecipientStatus;
  currentSuppressionReason: string | null;
  snapshotAt: string;
}

export interface MarketingRecipientPage {
  rows: MarketingCampaignRecipient[];
  total: number;
  page: number;
  limit: number;
}

export interface MarketingDryRunResult {
  provider: 'noop';
  delivered: number;
  attemptedNow: number;
  eligible: number;
  simulated: number;
  suppressed: number;
}

@Injectable({ providedIn: 'root' })
export class MarketingCampaignsService {
  constructor(private readonly http: HttpClient) {}

  list(): Observable<MarketingCampaign[]> {
    return this.http.get<MarketingCampaign[]>('/api/marketing/campaigns');
  }

  get(id: number): Observable<MarketingCampaign> {
    return this.http.get<MarketingCampaign>(`/api/marketing/campaigns/${id}`);
  }

  create(name: string, templateId: number): Observable<MarketingCampaign> {
    return this.http.post<MarketingCampaign>('/api/marketing/campaigns', { name, templateId });
  }

  preview(id: number, filter: MarketingAudienceFilter): Observable<MarketingAudiencePreview> {
    return this.http.post<MarketingAudiencePreview>(
      `/api/marketing/campaigns/${id}/audience/preview`,
      filter,
    );
  }

  snapshot(id: number, filter: MarketingAudienceFilter): Observable<MarketingAudienceSnapshot> {
    return this.http.post<MarketingAudienceSnapshot>(
      `/api/marketing/campaigns/${id}/audience/snapshot`,
      filter,
    );
  }

  recipients(id: number, page = 1, limit = 50): Observable<MarketingRecipientPage> {
    const params = new HttpParams().set('page', page).set('limit', limit);
    return this.http.get<MarketingRecipientPage>(
      `/api/marketing/campaigns/${id}/recipients`,
      { params },
    );
  }

  dryRun(id: number): Observable<MarketingDryRunResult> {
    return this.http.post<MarketingDryRunResult>(
      `/api/marketing/campaigns/${id}/dry-run`,
      {},
    );
  }
}
