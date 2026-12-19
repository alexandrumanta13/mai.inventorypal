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

export const STORE_BRAND_KITS: ReadonlyArray<StoreBrandKit> = [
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

export function getBrandKitByDomainId(domainId?: number | null): StoreBrandKit {
  const numeric = Number(domainId || 0);
  return STORE_BRAND_KITS.find((kit) => kit.domainId === numeric) || STORE_BRAND_KITS[0];
}

export function getBrandKitByShopDomain(shopDomain?: string | null): StoreBrandKit {
  const clean = String(shopDomain || '').trim().toLowerCase();
  return STORE_BRAND_KITS.find((kit) => kit.shopDomain === clean) || STORE_BRAND_KITS[0];
}
