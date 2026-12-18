import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface MarketingTemplateVersion {
  id: number;
  version: number;
  checksum: string;
  createdAt: string;
}

export interface MarketingTemplate {
  id: number;
  name: string;
  description: string | null;
  status: 'draft' | 'active' | 'archived';
  subject: string;
  preheader: string;
  builderProject: Record<string, unknown> | null;
  mjmlSource: string;
  compiledHtml: string | null;
  variablesSchema: Record<string, unknown> | null;
  currentVersion: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
  versions?: MarketingTemplateVersion[];
}

export interface CompileResult {
  html: string;
  errors: Array<{ message?: string; formattedMessage?: string }>;
  validation: TemplateContentValidation;
  renderedSubject: string;
  renderedPreheader: string;
}

export interface MergeTagDefinition {
  key: string;
  token: string;
  label: string;
  description: string;
  category: 'customer' | 'commerce' | 'system';
  sample: string;
  required?: boolean;
}

export interface TemplateContentIssue {
  code: string;
  severity: 'error' | 'warning';
  field: 'subject' | 'preheader' | 'content';
  message: string;
  token?: string;
}

export interface TemplateContentValidation {
  valid: boolean;
  errors: number;
  warnings: number;
  usedTags: string[];
  issues: TemplateContentIssue[];
}

export interface UpdateMarketingTemplate {
  revision?: number;
  name?: string;
  description?: string;
  subject?: string;
  preheader?: string;
  builderProject?: Record<string, unknown>;
  mjmlSource?: string;
  variablesSchema?: Record<string, unknown>;
}

export interface MarketingAsset {
  id: number;
  name: string;
  url: string;
  altText: string;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface CreateMarketingAsset {
  name: string;
  url: string;
  altText?: string;
}

export interface MarketingTestSend {
  id: number;
  templateId: number;
  templateRevision: number;
  templateVersion: number | null;
  recipient: string;
  requestedBy: string;
  provider: string;
  status: 'pending' | 'simulated' | 'sent' | 'blocked' | 'failed';
  renderedSubject: string;
  contentChecksum: string | null;
  providerMessageId: string | null;
  errorMessage: string | null;
  completedAt: string | null;
  createdAt: string;
}

@Injectable({ providedIn: 'root' })
export class MarketingTemplatesService {
  constructor(private readonly http: HttpClient) {}

  list(): Observable<MarketingTemplate[]> {
    return this.http.get<MarketingTemplate[]>('/api/marketing/templates');
  }

  mergeTags(): Observable<MergeTagDefinition[]> {
    return this.http.get<MergeTagDefinition[]>('/api/marketing/templates/merge-tags');
  }

  get(id: number): Observable<MarketingTemplate> {
    return this.http.get<MarketingTemplate>(`/api/marketing/templates/${id}`);
  }

  create(name: string): Observable<MarketingTemplate> {
    return this.http.post<MarketingTemplate>('/api/marketing/templates', { name });
  }

  update(id: number, payload: UpdateMarketingTemplate): Observable<MarketingTemplate> {
    return this.http.patch<MarketingTemplate>(`/api/marketing/templates/${id}`, payload);
  }

  compile(
    id: number,
    mjmlSource: string,
    subject: string,
    preheader: string,
  ): Observable<CompileResult> {
    return this.http.post<CompileResult>(`/api/marketing/templates/${id}/compile`, {
      mjmlSource,
      subject,
      preheader,
    });
  }

  validate(
    id: number,
    mjmlSource: string,
    subject: string,
    preheader: string,
  ): Observable<TemplateContentValidation> {
    return this.http.post<TemplateContentValidation>(
      `/api/marketing/templates/${id}/validate`,
      { mjmlSource, subject, preheader },
    );
  }

  publish(id: number): Observable<MarketingTemplateVersion> {
    return this.http.post<MarketingTemplateVersion>(
      `/api/marketing/templates/${id}/publish`,
      {},
    );
  }

  listAssets(): Observable<MarketingAsset[]> {
    return this.http.get<MarketingAsset[]>('/api/marketing/assets');
  }

  createAsset(payload: CreateMarketingAsset): Observable<MarketingAsset> {
    return this.http.post<MarketingAsset>('/api/marketing/assets', payload);
  }

  testSend(id: number, recipient: string): Observable<MarketingTestSend> {
    return this.http.post<MarketingTestSend>(
      `/api/marketing/templates/${id}/test-send`,
      { recipient },
    );
  }

  testSendHistory(id: number): Observable<MarketingTestSend[]> {
    return this.http.get<MarketingTestSend[]>(
      `/api/marketing/templates/${id}/test-sends`,
    );
  }
}
