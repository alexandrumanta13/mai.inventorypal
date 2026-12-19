import {
  StoreBrandKit,
  SuppliKitCatalogProduct,
} from '../../../services/marketing-templates.service';

export type StudioBlockType =
  | 'header'
  | 'hero'
  | 'urgency'
  | 'text'
  | 'products'
  | 'categories'
  | 'coupon'
  | 'benefits'
  | 'spacer'
  | 'footer';

export interface StudioHeaderBlock {
  id: string;
  type: 'header';
  showAnnouncement: boolean;
  announcementText: string;
  logoUrl: string;
  logoAlt: string;
  logoWidthPx: number;
  shopUrl: string;
}

export interface StudioHeroBlock {
  id: string;
  type: 'hero';
  eyebrow: string;
  headline: string;
  subheadline: string;
  imageUrl: string;
  imageAlt: string;
  ctaLabel: string;
  ctaUrl: string;
  align: 'left' | 'center';
}

export interface StudioTextBlock {
  id: string;
  type: 'text';
  heading: string;
  body: string;
  align: 'left' | 'center';
  ctaLabel: string;
  ctaUrl: string;
}

export interface StudioProductItem {
  sku: string;
  title: string;
  slug?: string | null;
  imageUrl: string;
  productUrl: string;
  regularPrice: number;
  salePrice: number | null;
  discountPercent: number;
  customBadge?: string;
  ctaLabel?: string;
  stock?: number;
}

export interface StudioProductsBlock {
  id: string;
  type: 'products';
  sectionTitle: string;
  sectionSubtitle: string;
  columns: 1 | 2 | 3;
  ctaLabel: string;
  showDiscountBadge: boolean;
  items: StudioProductItem[];
}

export interface StudioCouponBlock {
  id: string;
  type: 'coupon';
  headline: string;
  code: string;
  details: string;
  ctaLabel: string;
  ctaUrl: string;
}

export interface StudioBenefitsBlock {
  id: string;
  type: 'benefits';
  items: [
    { title: string; subtitle: string },
    { title: string; subtitle: string },
    { title: string; subtitle: string },
  ];
}

export interface StudioSpacerBlock {
  id: string;
  type: 'spacer';
  heightPx: number;
  showDivider: boolean;
}

export interface StudioFooterBlock {
  id: string;
  type: 'footer';
  tagline: string;
  contactLine: string;
  legalNote: string;
  unsubscribeLabel: string;
}

export interface StudioUrgencyBlock {
  id: string;
  type: 'urgency';
  badge: string;
  headline: string;
  subtext: string;
  tone: 'warm' | 'brand';
}

export interface StudioCategoryTile {
  label: string;
  subtitle: string;
  url: string;
}

export interface StudioCategoriesBlock {
  id: string;
  type: 'categories';
  sectionTitle: string;
  items: StudioCategoryTile[];
}

export type StudioBlock =
  | StudioHeaderBlock
  | StudioHeroBlock
  | StudioUrgencyBlock
  | StudioTextBlock
  | StudioProductsBlock
  | StudioCategoriesBlock
  | StudioCouponBlock
  | StudioBenefitsBlock
  | StudioSpacerBlock
  | StudioFooterBlock;

export interface StudioThemeOverrides {
  primaryColor?: string;
  accentColor?: string;
  canvasBg?: string;
  textColor?: string;
}

export interface StudioDocument {
  studioVersion: 1;
  domainId: number;
  shopDomain: string;
  utmCampaign: string;
  theme: StudioThemeOverrides;
  blocks: StudioBlock[];
}

