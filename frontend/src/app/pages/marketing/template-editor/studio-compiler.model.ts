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

/** Background of a hero or text block: plain white, the light page tint, or the main colour. */
export type StudioSurface = 'white' | 'soft' | 'brand';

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
  imagePosition?: 'top' | 'bottom';
  surface?: StudioSurface;
}

export interface StudioTextBlock {
  id: string;
  type: 'text';
  heading: string;
  body: string;
  align: 'left' | 'center';
  ctaLabel: string;
  ctaUrl: string;
  surface?: StudioSurface;
  /** Optional picture beside the text; on phones it sits above it. */
  imageUrl?: string;
  imageAlt?: string;
  imageSide?: 'left' | 'right';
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
  headingFont?: 'sans' | 'serif';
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
        eyebrow: '',
        headline: '[completează: titlul principal]',
        subheadline: '',
        imageUrl: '',
        imageAlt: '',
        ctaLabel: 'Vezi în magazin',
        ctaUrl: kit.shopUrl,
        align: 'center',
      };
    case 'urgency':
      return {
        id: nextBlockId('urgency'),
        type: 'urgency',
        badge: '',
        headline: '[completează: ce se termină și când]',
        subtext: '',
        tone: 'warm',
      };
    case 'text':
      return {
        id: nextBlockId('text'),
        type: 'text',
        heading: '',
        body: '[completează: textul]',
        align: 'left',
        ctaLabel: '',
        ctaUrl: kit.shopUrl,
      };
    case 'products':
      return {
        id: nextBlockId('products'),
        type: 'products',
        sectionTitle: 'Recomandările noastre',
        sectionSubtitle: '',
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
          { label: 'Lenjerii de pat', subtitle: '', url: kit.shopUrl },
          { label: 'Pilote și perne', subtitle: '', url: kit.shopUrl },
        ],
      };
    case 'coupon':
      return {
        id: nextBlockId('coupon'),
        type: 'coupon',
        headline: '[completează: ce primește clientul]',
        code: '',
        details: 'Scrie codul în coșul de cumpărături. Valabil până la [completează: data].',
        ctaLabel: 'Folosește voucherul',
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
        unsubscribeLabel: 'Nu mai vreau aceste emailuri',
      };
  }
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

// ---- Colours. Every text colour goes through ink(), so no theme can produce unreadable text. ----

function rgb(hex: string): number[] {
  const clean = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex.slice(1) : '000000';
  return [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16));
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = rgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The wanted colour if it reads well on this background (4.5:1), otherwise white or near black. */
export function ink(wanted: string, background: string): string {
  if (contrast(wanted, background) >= 4.5) return wanted;
  return contrast('#ffffff', background) >= contrast('#111111', background) ? '#ffffff' : '#111111';
}

