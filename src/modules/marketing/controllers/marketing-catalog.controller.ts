import { Controller, Get, Query } from '@nestjs/common';
import { MarketingCatalogService } from '../services/marketing-catalog.service';

@Controller('marketing/catalog')
export class MarketingCatalogController {
  constructor(private readonly catalogService: MarketingCatalogService) {}

  @Get('brand-kits')
  listBrandKits() {
    return this.catalogService.listBrandKits();
  }

  @Get('products')
  searchProducts(
    @Query('q') q?: string,
    @Query('domainId') domainId?: string,
    @Query('shopDomain') shopDomain?: string,
    @Query('skus') skus?: string,
    @Query('inStockOnly') inStockOnly?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedSkus = skus
      ? skus.split(',').map((item) => item.trim()).filter(Boolean)
      : undefined;
    const parsedInStockOnly =
      inStockOnly === undefined || inStockOnly === ''
        ? undefined
        : ['1', 'true', 'yes'].includes(inStockOnly.trim().toLowerCase());

    return this.catalogService.searchProducts({
      q,
      domainId: domainId ? Number(domainId) : undefined,
      shopDomain,
      skus: parsedSkus,
      inStockOnly: parsedInStockOnly,
      limit: limit ? Number(limit) : undefined,
    });
  }
}
