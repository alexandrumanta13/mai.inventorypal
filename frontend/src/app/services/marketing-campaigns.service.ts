import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { MarketingTemplate, MarketingTemplateVersion } from './marketing-templates.service';

export type MarketingCampaignStatus =
  | 'draft'
  | 'ready'
  | 'scheduled'
  | 'sending'
  | 'paused'
  | 'completed'
  | 'cancelled';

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
  domainId?: number;
  shopDomain?: string;
  emailDomain?: string;
  acquisitionSource?: string;
  minQualityScore?: number;
  customerOnly?: boolean;
  marketingPermission?: MarketingPermissionFilter | '';
  orderedWithinDays?: number;
  notOrderedWithinDays?: number;
  minOrders?: number;
  maxOrders?: number;
  minTotalSpent?: number;
  maxTotalSpent?: number;
  minAverageOrderValue?: number;
  openedWithinDays?: number;
  clickedWithinDays?: number;
  city?: string;
  state?: string;
  includeSegmentIds?: number[];
  excludeSegmentIds?: number[];
  skipEmailedWithinDays?: number;
  confirmRiskySegments?: boolean;
  limit?: number;
}

export interface MarketingCampaign {
  id: number;
  name: string;
  status: MarketingCampaignStatus;
  domainId?: number | null;
  shopDomain?: string | null;
  templateId: number;
  templateVersionId: number;
  templateChecksum: string;
  audienceFilter: MarketingAudienceFilter | null;
  snapshotAt: string | null;
  snapshotCount: number;
  snapshotExcludedCount: number;
  snapshotSummary?: Partial<MarketingAudiencePreview> | null;
  dryRunAt: string | null;
  dryRunEligibleCount: number;
  dryRunSuppressedCount: number;
  scheduledAt?: string | null;
  scheduleTimezone?: string | null;
  batchSize?: number;
  batchIntervalSeconds?: number;
  sentCount?: number;
  deliveredCount?: number;
  uniqueOpenCount?: number;
  uniqueClickCount?: number;
  hardBounceCount?: number;
  softBounceCount?: number;
  complaintCount?: number;
  unsubscribeCount?: number;
  pausedReason?: string | null;
  revision: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  template: MarketingTemplate;
  templateVersion: MarketingTemplateVersion;
}

export interface SegmentBreakdownItem {
  segmentId: number;
  name: string;
  total: number;
  unique: number;
  isRiskyName: boolean;
}

export interface MarketingAudiencePreview {
  filter: Record<string, any>;
  total: number;
  eligible: number;
  technicallySafe?: number;
  excluded: number;
  snapshotSize: number;
  overLimitCount?: number;
  withoutPermissionCount?: number;
  skippedRecentEmailCount?: number;
  excludedBySegmentsCount?: number;
  byEligibility: Record<'safe_to_send' | 'review' | 'pending' | 'do_not_send', number>;
  byPermission?: Record<string, number>;
  permissionMarked?: number;
  segmentBreakdown?: SegmentBreakdownItem[];
  hasRiskySegments?: boolean;
  riskySegments?: Array<{ segmentId: number; name: string; sourceLabel: string | null }>;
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

export interface SegmentCondition {
  field: string;
  operator?: string;
  value: number | string | string[];
}

export interface MarketingSegmentPayload {
  name: string;
  domainId?: number;
  matchMode?: 'all' | 'any';
  sourceType?: 'rules' | 'manual_upload';
  sourceLabel?: string;
  conditions?: SegmentCondition[];
  emails?: string[];
  isLocked?: boolean;
}

export interface MarketingSegmentCount {
  total: number;
  safeToSend: number;
  unmatchedEmails?: number;
  isRiskyName: boolean;
}

export interface MarketingSegment {
  id: number;
  name: string;
  description: string | null;
  domainId: number | null;
  shopDomain: string | null;
  matchMode: 'all' | 'any';
  conditions: SegmentCondition[] | null;
  sourceType: 'rules' | 'manual_upload' | 'split';
  sourceLabel: string | null;
  isLocked: boolean;
  lockedAt: string | null;
  cachedCount: number;
  isRiskyName: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingSegmentTraceability {
  segmentId: number;
  isBatch: boolean;
  campaignsCount: number;
  lastCampaignId: number | null;
  lastCampaignName: string | null;
  lastCampaignStatus: string | null;
  lastUsedAt: string | null;
  lockedMembersTotal: number;
  activeSafeMembers: number;
  cleanedPostSendMembers: number;
  confirmedActiveMembers: number;
}

export interface DomainWarmupState {
  id: number;
  domainId: number;
  shopDomain: string;
  warmupStage: number;
  dailyCap: number;
  sentTodayCount: number;
  sentTodayDate: string | null;
  maxUnengagedSharePercent: number;
  autoAdvanceEnabled: boolean;
  circuitTrippedAt: string | null;
  circuitTrippedReason: string | null;
}

export interface CampaignResultsReport {
  campaignId: number;
  status: string;
  shopDomain: string;
  snapshotCount: number;
  simulated: number;
  suppressed: number;
  sent: number;
  delivered: number;
  uniqueOpens: number;
  totalOpens: number;
  uniqueClicks: number;
  totalClicks: number;
  unsubscribes: number;
  complaints: number;
  hardBounces: number;
  softBounces: number;
  pausedReason: string | null;
  attributionConfigured: boolean;
  attribution: {
    windowDays: number;
    lastClick: { orders: number; revenueRon: number; revenuePer1000SentRon: number };
    viewThroughOpen: { orders: number; revenueRon: number };
    combinedOpenOrClick: { orders: number; revenueRon: number; revenuePer1000SentRon: number };
  };
  hygiene?: {
    confirmedActiveCount: number;
    cleanedHardBounceCount: number;
    quarantinedSoftBounceCount: number;
    repeatedSoftBounceBlockedCount: number;
    unsubscribedStoreCount: number;
    complainedGlobalCount: number;
    recoveryCandidatesCount: number;
  };
}

export interface OpensByHourResponse {
  timezone: string;
  totalEvents: number;
  recommendedHour: number;
  recommendedLabel: string;
  hours: Array<{ hour: number; label: string; opens: number; clicks: number }>;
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