function mix(a: string, b: string, share: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * share).toString(16).padStart(2, '0')).join('')}`;
}

export interface SurfaceColors {
  bg: string;
  text: string;
  muted: string;
  highlight: string;
  buttonBg: string;
  buttonText: string;
}

export interface EmailColors {
  primary: string;
  onPrimary: string;
  canvas: string;
  white: SurfaceColors;
  soft: SurfaceColors;
  brand: SurfaceColors;
  /** Main colour used as text on white. */
  primaryText: string;
  headingFont: string;
}

/** Shared by the sent email and by the editor canvas, so both show the same colours. */
export function emailColors(doc: StudioDocument, kit: StoreBrandKit): EmailColors {
  const primary = doc.theme?.primaryColor || kit.primaryColor;
  const accent = doc.theme?.accentColor || kit.accentColor;
  const canvas = doc.theme?.canvasBg || kit.canvasBg;
  const text = doc.theme?.textColor || kit.textColor;
  const on = (bg: string): SurfaceColors => {
    const body = ink(text, bg);
    return {
      bg,
      text: body,
      muted: ink(mix(body, bg, 0.22), bg),
      highlight: ink(accent, bg),
      buttonBg: accent,
      buttonText: ink('#ffffff', accent),
    };
  };
  const brand = on(primary);
  return {
    primary,
    onPrimary: ink('#ffffff', primary),
    canvas,
    white: on('#ffffff'),
    soft: on(canvas),
    brand: {
      ...brand,
      text: ink('#ffffff', primary),
      muted: ink('#ffffff', primary),
      highlight: ink('#ffffff', primary),
      buttonBg: '#ffffff',
      buttonText: ink(primary, '#ffffff'),
    },
    primaryText: ink(primary, '#ffffff'),
    headingFont: doc.theme?.headingFont === 'serif' ? SERIF : SANS,
  };
}

const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";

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

/**
 * Sizes are chosen for readers over 40, mostly on phones: body text 17px, nothing under 14px,
 * buttons at least 48px high, two products per row at most unless the author asks for three.
 */
export function compileStudioDocumentToMjml(
  doc: StudioDocument,
  kit: StoreBrandKit,
  options: { preheader?: string; title?: string } = {},
): string {
  const c = emailColors(doc, kit);
  const utm = doc.utmCampaign || 'newsletter';
  const link = (url: string) => escapeAttr(appendUtmParams(url, utm));
  const at = escapeAttr;

  const text = (
    html: string,
    o: { size: number; line: number; color: string; pad: string; align?: string; bold?: boolean; font?: string },
  ) =>
    `<mj-text align="${o.align || 'center'}" color="${at(o.color)}" font-size="${o.size}px" line-height="${o.line}px"${o.bold ? ' font-weight="700"' : ''}${o.font ? ` font-family="${at(o.font)}"` : ''} padding="${o.pad}">${html}</mj-text>`;
  const heading = (
    level: 1 | 2,
    value: string,
    o: { size: number; line: number; color: string; pad: string; align?: string },
  ) =>
    text(
      `<h${level} style="margin:0;font-size:inherit;line-height:inherit;font-weight:700;">${formatParagraphsHtml(value)}</h${level}>`,
      { ...o, bold: true, font: c.headingFont },
    );
  const button = (label: string, url: string, colors: SurfaceColors, align = 'center', pad = '0') =>
    `<mj-button align="${align}" background-color="${at(colors.buttonBg)}" color="${at(colors.buttonText)}" font-size="17px" line-height="22px" font-weight="700" border-radius="8px" inner-padding="14px 28px" href="${link(url)}" padding="${pad}">${escapeHtml(label)}</mj-button>`;
  const section = (body: string, background: string, pad: string) => `
    <mj-section background-color="${at(background)}" padding="${pad}">
      ${body}
    </mj-section>`;
  const column = (parts: string[], attrs = '') =>
    `<mj-column${attrs}>
        ${parts.filter(Boolean).join('\n        ')}
      </mj-column>`;

  const sections: string[] = [];
  let hasFooterUnsubscribe = false;

  for (const block of doc.blocks || []) {
    switch (block.type) {
      case 'header': {
        if (block.showAnnouncement && block.announcementText?.trim()) {
          sections.push(
            section(
              column([
                text(escapeHtml(block.announcementText), { size: 15, line: 21, color: c.onPrimary, pad: '0' }),
              ]),
              c.primary,
              '10px 20px',
            ),
          );
        }
        const width = Math.max(90, Math.min(280, Number(block.logoWidthPx || kit.logoWidthPx)));
        sections.push(
          section(
            column([
              `<mj-image src="${at(block.logoUrl || kit.logoUrl)}" alt="${at(block.logoAlt || kit.logoAlt)}" width="${width}px" href="${link(block.shopUrl || kit.shopUrl)}" padding="0" />`,
            ]),
            '#ffffff',
            '22px 24px 18px',
          ),
        );
        break;
      }

      case 'hero': {
        const s = c[block.surface || 'white'];
        const align = block.align === 'left' ? 'left' : 'center';
        const url = block.ctaUrl || kit.shopUrl;
        const below = block.imagePosition === 'bottom';
        const image = block.imageUrl?.trim()
          ? `<mj-image src="${at(block.imageUrl)}" alt="${at(block.imageAlt || block.headline)}" href="${link(url)}" border-radius="8px" padding="${below ? '26px 0 0' : '0 0 24px'}" />`
          : '';
        sections.push(
          section(
            column([
              below ? '' : image,
              block.eyebrow?.trim()
                ? text(escapeHtml(block.eyebrow), { size: 16, line: 22, color: s.highlight, pad: '0 0 8px', align, bold: true })
                : '',
              block.headline?.trim()
                ? heading(1, block.headline, { size: 32, line: 40, color: s.text, pad: '0 0 14px', align })
                : '',
              block.subheadline?.trim()
                ? text(formatParagraphsHtml(block.subheadline), { size: 18, line: 28, color: s.muted, pad: '0 0 24px', align })
                : '',
              block.ctaLabel?.trim() ? button(block.ctaLabel, url, s, align) : '',
              below ? image : '',
            ]),
            s.bg,
            '32px 24px',
          ),
        );
        break;
      }

      case 'text': {
        const s = c[block.surface || 'white'];
        const align = block.align === 'center' ? 'center' : 'left';
        const hasButton = Boolean(block.ctaLabel?.trim() && block.ctaUrl?.trim());
        const beside = Boolean(block.imageUrl?.trim());
        const copy = column(
            [
              block.heading?.trim()
                ? heading(2, block.heading, { size: 24, line: 32, color: s.text, pad: '0 0 10px', align })
                : '',
              block.body?.trim()
                ? text(formatParagraphsHtml(block.body), { size: 17, line: 28, color: s.text, pad: hasButton ? '0 0 20px' : '0', align })
                : '',
              hasButton ? button(block.ctaLabel, block.ctaUrl, s, align) : '',
            ],
            beside ? ' width="58%" vertical-align="middle" padding="8px 12px"' : '',
        );
        if (beside) {
          const picture = column(
            [
              `<mj-image fluid-on-mobile="true" src="${at(block.imageUrl)}" alt="${at(block.imageAlt || block.heading)}"${hasButton ? ` href="${link(block.ctaUrl)}"` : ''} border-radius="8px" padding="0" />`,
            ],
            ' width="42%" vertical-align="middle" padding="8px 12px"',
          );
          // The picture comes first in the code, so phones always show it above its text.
          sections.push(
            section(`${picture}\n      ${copy}`, s.bg, '12px 16px')
              .replace('<mj-section', `<mj-section${block.imageSide === 'right' ? ' direction="rtl"' : ''}`),
          );
        } else {
          sections.push(section(copy, s.bg, '24px 28px'));
        }
        break;
      }

      case 'products': {
        const items = block.items || [];
        // An empty grid sends nothing; the editor and the publish check tell the author.
        if (!items.length) break;
        const cols = [1, 2, 3].includes(Number(block.columns)) ? Number(block.columns) : 2;
        const size =
          cols === 1
            ? { title: 20, line: 28, price: 26, old: 18 }
            : cols === 2
              ? { title: 17, line: 24, price: 23, old: 16 }
              : { title: 15, line: 21, price: 19, old: 14 };

        if (block.sectionTitle?.trim() || block.sectionSubtitle?.trim()) {
          sections.push(
            section(
              column([
                block.sectionTitle?.trim()
                  ? heading(2, block.sectionTitle, { size: 24, line: 32, color: c.white.text, pad: '0 0 4px' })
                  : '',
                block.sectionSubtitle?.trim()
                  ? text(escapeHtml(block.sectionSubtitle), { size: 16, line: 24, color: c.white.muted, pad: '0' })
                  : '',
              ]),
              '#ffffff',
              '28px 24px 8px',
            ),
          );
        }

        for (let i = 0; i < items.length; i += cols) {
          const row = items.slice(i, i + cols).map((item) => {
            const url = item.productUrl || buildCanonicalStoreProductUrl(kit, item.slug, item.sku);
            const reduced = isReduced(item);
            const price = reduced
              ? `<span style="text-decoration:line-through;color:${at(c.white.muted)};font-size:${size.old}px;">${escapeHtml(formatPriceRon(item.regularPrice))}</span>&nbsp; <strong style="color:${SALE_COLOR};font-size:${size.price}px;">${escapeHtml(formatPriceRon(Number(item.salePrice)))}</strong>`
              : `<strong style="color:${at(c.primaryText)};font-size:${size.price}px;">${escapeHtml(formatPriceRon(item.regularPrice))}</strong>`;
            const pill = (label: string, bg: string, color: string) =>
              `<span style="display:inline-block;background:${at(bg)};color:${at(color)};font-size:14px;line-height:20px;font-weight:700;padding:3px 10px;border-radius:99px;">${escapeHtml(label)}</span>`;
            const pills = [
              item.customBadge?.trim() ? pill(item.customBadge, c.primary, c.onPrimary) : '',
              block.showDiscountBadge && reduced && Number(item.discountPercent) >= 5
                ? pill(`-${Math.round(Number(item.discountPercent))}%`, '#fde8e6', SALE_COLOR)
                : '',
            ].filter(Boolean);
            return column(
              [
                item.imageUrl?.trim()
                  ? `<mj-image${cols === 1 ? ' width="420px"' : ''} fluid-on-mobile="true" src="${at(item.imageUrl)}" alt="${at(item.title)}" href="${link(url)}" border-radius="8px" padding="0 0 12px" />`
                  : '',
                pills.length
                  ? `<mj-text align="center" line-height="26px" padding="0 0 6px">${pills.join(' ')}</mj-text>`
                  : '',
                text(escapeHtml(item.title), { size: size.title, line: size.line, color: c.white.text, pad: '0 4px 6px', bold: true }),
                `<mj-text align="center" line-height="32px" padding="0 0 12px">${price}</mj-text>`,
                button(item.ctaLabel || block.ctaLabel || 'Vezi produsul', url, c.white, 'center', '0 0 12px')
                  .replace('inner-padding="14px 28px"', `inner-padding="${cols === 3 ? '13px 12px' : '13px 20px'}"`)
                  .replace('font-size="17px"', `font-size="${cols === 3 ? 15 : 17}px"`),
              ],
              ` width="${cols === 1 ? '100%' : cols === 2 ? '50%' : '33.33%'}" padding="${cols === 3 ? '6px' : '8px'}"`,
            );
          });
          sections.push(section(row.join('\n      '), '#ffffff', '10px 16px 14px'));
        }
        break;
      }

      case 'urgency': {
        const brand = block.tone === 'brand';
        const box = brand ? c.primary : WARM.bg;
        const color = brand ? c.onPrimary : WARM.text;
        sections.push(
          section(
            column(
              [
                block.badge?.trim()
                  ? text(escapeHtml(block.badge), { size: 15, line: 21, color, pad: '0 0 4px', bold: true })
                  : '',
                block.headline?.trim()
                  ? text(escapeHtml(block.headline), { size: 20, line: 28, color, pad: '0', bold: true })
                  : '',
                block.subtext?.trim()
                  ? text(escapeHtml(block.subtext), { size: 16, line: 24, color, pad: '4px 0 0' })
                  : '',
              ],
              ` background-color="${at(box)}" border="1px solid ${at(brand ? c.primary : WARM.border)}" border-radius="8px" padding="18px 16px"`,
            ),
            '#ffffff',
            '14px 24px',
          ),
        );
        break;
      }

      case 'categories': {
        const tiles = (block.items || []).filter((tile) => tile.label?.trim());
        if (!tiles.length) break;
        if (block.sectionTitle?.trim()) {
          sections.push(
            section(
              column([heading(2, block.sectionTitle, { size: 24, line: 32, color: c.white.text, pad: '0' })]),
              '#ffffff',
              '24px 24px 8px',
            ),
          );
        }
        for (let i = 0; i < tiles.length; i += 2) {
          const pair = tiles.slice(i, i + 2).map((tile) =>
            column(
              [
                `<mj-text align="center" padding="0"><a href="${link(tile.url || kit.shopUrl)}" style="display:block;padding:18px 12px;background:${at(c.canvas)};border-radius:8px;text-decoration:none;color:${at(c.soft.text)};"><strong style="display:block;font-size:18px;line-height:26px;text-decoration:underline;">${escapeHtml(tile.label)}</strong>${tile.subtitle?.trim() ? `<span style="display:block;font-size:15px;line-height:22px;color:${at(c.soft.muted)};">${escapeHtml(tile.subtitle)}</span>` : ''}</a></mj-text>`,
              ],
              ' width="50%" padding="6px"',
            ),
          );
          sections.push(section(pair.join('\n      '), '#ffffff', '4px 18px 10px'));
        }
        break;
      }

      case 'coupon': {
        sections.push(
          section(
            column(
              [
                block.headline?.trim()
                  ? heading(2, block.headline, { size: 24, line: 32, color: c.soft.text, pad: '0 0 14px' })
                  : '',
                `<mj-text align="center" padding="0 0 14px"><span style="display:inline-block;background:#ffffff;border:2px dashed ${at(c.primary)};border-radius:8px;padding:12px 24px;font-size:26px;line-height:32px;font-weight:700;letter-spacing:2px;color:${at(c.primaryText)};">${escapeHtml(block.code?.trim() || '[completează: codul]')}</span></mj-text>`,
                block.details?.trim()
                  ? text(formatParagraphsHtml(block.details), { size: 16, line: 25, color: c.soft.text, pad: '0 0 18px' })
                  : '',
                block.ctaLabel?.trim() ? button(block.ctaLabel, block.ctaUrl || kit.shopUrl, c.soft) : '',
              ],
              ` background-color="${at(c.canvas)}" border-radius="10px" padding="26px 18px"`,
            ),
            '#ffffff',
            '16px 24px',
          ),
        );
        break;
      }

      case 'benefits': {
        const cols = (block.items || kit.benefits)
          .slice(0, 3)
          .map((b) =>
            column(
              [
                text(escapeHtml(b.title), { size: 17, line: 24, color: c.soft.text, pad: '0 0 2px', bold: true }),
                text(escapeHtml(b.subtitle), { size: 15, line: 22, color: c.soft.muted, pad: '0' }),
              ],
              ' padding="8px"',
            ),
          );
        sections.push(section(cols.join('\n      '), c.canvas, '18px 14px'));
        break;
      }

      case 'spacer': {
        const h = Math.max(8, Math.min(80, Number(block.heightPx || 24)));
        sections.push(
          section(
            column([
              block.showDivider
                ? `<mj-divider border-width="1px" border-color="#d5dae1" padding="0" />`
                : `<mj-spacer height="${h}px" />`,
            ]),
            '#ffffff',
            block.showDivider ? `${Math.round(h / 2)}px 24px` : '0',
          ),
        );
        break;
      }

      case 'footer': {
        hasFooterUnsubscribe = true;
        const small = (value: string) =>
          value?.trim()
            ? text(formatParagraphsHtml(value), { size: 15, line: 23, color: c.soft.muted, pad: '0 0 10px' })
            : '';
        sections.push(
          section(
            column([
              text('{{shop_name}}', { size: 17, line: 24, color: c.soft.text, pad: '0 0 6px', bold: true }),
              small(block.tagline),
              small(block.contactLine),
              small(block.legalNote),
              text(
                `<a href="${link(kit.shopUrl)}" style="color:${at(c.soft.text)};text-decoration:underline;">Intră în magazin</a><br/><a href="{{unsubscribe_url}}" style="color:${at(c.soft.text)};text-decoration:underline;">${escapeHtml(block.unsubscribeLabel || 'Dezabonare')}</a>`,
                { size: 15, line: 32, color: c.soft.text, pad: '0' },
              ),
            ]),
            c.canvas,
            '28px 24px 36px',
          ),
        );
        break;
      }
    }
  }

  if (!hasFooterUnsubscribe) {
    sections.push(
      section(
        column([
          text(
            `{{shop_name}}<br/><a href="{{unsubscribe_url}}" style="color:${at(c.soft.text)};text-decoration:underline;">Dezabonare</a>`,
            { size: 15, line: 32, color: c.soft.text, pad: '0' },
          ),
        ]),
        c.canvas,
        '24px',
      ),
    );
  }

  return `<mjml lang="ro">
  <mj-head>
    <mj-title>${escapeHtml(options.title || kit.shopName)}</mj-title>
    <mj-preview>${escapeHtml(options.preheader || kit.announcementText)}</mj-preview>
    <mj-attributes>
      <mj-all font-family="${at(SANS)}" />
    </mj-attributes>
  </mj-head>
  <mj-body background-color="${at(c.canvas)}" width="600px">${sections.join('')}
  </mj-body>
