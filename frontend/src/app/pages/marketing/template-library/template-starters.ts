import {
  StoreBrandKit,
  SuppliKitCatalogProduct,
} from '../../../services/marketing-templates.service';
import {
  catalogProductToStudioItem,
  createBlockOfType,
  isReduced,
  slugifyUtm,
  StudioBlock,
  StudioBlockType,
  StudioDocument,
  StudioProductItem,
  StudioThemeOverrides,
} from '../template-editor/studio-compiler.model';

export type StarterCategory = 'noutati' | 'oferte' | 'sarbatori' | 'clienti' | 'sfaturi';

export const STARTER_CATEGORIES: ReadonlyArray<{ id: StarterCategory; label: string }> = [
  { id: 'noutati', label: 'Noutăți' },
  { id: 'oferte', label: 'Oferte' },
  { id: 'sarbatori', label: 'Sărbători și anotimpuri' },
  { id: 'clienti', label: 'Pentru clienți' },
  { id: 'sfaturi', label: 'Sfaturi' },
];

export interface TemplateStarter {
  id: string;
  name: string;
  category: StarterCategory;
  /** When to use it, in one sentence. */
  when: string;
  subject: string;
  preheader: string;
  /** Left out: the store's own colours. */
  colors?: Required<Pick<StudioThemeOverrides, 'primaryColor' | 'accentColor' | 'canvasBg' | 'textColor'>>;
  font: 'serif' | 'sans';
  /** Suggest only products that really have a lower price now. */
  reducedOnly?: boolean;
  blocks: (make: Maker) => StudioBlock[];
}

interface Maker {
  block: <T extends StudioBlockType>(
    type: T,
    values?: Partial<Extract<StudioBlock, { type: T }>>,
  ) => Extract<StudioBlock, { type: T }>;
  /** A hero whose picture is the first suggested product, so the model never opens empty. */
  hero: (values: Partial<Extract<StudioBlock, { type: 'hero' }>>) => StudioBlock;
  /** Suggested products, after the ones the hero already shows. */
  products: (count: number, values?: Partial<Extract<StudioBlock, { type: 'products' }>>) => StudioBlock;
}

const WINTER = { primaryColor: '#24405c', accentColor: '#24405c', canvasBg: '#e9eff5', textColor: '#1b2735' };
const SPRING = { primaryColor: '#3d6145', accentColor: '#3d6145', canvasBg: '#eff4ea', textColor: '#22301f' };
const CHRISTMAS = { primaryColor: '#234736', accentColor: '#8a1420', canvasBg: '#fbf2e3', textColor: '#2f1d16' };
const MARCH = { primaryColor: '#8a2846', accentColor: '#8a2846', canvasBg: '#fbeef0', textColor: '#351822' };
const EASTER = { primaryColor: '#4d5f2a', accentColor: '#4d5f2a', canvasBg: '#f6f4e4', textColor: '#2b2f1c' };
const BLACK = { primaryColor: '#19191d', accentColor: '#b3261e', canvasBg: '#efeff1', textColor: '#19191d' };

/**
 * Nothing here states a price, a discount, a deadline or a stock level: those stay as
 * "[completează: ...]" and publishing is blocked until the author fills them in.
 * First names are left out on purpose: the server writes "Client" when the name is missing.
 */