export const DEFAULT_BRAND_KITS: StoreBrandKit[] = [
  {
    domainId: 1,
    shopDomain: 'fabricadeasternuturi.ro',
    shopName: 'Fabrica de Așternuturi',
    shopUrl: 'https://fabricadeasternuturi.ro',
    platform: 'woocommerce',
    logoUrl: 'https://fabricadeasternuturi.ro/wp-content/uploads/fba-logo_emails.png',
    logoAlt: 'Fabrica de Așternuturi',
    logoWidthPx: 180,
    senderName: 'Fabrica de Așternuturi',
    senderEmail: 'noutati@fabricadeasternuturi.ro',
    replyToEmail: 'office@fabricadeasternuturi.ro',
    supportEmail: 'office@fabricadeasternuturi.ro',
    supportPhone: '0371 232 454',
    primaryColor: '#1e3a5f',
    accentColor: '#b45309',
    canvasBg: '#f3f5f8',
    surfaceColor: '#ffffff',
    textColor: '#17233a',
    mutedTextColor: '#64748b',
    announcementText: 'Livrare rapidă în toată țara · Calitate verificată Pucioasa',
    benefits: [
      { title: 'Bumbac Pucioasa', subtitle: 'Țesături plăcute și rezistente' },
      { title: 'Livrare 24–48h', subtitle: 'Direct din depozitul propriu' },
      { title: 'Retur simplu 14 zile', subtitle: 'Fără bătăi de cap' },
    ],
    footerTagline: 'Lenjerii de pat, pilote și textile pentru casă din Pucioasa.',
  },
  {
    domainId: 2,
    shopDomain: 'fabrica-pucioasa.ro',
    shopName: 'Fabrica Pucioasa',
    shopUrl: 'https://fabrica-pucioasa.ro',
    platform: 'woocommerce',
    logoUrl: 'https://fabrica-pucioasa.ro/wp-content/uploads/logo-secondary4-pucioasa.png',
    logoAlt: 'Fabrica Pucioasa',
    logoWidthPx: 180,
    senderName: 'Fabrica Pucioasa',
    senderEmail: 'noutati@fabrica-pucioasa.ro',
    replyToEmail: 'office@fabrica-pucioasa.ro',
    supportEmail: 'office@fabrica-pucioasa.ro',
    supportPhone: '0371 232 454',
    primaryColor: '#0f766e',
    accentColor: '#0f766e',
    canvasBg: '#f1f6f5',
    surfaceColor: '#ffffff',
    textColor: '#162434',
    mutedTextColor: '#5f7082',
    announcementText: 'Oferte directe de fabrică · Stoc real în depozit',
    benefits: [
      { title: 'Tradiție Pucioasa', subtitle: 'Croieli atent finisate' },
      { title: 'Expediere rapidă', subtitle: 'Din stoc propriu verificat' },
      { title: 'Schimb & retur ușor', subtitle: 'Suport dedicat clienți' },
    ],
    footerTagline: 'Așternuturi și textile de casă la preț de producător.',
  },
  {
    domainId: 3,
    shopDomain: 'asternuturi-pucioasa.ro',
    shopName: 'Așternuturi Pucioasa',
    shopUrl: 'https://asternuturi-pucioasa.ro',
    platform: 'woocommerce',
    logoUrl: 'https://asternuturi-pucioasa.ro/wp-content/uploads/logo-secondary8-asternuturi-pucioasa.png',
    logoAlt: 'Așternuturi Pucioasa',
    logoWidthPx: 180,
    senderName: 'Așternuturi Pucioasa',
    senderEmail: 'noutati@asternuturi-pucioasa.ro',
    replyToEmail: 'office@asternuturi-pucioasa.ro',
    supportEmail: 'office@asternuturi-pucioasa.ro',
    supportPhone: '0371 232 454',
    primaryColor: '#7c2d12',
    accentColor: '#9a3412',
    canvasBg: '#f8f4f1',
    surfaceColor: '#ffffff',
    textColor: '#1f2430',
    mutedTextColor: '#6b7280',
    announcementText: 'Colecții noi pentru dormitor · Confort în fiecare noapte',
    benefits: [
      { title: 'Confort autentic', subtitle: 'Finet, damasc și bumbac satinat' },
      { title: 'Ambalare sigură', subtitle: 'Livrare prin curier rapid' },
      { title: 'Garanția calității', subtitle: '14 zile drept de retur' },
    ],
    footerTagline: 'Lenjerii pentru pat și accesorii de dormitor alese cu grijă.',
  },
  {
    domainId: 5,
    shopDomain: 'depozituldeasternuturi.ro',
    shopName: 'Depozitul de Așternuturi',
    shopUrl: 'https://depozituldeasternuturi.ro',
    platform: 'shopify',
    logoUrl: 'https://cdn.shopify.com/s/files/1/0951/2956/7612/t/2/assets/logo-secondary9-depozituldeasternuturi.png?v=1787078144',
    logoAlt: 'Depozitul de Așternuturi',
    logoWidthPx: 185,
    senderName: 'Depozitul de Așternuturi',
    senderEmail: 'noutati@depozituldeasternuturi.ro',
    replyToEmail: 'office@depozituldeasternuturi.ro',
    supportEmail: 'office@depozituldeasternuturi.ro',
    supportPhone: '0371 232 454',
    primaryColor: '#1e40af',
    accentColor: '#1d4ed8',
    canvasBg: '#f3f5fb',
    surfaceColor: '#ffffff',
    textColor: '#111827',
    mutedTextColor: '#6b7280',
    announcementText: 'Prețuri de depozit · Livrare rapidă din stoc propriu',
    benefits: [
      { title: 'Preț de depozit', subtitle: 'Selecții avantajoase zilnic' },
      { title: 'Stoc actualizat live', subtitle: 'Expediere imediată' },
      { title: 'Plată ramburs sau card', subtitle: 'Retur simplu în 14 zile' },
    ],
    footerTagline: 'Depozitul tău online de lenjerii și textile pentru casă.',
  },
];

export function isStudioDocument(value: unknown): value is StudioDocument {
  return Boolean(
    value
    && typeof value === 'object'
    && (value as any).studioVersion === 1
    && Array.isArray((value as any).blocks),
  );
}

export function nextBlockId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function slugifyUtm(value: string): string {
  return (
    String(value || 'newsletter')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'newsletter'
  );
}