</mjml>`;
}

export const SALE_COLOR = '#b3261e';
export const WARM = { bg: '#fff4e5', border: '#f0b97a', text: '#7a3209' };

export function isReduced(item: Pick<StudioProductItem, 'salePrice' | 'regularPrice'>): boolean {
  return Number(item.salePrice) > 0 && Number(item.salePrice) < Number(item.regularPrice);
}

/** Exactly one header on top and one footer at the bottom; the footer carries the unsubscribe link. */
export function withFixedEnds(doc: StudioDocument, kit: StoreBrandKit): StudioDocument {
  const header = doc.blocks.find((b) => b.type === 'header') || createBlockOfType('header', kit);
  const footer = doc.blocks.find((b) => b.type === 'footer') || createBlockOfType('footer', kit);
  return {
    ...doc,
    blocks: [header, ...doc.blocks.filter((b) => b.type !== 'header' && b.type !== 'footer'), footer],
  };
}

/** Replaces personal fields with sample values, for previews only. */
export function withSampleValues(value: string, kit: StoreBrandKit): string {
  const samples: Record<string, string> = {
    first_name: 'Maria',
    last_name: 'Ionescu',
    full_name: 'Maria Ionescu',
    email: 'maria@example.com',
    city: 'Ploiești',
    shop_name: kit.shopName,
    shop_url: kit.shopUrl,
    support_email: kit.supportEmail,
    total_orders: '4',
    total_spent: '1.249 lei',
    last_order_date: '10 decembrie',
  };
  return (value || '').replace(/{{\s*(\w+)\s*}}/g, (tag, key: string) => samples[key] ?? tag);
}