export const TEMPLATE_STARTERS: ReadonlyArray<TemplateStarter> = [
  {
    id: 'colectie-noua',
    name: 'Colecție nouă',
    category: 'noutati',
    when: 'Ai primit modele noi și vrei să le arăți.',
    subject: 'Modele noi pentru dormitorul tău',
    preheader: 'Am pus deoparte câteva, ca să le vezi prima',
    font: 'serif',
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'Au sosit modelele noi',
        subheadline: 'Culori liniștite și țesături plăcute la atingere, pentru un dormitor în care te odihnești cu adevărat.',
        ctaLabel: 'Vezi modelele noi',
      }),
      products(4, { sectionTitle: 'Alese pentru tine' }),
      block('benefits'),
    ],
  },
  {
    id: 'un-singur-produs',
    name: 'Un singur produs',
    category: 'noutati',
    when: 'Vrei să scoți în față un model anume.',
    subject: 'Un model pe care merită să-l vezi',
    preheader: 'Ți-l arătăm de aproape',
    font: 'serif',
    blocks: ({ block, products }) => [
      block('text', {
        heading: 'Un model pe care merită să-l vezi de aproape',
        body: '[completează: de ce ai ales acest model, în una sau două propoziții]',
        align: 'center',
        surface: 'soft',
      }),
      products(1, { sectionTitle: '', columns: 1, ctaLabel: 'Vezi detalii și mărimi' }),
      block('text', {
        heading: 'Ai o întrebare?',
        body: 'Răspunde la acest email sau sună-ne. Te ajutăm să alegi mărimea și culoarea potrivite.',
        align: 'center',
      }),
    ],
  },
  {
    id: 'din-nou-in-stoc',
    name: 'Din nou în stoc',
    category: 'noutati',
    when: 'S-au întors modele care se epuizaseră.',
    subject: 'S-au întors în stoc',
    preheader: 'Modelele pe care le-ați căutat sunt din nou aici',
    font: 'sans',
    blocks: ({ block, products }) => [
      block('hero', {
        headline: 'S-au întors în stoc',
        subheadline: 'Dacă ai ratat data trecută modelul care ți-a plăcut, uită-te din nou.',
        ctaLabel: 'Vezi ce s-a întors',
        surface: 'brand',
      }),
      products(4, { sectionTitle: 'Disponibile din nou' }),
      block('benefits'),
    ],
  },
  {
    id: 'reduceri',
    name: 'Reduceri',
    category: 'oferte',
    when: 'Ai prețuri reduse la mai multe produse.',
    subject: 'Reduceri la lenjerii de pat',
    preheader: 'Vezi modelele cu preț redus',
    font: 'sans',
    reducedOnly: true,
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'Reduceri de [completează: procentul] la lenjerii',
        subheadline: 'Am strâns aici modelele cu preț redus, ca să alegi pe îndelete.',
        ctaLabel: 'Vezi reducerile',
      }),
      block('urgency', { headline: 'Oferta ține până [completează: ziua și ora]' }),
      products(6, { sectionTitle: 'Modele cu preț redus' }),
      block('benefits'),
    ],
  },
  {
    id: 'voucher',
    name: 'Voucher',
    category: 'oferte',
    when: 'Oferi un cod de reducere creat deja în magazin.',
    subject: 'Ai un voucher la noi',
    preheader: 'Codul este în email',
    font: 'serif',
    blocks: ({ block, products }) => [
      block('text', {
        heading: 'Un mic cadou de la noi',
        body: 'Alege ce îți place, scrie codul de mai jos în coș și reducerea se aplică pe loc.',
        align: 'center',
      }),
      block('coupon', { headline: '[completează: reducerea] la comanda ta' }),
      products(4, { sectionTitle: 'Câteva idei' }),
    ],
  },
  {
    id: 'ultimele-zile',
    name: 'Ultimele zile de ofertă',
    category: 'oferte',
    when: 'O ofertă reală se termină și vrei să amintești de ea.',
    subject: 'Oferta se încheie în curând',
    preheader: 'Mai ai timp să alegi',
    font: 'sans',
    reducedOnly: true,
    blocks: ({ block, products }) => [
      block('hero', {
        headline: 'Mai ai timp până [completează: ziua și ora]',
        subheadline: 'Dacă ai pus ochii pe ceva, acum e momentul să te hotărăști.',
        ctaLabel: 'Vezi oferta',
        surface: 'brand',
      }),
      products(4, { sectionTitle: 'Încă la preț redus' }),
      block('text', {
        heading: '',
        body: 'Dacă nu ești sigură ce mărime îți trebuie, răspunde la acest email. Te ajutăm cu drag.',
        align: 'center',
      }),
    ],
  },
  {
    id: 'black-friday',
    name: 'Black Friday',
    category: 'oferte',
    when: 'Pentru campania mare din noiembrie.',
    subject: 'Black Friday la lenjerii și pilote',
    preheader: 'Vezi modelele cu preț redus',
    colors: BLACK,
    font: 'sans',
    reducedOnly: true,
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'Black Friday: reduceri de [completează: procentul]',
        subheadline: 'Am strâns modelele reduse într-un singur loc, ca să alegi pe îndelete.',
        ctaLabel: 'Intră la Black Friday',
        surface: 'brand',
        imagePosition: 'bottom',
      }),
      products(6, { sectionTitle: 'Începe cu acestea' }),
      block('urgency', { headline: 'Oferta ține până [completează: ziua și ora]' }),
    ],
  },
  {
    id: 'craciun',
    name: 'Crăciun',
    category: 'sarbatori',
    when: 'Cadouri și lenjerii pentru casa de sărbători.',
    subject: 'Casa pregătită de Crăciun',
    preheader: 'Idei de cadouri care se folosesc în fiecare zi',
    colors: CHRISTMAS,
    font: 'serif',
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'De Crăciun, acasă e cel mai frumos',
        subheadline: 'Lenjerii și pilote pentru cei care vin în vizită și pentru cei care rămân peste noapte.',
        ctaLabel: 'Vezi ideile de cadouri',
        surface: 'soft',
      }),
      products(4, { sectionTitle: 'Cadouri care țin de cald' }),
      block('urgency', {
        headline: 'Comandă până pe [completează: data], ca să ajungă la timp',
        tone: 'brand',
      }),
    ],
  },
  {
    id: 'martie',
    name: '1 și 8 Martie',
    category: 'sarbatori',
    when: 'Un gând bun pentru cliente, la început de primăvară.',
    subject: 'La mulți ani, de la toată echipa',
    preheader: 'Un gând bun și câteva flori pentru casă',
    colors: MARCH,
    font: 'serif',
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'La mulți ani!',
        subheadline: 'Ai grijă de toată lumea. Azi, alege ceva frumos și pentru tine.',
        ctaLabel: 'Alege ceva pentru tine',
        surface: 'brand',
        imagePosition: 'bottom',
      }),
      block('text', {
        heading: 'Îți mulțumim',
        body: 'Că ne citești, că ne scrii și că ne recomanzi mai departe. Pentru noi contează mult.',
        align: 'center',
        surface: 'soft',
      }),
      products(4, { sectionTitle: 'Flori pentru dormitor' }),
    ],
  },
  {
    id: 'paste',
    name: 'Paște',
    category: 'sarbatori',
    when: 'Casa curată și pregătită pentru musafiri.',
    subject: 'Casa pregătită de Paște',
    preheader: 'Lenjerii proaspete pentru cei dragi',
    colors: EASTER,
    font: 'serif',
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'Casa primenită, masa plină',
        subheadline: 'Așternuturi curate pentru cei care vin acasă de sărbători.',
        ctaLabel: 'Vezi modelele',
        surface: 'soft',
      }),
      products(4, { sectionTitle: 'Pentru camera de oaspeți' }),
      block('urgency', {
        headline: 'Comandă până pe [completează: data], ca să ajungă la timp',
        tone: 'brand',
      }),
    ],
  },
  {
    id: 'iarna',
    name: 'Nopți reci',
    category: 'sarbatori',
    when: 'Pilote și țesături groase, când se lasă frigul.',
    subject: 'Pentru nopțile reci',
    preheader: 'Pilote și lenjerii în care te încălzești repede',
    colors: WINTER,
    font: 'serif',
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'Afară e frig. În pat, nu.',
        subheadline: 'Pilote, pături și lenjerii plăcute la atingere, pentru serile lungi de iarnă.',
        ctaLabel: 'Vezi ce ține de cald',
        surface: 'brand',
      }),
      products(4, { sectionTitle: 'Pentru somn bun iarna' }),
      block('benefits'),
    ],
  },
  {
    id: 'primavara',
    name: 'Primăvară în dormitor',
    category: 'sarbatori',
    when: 'Se schimbă pilota groasă și culorile.',
    subject: 'E timpul să schimbăm așternuturile',
    preheader: 'Culori deschise și pilote mai subțiri',
    colors: SPRING,
    font: 'serif',
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'Deschide ferestrele, schimbă așternuturile',
        subheadline: 'Culori deschise și pilote mai subțiri, pentru nopțile de primăvară.',
        ctaLabel: 'Vezi culorile de primăvară',
        surface: 'soft',
        align: 'left',
      }),
      products(4, { sectionTitle: 'Proaspete și ușoare' }),
      block('categories', { sectionTitle: 'Ce mai schimbi acum' }),
    ],
  },
  {
    id: 'multumim',
    name: 'Mulțumim',
    category: 'clienti',
    when: 'Pentru cine a cumpărat de curând sau cumpără des.',
    subject: 'Mulțumim că ne-ai ales',
    preheader: 'Câteva rânduri de la echipa noastră',
    font: 'serif',
    blocks: ({ block, products }) => [
      block('text', {
        heading: 'Mulțumim din suflet',
        body: 'Ai avut încredere în noi și ne bucurăm.\n\nSperăm că dormi bine în lenjeria aleasă. Dacă ceva nu este cum te-ai așteptat, răspunde la acest email și găsim împreună o soluție.',
        ctaLabel: '',
        surface: 'soft',
      }),
      products(2, { sectionTitle: 'S-ar potrivi cu ce ai deja' }),
      block('benefits'),
    ],
  },
  {
    id: 'ne-e-dor',
    name: 'Ne e dor de tine',
    category: 'clienti',
    when: 'Pentru cine nu a mai cumpărat de mult.',
    subject: 'Nu ne-am mai văzut de mult',
    preheader: 'Uite ce s-a schimbat de la ultima ta vizită',
    font: 'serif',
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'Nu ne-am mai văzut de mult',
        subheadline: 'Între timp au apărut modele și culori noi. Poate găsești ceva pe placul tău.',
        ctaLabel: 'Vezi ce e nou',
      }),
      products(4, { sectionTitle: 'Apărute de curând' }),
      block('text', {
        heading: 'Vrei mai puține emailuri?',
        body: 'Poți să te dezabonezi oricând, din linkul de la finalul acestui email. Nu ne supărăm.',
        align: 'center',
        surface: 'soft',
      }),
    ],
  },
  {
    id: 'scrisoare',
    name: 'Scrisoare simplă',
    category: 'clienti',
    when: 'Un mesaj personal, fără produse și fără grabă.',
    subject: 'Câteva rânduri de la noi',
    preheader: 'Un mesaj scurt de la echipa noastră',
    font: 'serif',
    blocks: ({ block }) => [
      block('text', {
        heading: 'Bună ziua,',
        body: '[completează: mesajul tău, în două sau trei paragrafe scurte]\n\nCu drag,\n[completează: numele tău]\n{{shop_name}}',
      }),
    ],
  },
  {
    id: 'ghid-marimi',
    name: 'Cum alegi mărimea',
    category: 'sfaturi',
    when: 'Un sfat util, care reduce și retururile.',
    subject: 'Cum alegi mărimea potrivită',
    preheader: 'Trei măsurători și ai răspunsul',
    font: 'sans',
    blocks: ({ block, products }) => [
      block('hero', {
        headline: 'Cum alegi mărimea lenjeriei',
        subheadline: 'Ai nevoie de o ruletă și de două minute.',
        ctaLabel: '',
        surface: 'brand',
      }),
      block('text', {
        heading: '1. Măsoară salteaua',
        body: 'Notează lățimea, lungimea și înălțimea saltelei, nu ale patului.',
      }),
      block('text', {
        heading: '2. Măsoară pilota',
        body: 'Husa trebuie să aibă aceeași mărime ca pilota. Dacă e mai mare, pilota se strânge într-un colț.',
      }),
      block('text', {
        heading: '3. Lasă loc de împăturit',
        body: 'Cearșaful fără elastic trebuie să fie mai lat și mai lung decât salteaua, ca să îl poți prinde sub ea.',
      }),
      products(2, { sectionTitle: 'Câteva modele de la noi' }),
      block('text', {
        heading: 'Nu ești sigură?',
        body: 'Trimite-ne măsurile ca răspuns la acest email și îți spunem ce se potrivește.',
        align: 'center',
        surface: 'soft',
      }),
    ],
  },
  {
    id: 'ingrijire',
    name: 'Cum îngrijești așternuturile',
    category: 'sfaturi',
    when: 'Un email util după cumpărare, fără ofertă.',
    subject: 'Așternuturi frumoase mai mult timp',
    preheader: 'Patru obiceiuri simple la spălat și la uscat',
    font: 'serif',
    blocks: ({ block, products }) => [
      block('text', {
        heading: 'Ca să rămână frumoase mai mult timp',
        body: 'Patru obiceiuri simple, bune pentru aproape orice lenjerie.',
        align: 'center',
        surface: 'soft',
      }),
      block('text', {
        heading: 'La spălat',
        body: 'Citește întâi eticheta: acolo găsești temperatura potrivită.\n\nÎntoarce fețele de pernă și husa pe dos și închide fermoarele sau nasturii.',
      }),
      block('spacer'),
      block('text', {
        heading: 'La uscat',
        body: 'Scutură lenjeria înainte să o întinzi, ca să aibă mai puține cute.\n\nCulorile închise se usucă mai bine la umbră.',
      }),
      products(2, { sectionTitle: 'Pentru când vrei să le schimbi' }),
    ],
  },
];