  create(
    name: string,
    templateId: number,
    domainId?: number,
  ): Observable<MarketingCampaign> {
    return this.http.post<MarketingCampaign>('/api/marketing/campaigns', {
      name,
      templateId,
      ...(domainId ? { domainId } : {}),
    });
  }

  updateDraft(
    id: number,
    payload: {
      revision: number;
      name?: string;
      domainId?: number | null;
      templateId?: number;
      audienceFilter?: MarketingAudienceFilter | null;
      confirmRiskySegments?: boolean;
    },
  ): Observable<MarketingCampaign> {
    return this.http.patch<MarketingCampaign>(`/api/marketing/campaigns/${id}`, payload);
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

  schedule(
    id: number,
    payload: {
      scheduledAt?: string;
      scheduleTimezone?: string;
      batchSize?: number;
      batchIntervalSeconds?: number;
      rehearsal?: boolean;
    },
  ): Observable<any> {
    return this.http.post(`/api/marketing/campaigns/${id}/schedule`, payload);
  }

  pause(id: number): Observable<MarketingCampaign> {
    return this.http.post<MarketingCampaign>(`/api/marketing/campaigns/${id}/pause`, {});
  }

  cancel(id: number): Observable<MarketingCampaign> {
    return this.http.post<MarketingCampaign>(`/api/marketing/campaigns/${id}/cancel`, {});
  }

  results(id: number): Observable<CampaignResultsReport> {
    return this.http.get<CampaignResultsReport>(`/api/marketing/campaigns/${id}/results`);
  }

  listSegments(domainId?: number): Observable<MarketingSegment[]> {
    let params = new HttpParams();
    if (domainId) params = params.set('domainId', String(domainId));
    return this.http.get<MarketingSegment[]>('/api/marketing/segments', { params });
  }

  segmentTraceability(domainId?: number): Observable<MarketingSegmentTraceability[]> {
    let params = new HttpParams();
    if (domainId) params = params.set('domainId', String(domainId));
    return this.http.get<MarketingSegmentTraceability[]>(
      '/api/marketing/segments/traceability',
      { params },
    );
  }

  previewSegment(
    payload: Partial<MarketingSegmentPayload>,
  ): Observable<MarketingSegmentCount> {
    return this.http.post<MarketingSegmentCount>('/api/marketing/segments/preview', payload);
  }

  createSegment(payload: MarketingSegmentPayload): Observable<MarketingSegment> {
    return this.http.post<MarketingSegment>('/api/marketing/segments', payload);
  }

  updateSegment(
    id: number,
    payload: Partial<MarketingSegmentPayload>,
  ): Observable<MarketingSegment> {
    return this.http.patch<MarketingSegment>(`/api/marketing/segments/${id}`, payload);
  }

  splitSegment(
    id: number,
    payload: {
      batchSize?: number;
      parts?: number;
      maxBatches?: number;
      onlySafeToSend?: boolean;
      namePrefix?: string;
    },
  ): Observable<MarketingSegment[]> {
    return this.http.post<MarketingSegment[]>(`/api/marketing/segments/${id}/split`, payload);
  }

  deleteSegment(id: number): Observable<{ deleted: true; id: number }> {
    return this.http.delete<{ deleted: true; id: number }>(`/api/marketing/segments/${id}`);
  }

  listWarmup(): Observable<DomainWarmupState[]> {
    return this.http.get<DomainWarmupState[]>('/api/marketing/warmup');
  }

  opensByHour(domainId?: number): Observable<OpensByHourResponse> {
    let params = new HttpParams();
    if (domainId) params = params.set('domainId', String(domainId));
    return this.http.get<OpensByHourResponse>('/api/marketing/analytics/opens-by-hour', {
      params,
    });
  }
}
