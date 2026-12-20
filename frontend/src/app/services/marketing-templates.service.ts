import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface MarketingTemplateVersion {
  id: number;
  version: number;
  subject: string;
  preheader: string;
  mjmlSource: string;
  checksum: string;
  createdAt: string;
}

export interface MarketingTemplate {
  id: number;
  name: string;
  description: string | null;
  domainId: number | null;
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
  htmlBytes?: number;
  gmailClipLimitBytes?: number;
  gmailClippingStatus?: 'safe' | 'warning' | 'clipped';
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
  htmlBytes?: number;
  gmailClippingStatus?: 'safe' | 'warning' | 'clipped';
}

export interface UpdateMarketingTemplate {
  revision?: number;
  domainId?: number | null;
  name?: string;
  description?: string;
  subject?: string;
  preheader?: string;
  /** null turns the template into code only. */
  builderProject?: Record<string, unknown> | null;
  mjmlSource?: string;
  variablesSchema?: Record<string, unknown>;
}

export interface CreateMarketingTemplate {
  name: string;
  domainId: number;
  subject: string;
  preheader: string;
  builderProject: Record<string, unknown>;
  mjmlSource: string;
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

export interface UploadMarketingAsset {
  name: string;
  dataUrl: string;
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

export interface StoreBrandKit {
  domainId: number;
  shopDomain: string;
  shopName: string;
  shopUrl: string;
  platform: 'woocommerce' | 'shopify';
  logoUrl: string;
  logoAlt: string;
  logoWidthPx: number;
  senderName: string;
  senderEmail: string;
  replyToEmail: string;
  supportEmail: string;
  supportPhone: string;
  primaryColor: string;
  accentColor: string;
  canvasBg: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  announcementText: string;
  benefits: [
    { title: string; subtitle: string },
    { title: string; subtitle: string },
    { title: string; subtitle: string },
  ];
  footerTagline: string;
}

export interface SuppliKitCatalogProduct {
  sku: string;
  title: string;
  baseName: string;
  type: string;
  slug: string | null;
  productUrl: string;
  imageUrl: string | null;
  regularPrice: number;
  salePrice: number | null;
  effectivePrice: number;
  discountPercent: number;
  currency: string;
  stock: number;
  inStock: boolean;
  availableOnStore: boolean;
}

export interface CatalogProductsResponse {
  configured: boolean;
  shopDomain: string;
  platform: string;
  data: SuppliKitCatalogProduct[];
}

export interface TemplateStockCheckResult {
  checkedSkus: number;
  allInStock: boolean;
  outOfStock: Array<{ sku: string; title: string; stock: number }>;
  lowStock: Array<{ sku: string; title: string; stock: number }>;
  products: SuppliKitCatalogProduct[];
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

  create(payload: CreateMarketingTemplate): Observable<MarketingTemplate> {
    return this.http.post<MarketingTemplate>('/api/marketing/templates', payload);
  }

  update(id: number, payload: UpdateMarketingTemplate): Observable<MarketingTemplate> {
    return this.http.patch<MarketingTemplate>(`/api/marketing/templates/${id}`, payload);
  }

  cloneToStore(
    id: number,
    targetDomainId: number,
    name?: string,
  ): Observable<MarketingTemplate> {
    return this.http.post<MarketingTemplate>(`/api/marketing/templates/${id}/clone`, {
      targetDomainId,
      ...(name?.trim() ? { name: name.trim() } : {}),
    });
  }

  checkStock(id: number): Observable<TemplateStockCheckResult> {
    return this.http.get<TemplateStockCheckResult>(`/api/marketing/templates/${id}/stock-check`);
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

  uploadAsset(payload: UploadMarketingAsset): Observable<MarketingAsset> {
    return this.http.post<MarketingAsset>('/api/marketing/assets/upload', payload);
  }

  listBrandKits(): Observable<StoreBrandKit[]> {
    return this.http.get<StoreBrandKit[]>('/api/marketing/catalog/brand-kits');
  }

  searchCatalogProducts(options: {
    q?: string;
    domainId?: number;
    skus?: string[];
    inStockOnly?: boolean;
    limit?: number;
  }): Observable<CatalogProductsResponse> {
    let params = new HttpParams();
    if (options.q?.trim()) params = params.set('q', options.q.trim());
    if (options.domainId) params = params.set('domainId', String(options.domainId));
    if (options.skus?.length) params = params.set('skus', options.skus.join(','));
    if (options.inStockOnly !== undefined) {
      params = params.set('inStockOnly', options.inStockOnly ? 'true' : 'false');
    }
    if (options.limit) params = params.set('limit', String(options.limit));
    return this.http.get<CatalogProductsResponse>('/api/marketing/catalog/products', { params });
  }

  testSend(
    id: number,
    recipient: string,
    deliverViaGmail = false,
  ): Observable<MarketingTestSend> {
    return this.http.post<MarketingTestSend>(
      `/api/marketing/templates/${id}/test-send`,
      { recipient, deliverViaGmail },
    );
  }

  testSendHistory(id: number): Observable<MarketingTestSend[]> {
    return this.http.get<MarketingTestSend[]>(
      `/api/marketing/templates/${id}/test-sends`,
    );
  }
}