export function createBlockOfType(type: StudioBlockType, kit: StoreBrandKit): StudioBlock {
  switch (type) {
    case 'header':
      return {
        id: nextBlockId('header'),
        type: 'header',
        showAnnouncement: true,
        announcementText: kit.announcementText,
        logoUrl: kit.logoUrl,
        logoAlt: kit.logoAlt,
        logoWidthPx: kit.logoWidthPx,
        shopUrl: kit.shopUrl,
      };
    case 'hero':
      return {
        id: nextBlockId('hero'),
        type: 'hero',
        eyebrow: 'OFERTĂ SPECIALĂ',
        headline: 'Modele noi în stoc pentru dormitorul tău',
        subheadline: 'Salut, {{first_name}}! Descoperă colecția nouă pregătită de {{shop_name}}.',
        imageUrl: '',
        imageAlt: kit.shopName,
        ctaLabel: 'Vezi colecția',
        ctaUrl: kit.shopUrl,
        align: 'center',
      };
    case 'urgency':
      return {
        id: nextBlockId('urgency'),
        type: 'urgency',
        badge: '⏰ OFERTĂ LIMITATĂ',
        headline: 'Reducerea este activă până Duminică la 23:59',
        subtext: 'Transport gratuit la comenzi peste 299 lei · Expediere 24–48h din stoc propriu',
        tone: 'warm',
      };
    case 'text':
      return {
        id: nextBlockId('text'),
        type: 'text',
        heading: 'Salut, {{first_name}}!',
        body: 'Am selectat pentru tine cele mai apreciate modele cu stoc disponibil imediat și livrare rapidă în {{city}}.',
        align: 'left',
        ctaLabel: '',
        ctaUrl: kit.shopUrl,
      };
    case 'products':
      return {
        id: nextBlockId('products'),
        type: 'products',
        sectionTitle: 'Recomandările noastre',
        sectionSubtitle: 'Stoc real în depozit · Livrare rapidă',
        columns: 2,
        ctaLabel: 'Vezi produsul',
        showDiscountBadge: true,
        items: [],
      };
    case 'categories':
      return {
        id: nextBlockId('categories'),
        type: 'categories',
        sectionTitle: 'Explorează pe categorii',
        items: [
          { label: 'Lenjerii Finet 6 Piese', subtitle: 'Moi și ușor de întreținut', url: kit.shopUrl },
          { label: 'Bumbac 100% & Satinat', subtitle: 'Răsfăț și respirabilitate', url: kit.shopUrl },
          { label: 'Pilote & Perne Confort', subtitle: 'Somn odihnitor în fiecare seară', url: kit.shopUrl },
          { label: 'Huse cu Elastic', subtitle: 'Fixare impecabilă pe saltea', url: kit.shopUrl },
        ],
      };
    case 'coupon':
      return {
        id: nextBlockId('coupon'),
        type: 'coupon',
        headline: 'Voucher extra reducere pentru această campanie',
        code: 'EXTRA10',
        details: 'Aplică codul în coșul de cumpărături. Valabil în limita stocului disponibil.',
        ctaLabel: 'Activează oferta pe site',
        ctaUrl: kit.shopUrl,
      };
    case 'benefits':
      return {
        id: nextBlockId('benefits'),
        type: 'benefits',
        items: [
          { ...kit.benefits[0] },
          { ...kit.benefits[1] },
          { ...kit.benefits[2] },
        ],
      };
    case 'spacer':
      return {
        id: nextBlockId('spacer'),
        type: 'spacer',
        heightPx: 24,
        showDivider: true,
      };
    case 'footer':
      return {
        id: nextBlockId('footer'),
        type: 'footer',
        tagline: kit.footerTagline,
        contactLine: `Întrebări sau comenzi? Scrie-ne la {{support_email}} sau sună la ${kit.supportPhone}.`,
        legalNote: 'Primești acest email deoarece ai comandat sau te-ai abonat pe {{shop_name}}.',
        unsubscribeLabel: 'Dezabonare cu un click',
      };
  }
}

export type StudioPresetId = 'new-collection' | 'weekend-sale' | 'vip-loyalty' | 'winback';

export interface StudioPresetMeta {
  id: StudioPresetId;
  label: string;
  hint: string;
  suggestedSubject: string;
  suggestedPreheader: string;
}

export const STUDIO_PRESETS: ReadonlyArray<StudioPresetMeta> = [
  {
    id: 'new-collection',
    label: '✨ Lansare Colecție Nouă',
    hint: 'Hero + Grilă produse + Beneficii',
    suggestedSubject: '✨ {{first_name}}, modele noi în stoc pe {{shop_name}}',
    suggestedPreheader: 'Stoc proaspăt verificat în depozit cu livrare rapidă 24–48h',
  },
  {
    id: 'weekend-sale',
    label: '🔥 Weekend Sale / Lichidare',
    hint: 'Urgență + Hero promo + Produse + Cupon',
    suggestedSubject: '🔥 {{first_name}}, Weekend Sale până la -70% pe {{shop_name}}',
    suggestedPreheader: 'Oferta expiră Duminică la 23:59 + cod extra reducere în interior',
  },
  {
    id: 'vip-loyalty',
    label: '💎 Voucher VIP Clienți Fideli',
    hint: 'Scrisoare personală + Cod VIP + Recomandări',
    suggestedSubject: '💎 Cadou VIP pentru tine, {{first_name}} — mulțumim că ești client {{shop_name}}',
    suggestedPreheader: 'Un cod exclusiv de reducere rezervat clienților noștri fideli',
  },
  {
    id: 'winback',
    label: '🎁 Reactivare Win-Back',
    hint: 'Mesaj cald + Voucher cadou + Categorii 2×2',
    suggestedSubject: '🎁 {{first_name}}, ți-am păstrat un voucher cadou pe {{shop_name}}',
    suggestedPreheader: 'Vezi ce modele noi au intrat în depozit de la ultima ta vizită',
  },
];

