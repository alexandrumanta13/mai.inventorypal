import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BadRequestException } from '@nestjs/common';
import { MarketingAssetsService } from './marketing-assets.service';
import { getBrandKitByDomainId, STORE_BRAND_KITS } from './marketing-brand-kits';
import {
  compileStudioDocumentToMjml,
  createStarterStudioDocument,
  extractProductSkusFromStudioDoc,
  retargetStudioDocToStore,
} from './marketing-studio-compiler';
import { MarketingTemplateContentService } from './marketing-template-content.service';
import { MarketingTemplatesService } from './marketing-templates.service';

describe('Marketing Studio JSON -> MJML compiler, Brand Kits, Asset upload & Stock Guard', () => {
  const contentService = new MarketingTemplateContentService();
  const templatesService = new MarketingTemplatesService(
    null as any,
    null as any,
    null as any,
    contentService,
  );

  it('blocks unfinished [completează: ...] starter text until filled, then compiles strict-valid MJML across all 4 stores', async () => {
    for (const kit of STORE_BRAND_KITS) {
      const doc = createStarterStudioDocument(kit, `Campanie ${kit.shopName}`);
      const rawStarterMjml = compileStudioDocumentToMjml(doc, kit, {
        title: `Salut de la ${kit.shopName}`,
        preheader: kit.announcementText,
      });
      const starterValidation = contentService.validate({
        subject: 'Salut, {{first_name}}! Noutăți pe {{shop_name}}',
        preheader: 'Livrare rapidă din stoc propriu',
        mjmlSource: rawStarterMjml,
      });
      expect(starterValidation.valid).toBe(false);
      expect(starterValidation.issues).toContainEqual(
        expect.objectContaining({ code: 'unfinished_placeholder', field: 'content' }),
      );

      const hero = doc.blocks.find((b) => b.type === 'hero');
      if (hero && hero.type === 'hero') {
        hero.headline = 'Confort proaspăt pentru dormitorul tău';
        hero.surface = 'brand';
      }
      doc.theme.headingFont = 'serif';

      const mjml = compileStudioDocumentToMjml(doc, kit, {
        title: `Salut de la ${kit.shopName}`,
        preheader: kit.announcementText,
      });

      const validation = contentService.validate({
        subject: 'Salut, {{first_name}}! Noutăți pe {{shop_name}}',
        preheader: 'Livrare rapidă din stoc propriu',
        mjmlSource: mjml,
      });
      expect(validation.valid).toBe(true);
      expect(validation.errors).toBe(0);

      const renderedMjml = contentService.render(mjml, {}, kit.domainId);
      const compiled = await templatesService.compile(renderedMjml);
      expect(compiled.errors).toEqual([]);
      expect(compiled.html).toContain(kit.logoUrl);
      expect(compiled.html).toContain(kit.shopName);
      expect(compiled.html).toContain('Georgia');
      expect(Buffer.byteLength(compiled.html, 'utf8')).toBeLessThan(85_000);
    }
  });

  it('renders product discounts with UTM tags and retargets WooCommerce -> Shopify URLs & titles on clone', async () => {
    const fbaKit = getBrandKitByDomainId(1);
    const shopifyKit = getBrandKitByDomainId(5);
    const doc = createStarterStudioDocument(fbaKit, 'Oferta Finet Iarna');
    doc.theme.headingFont = 'serif';
    const prodBlock = doc.blocks.find((b) => b.type === 'products')!;
    if (prodBlock.type === 'products') {
      prodBlock.items = [
        {
          sku: 'FBA-182490',
          title: 'Lenjerie Finet Deluxe 6 Piese',
          slug: 'lenjerie-de-pat-bumbac-finet-cu-elastic-deluxe-6-piese-14699-c',
          imageUrl: 'https://fabricadeasternuturi.ro/wp-content/uploads/verde.png',
          productUrl:
            'https://fabricadeasternuturi.ro/magazin-asternuturi/lenjerie-de-pat-bumbac-finet-cu-elastic-deluxe-6-piese-14699-c/',
          regularPrice: 499,
          salePrice: 149,
          discountPercent: 70,
          stock: 120,
        },
      ];
    }

    expect(extractProductSkusFromStudioDoc(doc)).toEqual(['FBA-182490']);

    const wooMjml = compileStudioDocumentToMjml(doc, fbaKit);
    expect(wooMjml).toContain('-70%');
    expect(wooMjml).toContain('499 lei');
    expect(wooMjml).toContain('149 lei');
    expect(wooMjml).toContain('utm_source=mailpal&amp;utm_medium=email&amp;utm_campaign=oferta-finet-iarna');

    const retargeted = retargetStudioDocToStore(
      doc,
      shopifyKit,
      new Map([
        [
          'FBA-182490',
          {
            sku: 'FBA-182490',
            title: 'Lenjerie Finet Deluxe — Depozitul de Așternuturi',
            baseName: 'Lenjerie Finet Deluxe',
            type: 'simple',
            slug: 'lenjerie-de-pat-bumbac-finet-cu-elastic-deluxe-6-piese-14699-c',
            productUrl:
              'https://depozituldeasternuturi.ro/products/lenjerie-de-pat-bumbac-finet-cu-elastic-deluxe-6-piese-14699-c',
            imageUrl: 'https://fabricadeasternuturi.ro/wp-content/uploads/verde.png',
            regularPrice: 499,
            salePrice: 139,
            effectivePrice: 139,
            discountPercent: 72,
            currency: 'RON',
            stock: 85,
            inStock: true,
            availableOnStore: true,
          },
        ],
      ]),
      'Oferta Depozit Iarna',
    );

    expect(retargeted.domainId).toBe(5);
    expect(retargeted.shopDomain).toBe('depozituldeasternuturi.ro');
    expect(retargeted.theme.headingFont).toBe('serif');
    const clonedProdBlock = retargeted.blocks.find((b) => b.type === 'products')!;
    expect(clonedProdBlock.type === 'products' && clonedProdBlock.items[0]).toMatchObject({
      title: 'Lenjerie Finet Deluxe — Depozitul de Așternuturi',
      productUrl:
        'https://depozituldeasternuturi.ro/products/lenjerie-de-pat-bumbac-finet-cu-elastic-deluxe-6-piese-14699-c',
      salePrice: 139,
      discountPercent: 72,
    });

    const shopifyCompiled = await templatesService.compile(
      compileStudioDocumentToMjml(retargeted, shopifyKit),
    );
    expect(shopifyCompiled.errors).toEqual([]);
    expect(shopifyCompiled.html).toContain('depozituldeasternuturi.ro/products/');
  });

  it('validates real PNG magic bytes on asset upload and rejects disguised SVG/HTML payloads', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpal-assets-test-'));
    try {
      const repo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((v) => v),
        save: jest.fn(async (v) => ({ id: 11, ...v })),
      };
      const config = {
        get: jest.fn((key: string) => {
          if (key === 'MARKETING_ASSETS_STORAGE_DIR') return tmpDir;
          if (key === 'MARKETING_PUBLIC_APP_URL') return 'https://mailpal.inventorypal.ro';
          return undefined;
        }),
      };
      const assetsService = new MarketingAssetsService(repo as any, config as any);

      // 1x1 transparent PNG
      const validPngBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
      const saved = await assetsService.upload({
        name: 'Hero Banner',
        dataUrl: `data:image/png;base64,${validPngBase64}`,
        altText: 'Banner test',
      });
      expect(saved.url).toMatch(
        /^https:\/\/mailpal\.inventorypal\.ro\/api\/marketing\/assets\/files\/[a-f0-9]{32}\.png$/,
      );
      expect(saved.mimeType).toBe('image/png');

      const filename = saved.url.split('/').pop()!;
      const readBack = assetsService.readUploadedFile(filename);
      expect(readBack.mimeType).toBe('image/png');
      expect(readBack.buffer.length).toBeGreaterThan(20);

      // Disguised SVG pretending to be PNG
      const fakePngSvg = Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
      await expect(
        assetsService.upload({
          name: 'Malicious',
          dataUrl: `data:image/png;base64,${fakePngSvg}`,
        }),
      ).rejects.toThrow(BadRequestException);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('flags out-of-stock SKUs in checkStock()', async () => {
    const doc = createStarterStudioDocument(getBrandKitByDomainId(1), 'Stock test');
    const pBlock = doc.blocks.find((b) => b.type === 'products')!;
    if (pBlock.type === 'products') {
      pBlock.items = [
        {
          sku: 'FBA-OOS-1',
          title: 'Lenjerie Epuizată',
          imageUrl: '',
          productUrl: 'https://fabricadeasternuturi.ro',
          regularPrice: 200,
          salePrice: null,
          discountPercent: 0,
        },
      ];
    }

    const svc = new MarketingTemplatesService(
      {
        findOne: jest.fn().mockResolvedValue({
          id: 9,
          domainId: 1,
          builderProject: doc,
        }),
      } as any,
      null as any,
      null as any,
      contentService,
      {
        resolveBrandKit: jest.fn().mockResolvedValue(getBrandKitByDomainId(1)),
        searchProducts: jest.fn().mockResolvedValue({
          configured: true,
          shopDomain: 'fabricadeasternuturi.ro',
          platform: 'woocommerce',
          data: [
            {
              sku: 'FBA-OOS-1',
              title: 'Lenjerie Epuizată',
              stock: 0,
              inStock: false,
            },
          ],
        }),
      } as any,
    );

    const stock = await svc.checkStock(9);
    expect(stock.allInStock).toBe(false);
    expect(stock.outOfStock).toEqual([
      { sku: 'FBA-OOS-1', title: 'Lenjerie Epuizată', stock: 0 },
    ]);
  });

  it('compiles 1, 2, and 3 products per row with explicit column widths so trailing items do not stretch', async () => {
    const kit = getBrandKitByDomainId(1);
    const sampleItems = [1, 2, 3, 4].map((n) => ({
      sku: `FBA-COL-${n}`,
      title: `Lenjerie Finet Model ${n}`,
      slug: `lenjerie-finet-${n}`,
      imageUrl: `https://fabricadeasternuturi.ro/wp-content/uploads/prod-${n}.png`,
      productUrl: `https://fabricadeasternuturi.ro/magazin-asternuturi/lenjerie-finet-${n}/`,
      regularPrice: 299,
      salePrice: 149,
      discountPercent: 50,
      stock: 40,
    }));

    for (const [cols, expectedWidth] of [
      [1, '100%'],
      [2, '50%'],
      [3, '33.33%'],
    ] as const) {
      const doc = createStarterStudioDocument(kit, `Cols ${cols}`);
      const pBlock = doc.blocks.find((b) => b.type === 'products')!;
      if (pBlock.type === 'products') {
        pBlock.columns = cols;
        pBlock.items = sampleItems;
      }

      const mjml = compileStudioDocumentToMjml(doc, kit);
      expect(mjml).toContain(`<mj-column width="${expectedWidth}"`);
      if (cols === 1) {
        expect(mjml).toContain('width="420px"');
      }

      const compiled = await templatesService.compile(
        contentService.render(mjml, {}, kit.domainId),
      );
      expect(compiled.errors).toEqual([]);
      expect(compiled.html).toContain('Lenjerie Finet Model 4');
    }
  });

  it('compiles urgency banner, 2x2 categories grid, and custom product badges into strict MJML', async () => {
    const kit = getBrandKitByDomainId(1);
    const doc = createStarterStudioDocument(kit, 'Weekend Sale');
    const prodBlock = doc.blocks.find((b) => b.type === 'products')!;
    if (prodBlock.type === 'products') {
      prodBlock.items = [
        {
          sku: 'FBA-BEST-1',
          title: 'Lenjerie Finet Catifelat',
          imageUrl: 'https://fabricadeasternuturi.ro/wp-content/uploads/prod.png',
          productUrl: 'https://fabricadeasternuturi.ro/magazin-asternuturi/finet/',
          regularPrice: 399,
          salePrice: 149,
          discountPercent: 63,
          customBadge: '🔥 Best Seller',
        },
      ];
    }
    doc.blocks.splice(1, 0, {
      id: 'blk-urg',
      type: 'urgency',
      badge: '⏰ OFERTĂ LIMITATĂ',
      headline: 'Expiră Duminică la 23:59',
      subtext: 'Transport gratuit peste 299 lei',
      tone: 'warm',
    });
    doc.blocks.splice(3, 0, {
      id: 'blk-cats',
      type: 'categories',
      sectionTitle: 'Explorează pe categorii',
      items: [
        { label: 'Lenjerii Finet', subtitle: '6 piese', url: kit.shopUrl },
        { label: 'Bumbac Satinat', subtitle: 'Premium', url: kit.shopUrl },
      ],
    });
    doc.blocks.splice(4, 0, {
      id: 'blk-txt-img',
      type: 'text',
      heading: 'Țesătură densă de Pucioasa',
      body: 'Plăcută pe piele și rezistentă la spălări repetate.',
      align: 'left',
      ctaLabel: 'Descoperă materialul',
      ctaUrl: kit.shopUrl,
      imageUrl: 'https://fabricadeasternuturi.ro/wp-content/uploads/detaliu.png',
      imageAlt: 'Detaliu țesătură',
      imageSide: 'right',
    });

    const mjml = compileStudioDocumentToMjml(doc, kit);
    expect(mjml).toContain('🔥 Best Seller');
    expect(mjml).toContain('Expiră Duminică la 23:59');
    expect(mjml).toContain('Lenjerii Finet');
    expect(mjml).toContain('direction="rtl"');
    expect(mjml).toContain('width="42%"');

    const compiled = await templatesService.compile(
      contentService.render(mjml, {}, kit.domainId),
    );
    expect(compiled.errors).toEqual([]);
    expect(compiled.html).toContain('Best Seller');
  });
});
