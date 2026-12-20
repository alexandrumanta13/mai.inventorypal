import { checkEmail } from '../template-editor/email-checks';
import {
  compileStudioDocumentToMjml,
  contrast,
  DEFAULT_BRAND_KITS,
  emailColors,
} from '../template-editor/studio-compiler.model';
import { buildStarter, TEMPLATE_STARTERS } from './template-starters';

describe('template starters', () => {
  const kit = DEFAULT_BRAND_KITS[0];
  const product = (sku: string, salePrice: number | null) => ({
    sku, title: sku, baseName: sku, type: 'simple', slug: sku, productUrl: `${kit.shopUrl}/${sku}`,
    imageUrl: 'https://x.ro/a.jpg', regularPrice: 100, salePrice, effectivePrice: salePrice || 100,
    discountPercent: 0, currency: 'RON', stock: 5, inStock: true, availableOnStore: true,
  });

  it('keep every text readable in every store', () => {
    for (const store of DEFAULT_BRAND_KITS) {
      for (const starter of TEMPLATE_STARTERS) {
        const c = emailColors(buildStarter(starter, store), store);
        for (const s of [c.white, c.soft, c.brand]) {
          for (const color of [s.text, s.muted, s.highlight]) {
            expect(contrast(color, s.bg)).withContext(`${store.shopName} ${starter.id}`).toBeGreaterThanOrEqual(4.5);
          }
          expect(contrast(s.buttonText, s.buttonBg)).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(c.onPrimary, c.primary)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(c.primaryText, '#ffffff')).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('promise nothing and never send text under 14px', () => {
    for (const starter of TEMPLATE_STARTERS) {
      const doc = buildStarter(starter, kit, [product('A', 80), product('B', null)]);
      const mjml = compileStudioDocumentToMjml(doc, kit);
      const words = JSON.stringify([starter.subject, starter.preheader, doc.blocks.map((b) => (b.type === 'products' ? '' : b))]);
      expect(words).withContext(starter.id).not.toMatch(/\d+\s*%|\d+\s*lei|gratuit|first_name/i);
      const sizes = [...mjml.matchAll(/font-size[:=]"?([\d.]+)px/g)].map((m) => Number(m[1]));
      expect(Math.min(...sizes)).withContext(starter.id).toBeGreaterThanOrEqual(14);
      expect(mjml).toContain('href="{{unsubscribe_url}}"');
    }
  });

  it('suggest only reduced products in sale models', () => {
    const sale = TEMPLATE_STARTERS.find((s) => s.id === 'reduceri')!;
    const mjml = compileStudioDocumentToMjml(buildStarter(sale, kit, [product('FULL', null), product('SALE', 80)]), kit);
    expect(mjml).not.toContain('FULL');
  });

  it('put only a matching picture beside a tip, and ask for one when the shop has none', () => {
    const guests = TEMPLATE_STARTERS.find((s) => s.id === 'camera-de-oaspeti')!;
    const named = (title: string) => ({ ...product(title, null), imageUrl: `https://x.ro/${title}.jpg` });
    const doc = buildStarter(guests, kit, ['Cuvertură', 'Altceva', 'Pernă', 'Lenjerie'].map(named));
    const rows = doc.blocks.filter((b) => b.type === 'text');
    expect(rows[1].heading).toContain('pernă');
    expect(rows[1].imageAlt).toBe('Pernă');
    expect(rows[2].imageUrl).toBe('');
    const warnings = checkEmail({ doc, subject: 'x', preheader: 'x', live: null }).map((c) => c.blockId);
    expect(warnings).toContain(rows[2].id);
    const mjml = compileStudioDocumentToMjml(doc, kit);
    expect(mjml).toContain('direction="rtl"');
    expect(mjml).toContain('alt="Pernă"');
    expect(mjml).toContain('Prosoape curate');
  });

  it('cannot be published while something is left to fill in', () => {
    const voucher = TEMPLATE_STARTERS.find((s) => s.id === 'voucher')!;
    const errors = checkEmail({
      doc: buildStarter(voucher, kit), subject: voucher.subject, preheader: voucher.preheader, live: new Map(),
    }).filter((c) => c.level === 'error').map((c) => c.text);
    expect(errors).toContain('Voucherul nu are cod.');
    expect(errors.some((e) => e.includes('[completează: data]'))).toBeTrue();
  });
});