export function buildPresetStudioDocument(
  presetId: StudioPresetId,
  kit: StoreBrandKit,
  existingProducts: StudioProductItem[] = [],
): StudioDocument {
  const doc = createStarterStudioDocument(kit, presetId);
  const prods = createBlockOfType('products', kit) as StudioProductsBlock;
  prods.items = existingProducts.map((p) => ({ ...p }));

  if (presetId === 'weekend-sale') {
    const hero = createBlockOfType('hero', kit) as StudioHeroBlock;
    hero.eyebrow = '🔥 WEEKEND SALE ÎN STOC';
    hero.headline = 'Reduceri de până la -70% la modelele favorite';
    hero.subheadline = 'Salut, {{first_name}}! Stocurile sunt limitate și pleacă direct din depozitul {{shop_name}}.';
    hero.ctaLabel = 'Prinde reducerile de weekend';
    const coupon = createBlockOfType('coupon', kit) as StudioCouponBlock;
    coupon.headline = 'Extra -10% peste prețurile deja reduse';
    coupon.code = 'WEEKEND10';
    doc.blocks = [
      createBlockOfType('header', kit),
      createBlockOfType('urgency', kit),
      hero,
      prods,
      coupon,
      createBlockOfType('benefits', kit),
      createBlockOfType('footer', kit),
    ];
  } else if (presetId === 'vip-loyalty') {
    const text = createBlockOfType('text', kit) as StudioTextBlock;
    text.heading = 'Mulțumim pentru încredere, {{first_name}}! ❤️';
    text.body =
      'Pentru că faci parte dintre clienții fideli {{shop_name}}, ți-am activat un cod VIP pe care îl poți folosi la oricare dintre modelele în stoc.';
    const coupon = createBlockOfType('coupon', kit) as StudioCouponBlock;
    coupon.headline = 'Codul tău VIP de client fidel';
    coupon.code = 'VIP15';
    coupon.details = '15% extra reducere în coș · Livrare prioritară din depozit';
    doc.blocks = [
      createBlockOfType('header', kit),
      text,
      coupon,
      prods,
      createBlockOfType('benefits', kit),
      createBlockOfType('footer', kit),
    ];
  } else if (presetId === 'winback') {
    const hero = createBlockOfType('hero', kit) as StudioHeroBlock;
    hero.eyebrow = '🎁 BINE AI REVENIT';
    hero.headline = 'Ne-a fost dor de tine, {{first_name}}!';
    hero.subheadline = 'Am adus zeci de modele noi în depozitul {{shop_name}} și ți-am pregătit un voucher de bun-revenit.';
    hero.ctaLabel = 'Vezi noutățile din magazin';
    const coupon = createBlockOfType('coupon', kit) as StudioCouponBlock;
    coupon.headline = 'Voucherul tău cadou de bun-revenit';
    coupon.code = 'CADOU15';
    doc.blocks = [
      createBlockOfType('header', kit),
      hero,
      coupon,
      createBlockOfType('categories', kit),
      prods,
      createBlockOfType('footer', kit),
    ];
  } else {
    doc.blocks = [
      createBlockOfType('header', kit),
      createBlockOfType('hero', kit),
      prods,
      createBlockOfType('categories', kit),
      createBlockOfType('benefits', kit),
      createBlockOfType('footer', kit),
    ];
  }
  return doc;
}

export function createStarterStudioDocument(
  kit: StoreBrandKit,
  templateName = 'Campanie nouă',
): StudioDocument {
  return {
    studioVersion: 1,
    domainId: kit.domainId,
    shopDomain: kit.shopDomain,
    utmCampaign: slugifyUtm(templateName),
    theme: {
      primaryColor: kit.primaryColor,
      accentColor: kit.accentColor,
      canvasBg: kit.canvasBg,
      textColor: kit.textColor,
    },
    blocks: [
      createBlockOfType('header', kit),
      createBlockOfType('hero', kit),
      createBlockOfType('products', kit),
      createBlockOfType('benefits', kit),
      createBlockOfType('footer', kit),
    ],
  };
}

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(text: unknown): string {
  return escapeHtml(text).replace(/'/g, '&#39;');
}

function formatParagraphsHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br/>');
}

export function formatPriceRon(price: number): string {
  const num = Number(price || 0);
  return Number.isInteger(num)
    ? `${num} lei`
    : `${num.toFixed(2).replace('.', ',')} lei`;
}