/** Builds the email of a starter, with products taken from the store's own catalogue. */
export function buildStarter(
  starter: TemplateStarter,
  kit: StoreBrandKit,
  catalog: SuppliKitCatalogProduct[] = [],
  name = starter.name,
): StudioDocument {
  const pool: StudioProductItem[] = catalog
    .filter((p) => p.inStock && p.stock > 0 && p.imageUrl && (!starter.reducedOnly || isReduced(p)))
    .map(catalogProductToStudioItem);
  // Each model starts from another product, so the gallery does not repeat one picture.
  const shift = pool.length ? TEMPLATE_STARTERS.indexOf(starter) % pool.length : 0;
  pool.push(...pool.splice(0, shift));
  let next = 0;

  const make: Maker = {
    block: (type, values = {}) => ({ ...createBlockOfType(type, kit), ...values }) as never,
    hero: (values) => {
      const shown = pool[next];
      if (shown) next += 1;
      return {
        ...createBlockOfType('hero', kit),
        imageUrl: shown?.imageUrl || '',
        imageAlt: shown?.title || '',
        ...values,
      } as StudioBlock;
    },
    products: (count, values = {}) => {
      const items = pool.slice(next, next + count);
      next += items.length;
      return { ...createBlockOfType('products', kit), items, ...values } as StudioBlock;
    },
  };

  return {
    studioVersion: 1,
    domainId: Number(kit.domainId),
    shopDomain: kit.shopDomain,
    utmCampaign: slugifyUtm(name),
    theme: {
      primaryColor: kit.primaryColor,
      accentColor: kit.accentColor,
      canvasBg: kit.canvasBg,
      textColor: kit.textColor,
      ...starter.colors,
      headingFont: starter.font,
    },
    blocks: [
      make.block('header', { showAnnouncement: false }),
      ...starter.blocks(make),
      make.block('footer'),
    ],
  };
}
