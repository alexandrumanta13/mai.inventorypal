import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Domain } from '@modules/domains/entities/domain.entity';
import {
  getBrandKitByDomainId,
  getBrandKitByShopDomain,
  STORE_BRAND_KITS,
  StoreBrandKit,
} from './marketing-brand-kits';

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

export interface SearchCatalogProductsOptions {
  q?: string;
  domainId?: number;
  shopDomain?: string;
  skus?: string[];
  inStockOnly?: boolean;
  limit?: number;
}

@Injectable()
export class MarketingCatalogService {
  private readonly logger = new Logger(MarketingCatalogService.name);

  constructor(
    @Optional()
    private readonly configService?: ConfigService,
    @Optional()
    @InjectRepository(Domain)
    private readonly domainRepository?: Repository<Domain>,
  ) {}

  async listBrandKits(): Promise<StoreBrandKit[]> {
    if (!this.domainRepository?.find) {
      return [...STORE_BRAND_KITS];
    }
    const activeDomains = await this.domainRepository.find({
      where: { is_active: true },
      order: { id: 'ASC' },
    });
    if (!activeDomains.length) {
      return [...STORE_BRAND_KITS];
    }
    const activeSet = new Set(activeDomains.map((d) => d.domain_name.trim().toLowerCase()));
    const kits = STORE_BRAND_KITS.filter((kit) => activeSet.has(kit.shopDomain)).map((kit) => {
      const matched = activeDomains.find(
        (d) => d.domain_name.trim().toLowerCase() === kit.shopDomain,
      );
      return matched ? { ...kit, domainId: Number(matched.id) } : kit;
    });
    return kits.length ? kits : [...STORE_BRAND_KITS];
  }

  async resolveBrandKit(domainId?: number | null, shopDomain?: string | null): Promise<StoreBrandKit> {
    if (shopDomain) return getBrandKitByShopDomain(shopDomain);
    if (domainId && this.domainRepository?.findOne) {
      const found = await this.domainRepository.findOne({ where: { id: Number(domainId) } });
      if (found) {
        return {
          ...getBrandKitByShopDomain(found.domain_name),
          domainId: Number(found.id),
        };
      }
    }
    return getBrandKitByDomainId(domainId);
  }

  async searchProducts(options: SearchCatalogProductsOptions = {}): Promise<{
    configured: boolean;
    shopDomain: string;
    platform: string;
    data: SuppliKitCatalogProduct[];
  }> {
    const kit = await this.resolveBrandKit(options.domainId, options.shopDomain);
    const apiBase = this.getApiBaseUrl();
    const apiToken = this.getApiToken();

    if (!apiBase || !apiToken) {
      return {
        configured: false,
        shopDomain: kit.shopDomain,
        platform: kit.platform,
        data: [],
      };
    }

    const endpoint = new URL(`${apiBase}/products`);
    endpoint.searchParams.set('shopDomain', kit.shopDomain);
    if (options.q?.trim()) {
      endpoint.searchParams.set('q', options.q.trim());
    }
    if (options.skus?.length) {
      endpoint.searchParams.set('skus', options.skus.join(','));
    }
    if (options.inStockOnly !== undefined) {
      endpoint.searchParams.set('inStockOnly', options.inStockOnly ? 'true' : 'false');
    }
    if (options.limit) {
      endpoint.searchParams.set('limit', String(Math.min(60, Math.max(1, options.limit))));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(endpoint.toString(), {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiToken}`,
          'x-inventorypal-token': apiToken,
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        this.logger.warn(`SuppliKit product catalog responded HTTP ${response.status}`);
        return {
          configured: true,
          shopDomain: kit.shopDomain,
          platform: kit.platform,
          data: [],
        };
      }

      const payload: any = await response.json();
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      return {
        configured: true,
        shopDomain: payload?.shopDomain || kit.shopDomain,
        platform: payload?.platform || kit.platform,
        data: rows as SuppliKitCatalogProduct[],
      };
    } catch (error: any) {
      this.logger.warn(`SuppliKit product catalog fetch failed: ${error?.message || error}`);
      return {
        configured: true,
        shopDomain: kit.shopDomain,
        platform: kit.platform,
        data: [],
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private getApiBaseUrl(): string {
    const raw =
      this.configService?.get<string>('INVENTORYPAL_SYNC_API_URL')
      || process.env.INVENTORYPAL_SYNC_API_URL
      || '';
    return raw.trim().replace(/\/+$/, '');
  }

  private getApiToken(): string {
    return (
      this.configService?.get<string>('INVENTORYPAL_SYNC_API_TOKEN')
      || process.env.INVENTORYPAL_SYNC_API_TOKEN
      || ''
    ).trim();
  }
}