export function appendUtmParams(rawUrl: string, utmCampaign: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (
    !trimmed
    || trimmed.includes('{{unsubscribe_url}}')
    || !/^https?:\/\//i.test(trimmed)
    || /[?&]utm_source=/i.test(trimmed)
  ) {
    return trimmed;
  }
  const campaignSlug = slugifyUtm(utmCampaign);
  const sep = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${sep}utm_source=mailpal&utm_medium=email&utm_campaign=${encodeURIComponent(campaignSlug)}`;
}

export function buildCanonicalStoreProductUrl(
  kit: StoreBrandKit,
  slug?: string | null,
  sku?: string | null,
): string {
  const cleanSlug = String(slug || '').trim();
  const cleanSku = String(sku || '').trim();
  if (kit.platform === 'shopify') {
    return cleanSlug
      ? `https://${kit.shopDomain}/products/${encodeURIComponent(cleanSlug)}`
      : `https://${kit.shopDomain}/search?q=${encodeURIComponent(cleanSku)}`;
  }
  return cleanSlug
    ? `https://${kit.shopDomain}/magazin-asternuturi/${encodeURIComponent(cleanSlug)}/`
    : `https://${kit.shopDomain}/?s=${encodeURIComponent(cleanSku)}`;
}

export function catalogProductToStudioItem(prod: SuppliKitCatalogProduct): StudioProductItem {
  return {
    sku: prod.sku,
    title: prod.title,
    slug: prod.slug,
    imageUrl: prod.imageUrl || '',
    productUrl: prod.productUrl,
    regularPrice: prod.regularPrice,
    salePrice: prod.salePrice,
    discountPercent: prod.discountPercent,
    stock: prod.stock,
  };
}

export function compileStudioDocumentToMjml(
  doc: StudioDocument,
  kit: StoreBrandKit,
  options: { preheader?: string; title?: string } = {},
): string {
  const primaryColor = doc.theme?.primaryColor || kit.primaryColor;
  const accentColor = doc.theme?.accentColor || kit.accentColor;
  const canvasBg = doc.theme?.canvasBg || kit.canvasBg;
  const textColor = doc.theme?.textColor || kit.textColor;
  const mutedColor = kit.mutedTextColor;
  const utmCampaign = doc.utmCampaign || 'newsletter';

  const sections: string[] = [];
  let hasFooterUnsubscribe = false;

  for (const block of doc.blocks || []) {
    switch (block.type) {
      case 'header': {
        const shopHref = escapeAttr(appendUtmParams(block.shopUrl || kit.shopUrl, utmCampaign));
        if (block.showAnnouncement && block.announcementText?.trim()) {
          sections.push(`
    <mj-section background-color="${escapeAttr(primaryColor)}" padding="8px 16px">
      <mj-column>
        <mj-text align="center" color="#ffffff" font-size="12px" font-weight="600" line-height="18px" padding="0">
          ${escapeHtml(block.announcementText)}
        </mj-text>
      </mj-column>
    </mj-section>`);
        }
        sections.push(`
    <mj-section background-color="#ffffff" padding="20px 24px 16px" border-bottom="1px solid #edf1f5">
      <mj-column>
        <mj-image src="${escapeAttr(block.logoUrl || kit.logoUrl)}" alt="${escapeAttr(block.logoAlt || kit.logoAlt)}" width="${Math.max(90, Math.min(280, Number(block.logoWidthPx || kit.logoWidthPx)))}px" href="${shopHref}" padding="0" />
      </mj-column>
    </mj-section>`);
        break;
      }

      case 'hero': {
        const align = block.align === 'left' ? 'left' : 'center';
        const ctaHref = escapeAttr(appendUtmParams(block.ctaUrl || kit.shopUrl, utmCampaign));
        const heroParts: string[] = [];
        if (block.imageUrl?.trim()) {
          heroParts.push(
            `<mj-image src="${escapeAttr(block.imageUrl)}" alt="${escapeAttr(block.imageAlt || block.headline)}" href="${ctaHref}" border-radius="8px" padding="0 0 18px 0" />`,
          );
        }
        if (block.eyebrow?.trim()) {
          heroParts.push(
            `<mj-text align="${align}" color="${escapeAttr(accentColor)}" font-size="12px" font-weight="700" letter-spacing="1px" padding="0 0 8px 0">${escapeHtml(block.eyebrow)}</mj-text>`,
          );
        }
        if (block.headline?.trim()) {
          heroParts.push(
            `<mj-text align="${align}" color="${escapeAttr(textColor)}" font-size="26px" font-weight="700" line-height="34px" padding="0 0 12px 0">${escapeHtml(block.headline)}</mj-text>`,
          );
        }
        if (block.subheadline?.trim()) {
          heroParts.push(
            `<mj-text align="${align}" color="${escapeAttr(mutedColor)}" font-size="16px" line-height="24px" padding="0 0 20px 0">${formatParagraphsHtml(block.subheadline)}</mj-text>`,
          );
        }
        if (block.ctaLabel?.trim()) {
          heroParts.push(
            `<mj-button align="${align}" background-color="${escapeAttr(accentColor)}" color="#ffffff" font-size="15px" font-weight="700" border-radius="6px" inner-padding="13px 26px" href="${ctaHref}" padding="0">${escapeHtml(block.ctaLabel)}</mj-button>`,
          );
        }
        sections.push(`
    <mj-section background-color="#ffffff" padding="28px 24px">
      <mj-column>
        ${heroParts.join('\n        ')}
      </mj-column>
    </mj-section>`);
        break;
      }

      case 'text': {
        const align = block.align === 'center' ? 'center' : 'left';
        const parts: string[] = [];
        if (block.heading?.trim()) {
          parts.push(
            `<mj-text align="${align}" color="${escapeAttr(textColor)}" font-size="20px" font-weight="700" line-height="28px" padding="0 0 10px 0">${escapeHtml(block.heading)}</mj-text>`,
          );
        }
        if (block.body?.trim()) {
          parts.push(
            `<mj-text align="${align}" color="${escapeAttr(textColor)}" font-size="15px" line-height="24px" padding="0 0 ${block.ctaLabel?.trim() ? '16px' : '0'} 0">${formatParagraphsHtml(block.body)}</mj-text>`,
          );
        }
        if (block.ctaLabel?.trim() && block.ctaUrl?.trim()) {
          parts.push(
            `<mj-button align="${align}" background-color="${escapeAttr(accentColor)}" color="#ffffff" font-size="14px" font-weight="700" border-radius="6px" href="${escapeAttr(appendUtmParams(block.ctaUrl, utmCampaign))}" padding="0">${escapeHtml(block.ctaLabel)}</mj-button>`,
          );
        }
        sections.push(`
    <mj-section background-color="#ffffff" padding="20px 24px">
      <mj-column>
        ${parts.join('\n        ')}
      </mj-column>
    </mj-section>`);
        break;
      }

      case 'products': {
        const cols = [1, 2, 3].includes(Number(block.columns)) ? Number(block.columns) : 2;
        const colWidth = cols === 1 ? '100%' : cols === 2 ? '50%' : '33.33%';
        const colPad = cols === 1 ? '10px 24px' : cols === 3 ? '6px' : '8px';
        const titleSize = cols === 1 ? '16px' : cols === 3 ? '12px' : '14px';
        const titleLine = cols === 1 ? '22px' : cols === 3 ? '17px' : '20px';
        const priceSize = cols === 1 ? '20px' : cols === 3 ? '15px' : '18px';
        const oldPriceSize = cols === 3 ? '11px' : '13px';
        const btnFontSize = cols === 3 ? '12px' : '13px';
        const btnInnerPad = cols === 1 ? '11px 22px' : cols === 3 ? '8px 12px' : '10px 18px';
        const imgWidthAttr = cols === 1 ? ' width="260px"' : '';

        if (block.sectionTitle?.trim() || block.sectionSubtitle?.trim()) {
          sections.push(`
    <mj-section background-color="#ffffff" padding="24px 24px 8px">
      <mj-column>
        ${block.sectionTitle?.trim() ? `<mj-text align="center" color="${escapeAttr(textColor)}" font-size="21px" font-weight="700" line-height="28px" padding="0 0 4px 0">${escapeHtml(block.sectionTitle)}</mj-text>` : ''}
        ${block.sectionSubtitle?.trim() ? `<mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="13px" line-height="20px" padding="0">${escapeHtml(block.sectionSubtitle)}</mj-text>` : ''}
      </mj-column>
    </mj-section>`);
        }

        const items = block.items || [];
        if (!items.length) {
          sections.push(`
    <mj-section background-color="#ffffff" padding="12px 24px 24px">
      <mj-column>
        <mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="14px" padding="16px">Selectează produse din catalogul SuppliKit pentru această secțiune.</mj-text>
      </mj-column>
    </mj-section>`);
          break;
        }

        for (let i = 0; i < items.length; i += cols) {
          const rowItems = items.slice(i, i + cols);
          const colMarkup = rowItems
            .map((item) => {
              const prodHref = escapeAttr(
                appendUtmParams(
                  item.productUrl || buildCanonicalStoreProductUrl(kit, item.slug, item.sku),
                  utmCampaign,
                ),
              );
              const hasDiscount =
                item.salePrice !== null
                && item.salePrice !== undefined
                && Number(item.salePrice) > 0
                && Number(item.salePrice) < Number(item.regularPrice);
              const priceHtml = hasDiscount
                ? `<span style="text-decoration:line-through;color:#94a3b8;font-size:${oldPriceSize};margin-right:6px;">${escapeHtml(formatPriceRon(item.regularPrice))}</span><strong style="color:#dc2626;font-size:${priceSize};">${escapeHtml(formatPriceRon(Number(item.salePrice)))}</strong>`
                : `<strong style="color:${escapeAttr(primaryColor)};font-size:${priceSize};">${escapeHtml(formatPriceRon(item.regularPrice))}</strong>`;
              const customTag = item.customBadge?.trim();
              const badgePills: string[] = [];
              if (customTag) {
                badgePills.push(
                  `<span style="display:inline-block;background:${escapeAttr(primaryColor)};color:#ffffff;font-size:10px;font-weight:700;padding:3px 8px;border-radius:99px;margin:0 2px;">${escapeHtml(customTag)}</span>`,
                );
              }
              if (block.showDiscountBadge && hasDiscount && Number(item.discountPercent) >= 5) {
                badgePills.push(
                  `<span style="display:inline-block;background:#fee2e2;color:#b91c1c;font-size:11px;font-weight:700;padding:3px 8px;border-radius:99px;margin:0 2px;">-${Math.round(Number(item.discountPercent))}%</span>`,
                );
              }
              const badgeHtml = badgePills.length
                ? `<mj-text align="center" padding="0 0 6px 0">${badgePills.join(' ')}</mj-text>`
                : '';
              const imgHtml = item.imageUrl?.trim()
                ? `<mj-image${imgWidthAttr} src="${escapeAttr(item.imageUrl)}" alt="${escapeAttr(item.title)}" href="${prodHref}" border-radius="6px" padding="0 0 10px 0" />`
                : '';

              return `      <mj-column width="${colWidth}" padding="${colPad}">
        ${imgHtml}
        ${badgeHtml}
        <mj-text align="center" color="${escapeAttr(textColor)}" font-size="${titleSize}" font-weight="600" line-height="${titleLine}" padding="0 4px 6px">${escapeHtml(item.title)}</mj-text>
        <mj-text align="center" line-height="22px" padding="0 0 10px 0">${priceHtml}</mj-text>
        <mj-button align="center" background-color="${escapeAttr(accentColor)}" color="#ffffff" font-size="${btnFontSize}" font-weight="700" border-radius="6px" inner-padding="${btnInnerPad}" href="${prodHref}" padding="0">${escapeHtml(item.ctaLabel || block.ctaLabel || 'Vezi produsul')}</mj-button>
      </mj-column>`;
            })
            .join('\n');

          sections.push(`
    <mj-section background-color="#ffffff" padding="8px 16px 20px">
${colMarkup}
    </mj-section>`);
        }
        break;
      }

      case 'urgency': {
        const isBrand = block.tone === 'brand';
        const boxBg = isBrand ? primaryColor : '#fff7ed';
        const borderCol = isBrand ? primaryColor : '#fdba74';
        const headCol = isBrand ? '#ffffff' : '#9a3412';
        const subCol = isBrand ? '#e2e8f0' : '#7c2d12';
        const badgeBg = isBrand ? 'rgba(255,255,255,0.18)' : '#ffedd5';
        sections.push(`
    <mj-section background-color="#ffffff" padding="12px 24px">
      <mj-column background-color="${escapeAttr(boxBg)}" border="1px solid ${escapeAttr(borderCol)}" border-radius="8px" padding="14px 16px">
        ${block.badge?.trim() ? `<mj-text align="center" padding="0 0 6px 0"><span style="display:inline-block;background:${badgeBg};color:${escapeAttr(headCol)};font-size:11px;font-weight:700;letter-spacing:0.5px;padding:3px 10px;border-radius:99px;">${escapeHtml(block.badge)}</span></mj-text>` : ''}
        ${block.headline?.trim() ? `<mj-text align="center" color="${escapeAttr(headCol)}" font-size="16px" font-weight="700" line-height="22px" padding="0 0 4px 0">${escapeHtml(block.headline)}</mj-text>` : ''}
        ${block.subtext?.trim() ? `<mj-text align="center" color="${escapeAttr(subCol)}" font-size="12.5px" line-height="18px" padding="0">${escapeHtml(block.subtext)}</mj-text>` : ''}
      </mj-column>
    </mj-section>`);
        break;
      }

      case 'categories': {
        const tiles = (block.items || []).slice(0, 4);
        if (block.sectionTitle?.trim()) {
          sections.push(`
    <mj-section background-color="#ffffff" padding="20px 24px 6px">
      <mj-column>
        <mj-text align="center" color="${escapeAttr(textColor)}" font-size="19px" font-weight="700" line-height="26px" padding="0">${escapeHtml(block.sectionTitle)}</mj-text>
      </mj-column>
    </mj-section>`);
        }
        for (let i = 0; i < tiles.length; i += 2) {
          const pair = tiles.slice(i, i + 2);
          const colsMarkup = pair
            .map((tile) => {
              const href = escapeAttr(appendUtmParams(tile.url || kit.shopUrl, utmCampaign));
              return `      <mj-column width="50%" padding="6px">
        <mj-text align="center" padding="0">
          <a href="${href}" style="display:block;padding:14px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;text-decoration:none;color:${escapeAttr(textColor)};">
            <strong style="display:block;font-size:14px;color:${escapeAttr(primaryColor)};margin-bottom:3px;">${escapeHtml(tile.label)} →</strong>
            <span style="display:block;font-size:12px;color:${escapeAttr(mutedColor)};">${escapeHtml(tile.subtitle)}</span>
          </a>
        </mj-text>
      </mj-column>`;
            })
            .join('\n');
          sections.push(`
    <mj-section background-color="#ffffff" padding="4px 18px 12px">
${colsMarkup}
    </mj-section>`);
        }
        break;
      }

      case 'coupon': {
        const ctaHref = escapeAttr(appendUtmParams(block.ctaUrl || kit.shopUrl, utmCampaign));
        sections.push(`
    <mj-section background-color="#ffffff" padding="16px 24px">
      <mj-column background-color="#fffbeb" border="2px dashed ${escapeAttr(accentColor)}" border-radius="8px" padding="20px 16px">
        ${block.headline?.trim() ? `<mj-text align="center" color="${escapeAttr(textColor)}" font-size="18px" font-weight="700" line-height="26px" padding="0 0 10px 0">${escapeHtml(block.headline)}</mj-text>` : ''}
        <mj-text align="center" padding="0 0 10px 0">
          <span style="display:inline-block;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;padding:8px 18px;font-family:monospace;font-size:20px;font-weight:700;letter-spacing:2px;color:${escapeAttr(primaryColor)};">${escapeHtml(block.code || 'REDUCERE10')}</span>
        </mj-text>
        ${block.details?.trim() ? `<mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="13px" line-height="20px" padding="0 0 14px 0">${escapeHtml(block.details)}</mj-text>` : ''}
        ${block.ctaLabel?.trim() ? `<mj-button align="center" background-color="${escapeAttr(accentColor)}" color="#ffffff" font-size="14px" font-weight="700" border-radius="6px" href="${ctaHref}" padding="0">${escapeHtml(block.ctaLabel)}</mj-button>` : ''}
      </mj-column>
    </mj-section>`);
        break;
      }

      case 'benefits': {
        const colsHtml = (block.items || kit.benefits)
          .slice(0, 3)
          .map(
            (b) => `      <mj-column padding="6px 8px">
        <mj-text align="center" color="${escapeAttr(primaryColor)}" font-size="14px" font-weight="700" line-height="20px" padding="0 0 2px 0">✓ ${escapeHtml(b.title)}</mj-text>
        <mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="12px" line-height="18px" padding="0">${escapeHtml(b.subtitle)}</mj-text>
      </mj-column>`,
          )
          .join('\n');
        sections.push(`
    <mj-section background-color="#f8fafc" border-top="1px solid #edf1f5" border-bottom="1px solid #edf1f5" padding="16px 16px">
${colsHtml}
    </mj-section>`);
        break;
      }

      case 'spacer': {
        const h = Math.max(8, Math.min(80, Number(block.heightPx || 24)));
        if (block.showDivider) {
          sections.push(`
    <mj-section background-color="#ffffff" padding="${Math.round(h / 2)}px 24px">
      <mj-column>
        <mj-divider border-width="1px" border-color="#e2e8f0" padding="0" />
      </mj-column>
    </mj-section>`);
        } else {
          sections.push(`
    <mj-section background-color="#ffffff" padding="0">
      <mj-column>
        <mj-spacer height="${h}px" />
      </mj-column>
    </mj-section>`);
        }
        break;
      }

      case 'footer': {
        hasFooterUnsubscribe = true;
        sections.push(`
    <mj-section background-color="${escapeAttr(canvasBg)}" padding="24px 24px 32px">
      <mj-column>
        <mj-text align="center" color="${escapeAttr(textColor)}" font-size="14px" font-weight="700" line-height="20px" padding="0 0 4px 0">{{shop_name}}</mj-text>
        ${block.tagline?.trim() ? `<mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="12px" line-height="18px" padding="0 0 8px 0">${escapeHtml(block.tagline)}</mj-text>` : ''}
        ${block.contactLine?.trim() ? `<mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="12px" line-height="18px" padding="0 0 8px 0">${escapeHtml(block.contactLine)}</mj-text>` : ''}
        ${block.legalNote?.trim() ? `<mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="11px" line-height="17px" padding="0 0 10px 0">${escapeHtml(block.legalNote)}</mj-text>` : ''}
        <mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="12px" line-height="18px" padding="0">
          <a href="${escapeAttr(appendUtmParams(kit.shopUrl, utmCampaign))}" style="color:${escapeAttr(primaryColor)};text-decoration:underline;">Vizitează magazinul</a>
          &nbsp;·&nbsp;
          <a href="{{unsubscribe_url}}" style="color:${escapeAttr(mutedColor)};text-decoration:underline;">${escapeHtml(block.unsubscribeLabel || 'Dezabonare')}</a>
        </mj-text>
      </mj-column>
    </mj-section>`);
        break;
      }
    }
  }

  if (!hasFooterUnsubscribe) {
    sections.push(`
    <mj-section background-color="${escapeAttr(canvasBg)}" padding="20px 24px">
      <mj-column>
        <mj-text align="center" color="${escapeAttr(mutedColor)}" font-size="12px" line-height="18px" padding="0">
          {{shop_name}} · <a href="{{unsubscribe_url}}" style="color:${escapeAttr(mutedColor)};text-decoration:underline;">Dezabonare</a>
        </mj-text>
      </mj-column>
    </mj-section>`);
  }

  return `<mjml>
  <mj-head>
    <mj-title>${escapeHtml(options.title || kit.shopName)}</mj-title>
    <mj-preview>${escapeHtml(options.preheader || kit.announcementText)}</mj-preview>
    <mj-attributes>
      <mj-all font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" />
      <mj-text color="${escapeAttr(textColor)}" font-size="15px" line-height="23px" />
      <mj-button background-color="${escapeAttr(accentColor)}" color="#ffffff" border-radius="6px" />
    </mj-attributes>
  </mj-head>
  <mj-body background-color="${escapeAttr(canvasBg)}" width="600px">${sections.join('')}
  </mj-body>
</mjml>`;
}
