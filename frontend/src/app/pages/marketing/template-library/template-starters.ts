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
  /**
   * Text with a product picture beside it. With `photo`, only a product whose name matches is used;
   * if the shop has none, the author is asked for a picture.
   */
  row: (heading: string, body: string, values?: Partial<Extract<StudioBlock, { type: 'text' }>>, photo?: RegExp) => StudioBlock;
  /** Suggested products, after the ones the hero already shows. */
  products: (count: number, values?: Partial<Extract<StudioBlock, { type: 'products' }>>) => StudioBlock;
}

const WINTER = { primaryColor: '#24405c', accentColor: '#24405c', canvasBg: '#e9eff5', textColor: '#1b2735' };
const SPRING = { primaryColor: '#3d6145', accentColor: '#3d6145', canvasBg: '#eff4ea', textColor: '#22301f' };
const CHRISTMAS = { primaryColor: '#234736', accentColor: '#8a1420', canvasBg: '#fbf2e3', textColor: '#2f1d16' };
const MARCH = { primaryColor: '#8a2846', accentColor: '#8a2846', canvasBg: '#fbeef0', textColor: '#351822' };
const EASTER = { primaryColor: '#4d5f2a', accentColor: '#4d5f2a', canvasBg: '#f6f4e4', textColor: '#2b2f1c' };
const SUMMER = { primaryColor: '#1f5c6b', accentColor: '#1f5c6b', canvasBg: '#eaf4f4', textColor: '#17292e' };
const PLUM = { primaryColor: '#5b3a56', accentColor: '#5b3a56', canvasBg: '#f5eef3', textColor: '#2c1c2a' };
const LINEN = { primaryColor: '#6a4a2f', accentColor: '#6a4a2f', canvasBg: '#f5efe6', textColor: '#2d2118' };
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
    id: 'cele-mai-comandate',
    name: 'Cele mai comandate',
    category: 'noutati',
    when: 'Arăți modelele care chiar s-au vândut cel mai bine.',
    subject: 'Ce au ales clientele noastre',
    preheader: 'Cele mai comandate modele, la un loc',
    font: 'serif',
    blocks: ({ block, hero, products }) => [
      hero({
        eyebrow: 'Cele mai comandate',
        headline: 'Ce au ales clientele noastre',
        subheadline: 'Modelele cele mai comandate în [completează: perioada], ca să alegi mai ușor.',
        ctaLabel: 'Vezi toate modelele',
        surface: 'soft',
      }),
      products(1, { sectionTitle: 'Pe primul loc', columns: 1 }),
      products(4, { sectionTitle: 'Și cele care urmează' }),
      block('benefits'),
    ],
  },
  {
    id: 'o-culoare',
    name: 'O culoare, toată casa',
    category: 'noutati',
    when: 'Pui în valoare o singură culoare, în mai multe camere.',
    subject: 'O culoare care leagă toată casa',
    preheader: 'Idei pentru dormitor, pat de zi și camera de oaspeți',
    colors: PLUM,
    font: 'serif',
    blocks: ({ hero, row, products }) => [
      hero({
        eyebrow: 'Culoarea lunii',
        headline: '[completează: culoarea], din dormitor până în living',
        subheadline: 'O singură culoare, repetată în câteva locuri, face casa să pară mai așezată.',
        ctaLabel: 'Vezi culoarea în magazin',
        surface: 'brand',
      }),
      row('În dormitor', 'Începe cu lenjeria. Este suprafața cea mai mare din cameră și dă tonul.'),
      row('Pe canapea', 'O pătură sau două perne în aceeași nuanță sunt de ajuns.', { imageSide: 'right' }),
      products(4, { sectionTitle: 'Alege piesele' }),
    ],
  },
  {
    id: 'incepe-cu-perna',
    name: 'O schimbare mică',
    category: 'noutati',
    when: 'Propui un produs mic, ușor de cumpărat prima dată.',
    subject: 'Nu trebuie să schimbi tot patul',
    preheader: 'Poți începe cu ceva mic',
    font: 'serif',
    blocks: ({ block, row, products }) => [
      block('text', {
        heading: 'Nu trebuie să schimbi tot patul',
        body: 'Uneori ajunge un singur lucru nou, ca să simți diferența diseară.',
        align: 'center',
        surface: 'soft',
      }),
      row('O pernă nouă', 'Dacă rămâne turtită după ce o scuturi, probabil i-a venit timpul.', {}, /pern/i),
      row('Un cearșaf care stă pe loc', 'Cel cu elastic nu se strânge noaptea sub tine.', { imageSide: 'right' }, /elastic|cear[sș]af/i),
      products(2, { sectionTitle: 'Mici și la îndemână' }),
    ],
  },
  {
    id: 'din-atelier',
    name: 'Din atelierul nostru',
    category: 'noutati',
    when: 'Povestești cum se face un produs. Merge cel mai bine cu fotografiile voastre.',
    subject: 'Cum se face o lenjerie la noi',
    preheader: 'O scurtă vizită în atelier',
    colors: LINEN,
    font: 'serif',
    blocks: ({ block, products }) => [
      block('hero', {
        eyebrow: 'Din atelier',
        headline: 'Cum se face o lenjerie la noi',
        subheadline: 'Te luăm cu noi câteva minute, de la material până la colet.',
        ctaLabel: '',
        surface: 'soft',
      }),
      block('text', { heading: '1. Materialul', body: '[completează: de unde vine și cum îl alegeți]', imageSide: 'left' }),
      block('text', { heading: '2. Croitul și cusutul', body: '[completează: cine lucrează și la ce sunt atenți]', imageSide: 'right' }),
      block('text', { heading: '3. Ultima verificare', body: '[completează: ce verificați înainte să plece coletul]', imageSide: 'left' }),
      products(2, { sectionTitle: 'Făcute de noi' }),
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
    id: 'acces-inainte',
    name: 'Intri înaintea tuturor',
    category: 'oferte',
    when: 'Clienții fideli văd oferta cu adevărat mai devreme decât ceilalți.',
    subject: 'Pentru tine, oferta începe mai devreme',
    preheader: 'Ai timp să alegi în liniște, înaintea tuturor',
    colors: PLUM,
    font: 'serif',
    reducedOnly: true,
    blocks: ({ block, products }) => [
      block('hero', {
        eyebrow: 'Doar pentru clienții noștri',
        headline: 'Intri înaintea tuturor',
        subheadline: 'Ai mai cumpărat de la noi, așa că vezi prima oferta. Pentru ceilalți începe pe [completează: data].',
        ctaLabel: 'Alege în liniște',
        surface: 'brand',
      }),
      products(4, { sectionTitle: 'Deja la preț redus' }),
      block('text', {
        heading: 'Mulțumim că ești cu noi',
        body: 'Dacă vrei un sfat înainte să alegi, răspunde la acest email.',
        align: 'center',
        surface: 'soft',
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
    id: 'cadouri-pe-persoane',
    name: 'Câte un cadou pentru fiecare',
    category: 'sarbatori',
    when: 'Ajuți clienta să găsească repede cadoul potrivit pentru cineva anume.',
    subject: 'Un cadou pentru fiecare de pe listă',
    preheader: 'Pentru mama, pentru cei mici și pentru tine',
    colors: CHRISTMAS,
    font: 'serif',
    blocks: ({ block, row, products }) => [
      block('hero', {
        eyebrow: 'Idei de cadouri',
        headline: 'Un cadou pentru fiecare de pe listă',
        subheadline: 'Lucruri care se folosesc seară de seară, nu doar în ziua în care se despachetează.',
        ctaLabel: 'Vezi toate ideile',
        surface: 'brand',
      }),
      row('Pentru mama', '[completează: produsul și de ce i-ar plăcea]'),
      row('Pentru cine este mereu înfrigurat', '[completează: produsul și de ce ține de cald]', { imageSide: 'right' }, /pilot|p[aă]tur|cocolino|plapum/i),
      row('Pentru tinerii care s-au mutat', '[completează: produsul și de ce le-ar prinde bine]'),
      row('Și ceva pentru tine', '[completează: un mic răsfăț]', { imageSide: 'right' }),
      products(2, { sectionTitle: 'Dacă încă nu te-ai hotărât' }),
      block('urgency', { headline: 'Comandă până pe [completează: data], ca să ajungă la timp', tone: 'brand' }),
    ],
  },
  {
    id: 'ultima-zi-livrare',
    name: 'Până când mai comanzi',
    category: 'sarbatori',
    when: 'Se apropie o sărbătoare și oamenii întreabă dacă mai ajunge coletul.',
    subject: 'Până când mai poți comanda',
    preheader: 'Zilele de livrare și ce mai avem în stoc',
    font: 'sans',
    blocks: ({ block, products }) => [
      block('text', {
        heading: 'Până când mai poți comanda',
        body: 'Curierii sunt aglomerați în această perioadă. Cu cât comanzi mai devreme, cu atât ești mai liniștită.',
        align: 'center',
        surface: 'soft',
      }),
      block('urgency', {
        badge: 'Ultima zi de comandă',
        headline: '[completează: ziua și ora]',
        subtext: 'pentru colete care ajung până la [completează: sărbătoarea]',
        tone: 'brand',
      }),
      products(4, { sectionTitle: 'În stoc acum' }),
      block('text', {
        heading: 'Nu mai ajunge la timp?',
        body: 'Sună-ne sau răspunde la acest email. Îți spunem cinstit ce se mai poate face.',
        align: 'center',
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
    id: 'patul-pe-straturi',
    name: 'Patul pe straturi',
    category: 'sarbatori',
    when: 'Arăți cum se îmbracă patul iarna și ce se mai poate adăuga.',
    subject: 'Ți-e frig noaptea? Mai pune un strat',
    preheader: 'Nu ai nevoie neapărat de altă pilotă',
    colors: LINEN,
    font: 'serif',
    blocks: ({ block, hero, row, products }) => [
      hero({
        eyebrow: 'Pentru nopțile reci',
        headline: 'Păstrează ce ai. Mai pune un strat.',
        subheadline: 'Straturile subțiri se scot ușor când se încălzește. Uite cum le așezăm noi.',
        ctaLabel: '',
        surface: 'soft',
      }),
      row('1. Lenjeria', 'Stratul care îți atinge pielea. Iarna, finetul este mai plăcut la atingere când te bagi în pat.', {}, /finet|lenjerie/i),
      row('2. Pilota', 'Scutur-o înainte de culcare, ca umplutura să se așeze uniform.', { imageSide: 'right' }, /pilot|plapum/i),
      row('3. Cuvertura sau pătura', 'O pui peste pilotă în nopțile cele mai reci și o dai jos dimineața.', {}, /cuvertur|p[aă]tur|pled/i),
      products(4, { sectionTitle: 'Alege stratul care îți lipsește' }),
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
    id: 'nopti-calde',
    name: 'Nopți calde',
    category: 'sarbatori',
    when: 'Vara, când pilota groasă nu mai e de suportat.',
    subject: 'Pentru nopțile prea calde',
    preheader: 'Țesături subțiri, în care te odihnești',
    colors: SUMMER,
    font: 'sans',
    blocks: ({ block, hero, products }) => [
      hero({
        headline: 'Prea cald ca să dormi?',
        subheadline: 'Lenjerii ușoare și pilote subțiri, pentru nopțile de vară.',
        ctaLabel: 'Vezi modelele de vară',
        surface: 'brand',
        imagePosition: 'bottom',
      }),
      block('text', {
        heading: 'Trei obiceiuri care ajută',
        body: 'Ține draperiile trase în timpul zilei.\n\nAerisește seara, după ce se răcorește.\n\nLasă pe pat doar un cearșaf sau o pilotă subțire.',
        surface: 'soft',
      }),
      products(4, { sectionTitle: 'Ușoare, pentru vară' }),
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
    id: 'bun-venit',
    name: 'Bun venit',
    category: 'clienti',
    when: 'Primul email pentru cine s-a abonat de curând.',
    subject: 'Bine ai venit la noi',
    preheader: 'Cine suntem și cum te putem ajuta',
    font: 'serif',
    blocks: ({ block, hero, row, products }) => [
      hero({
        headline: 'Bine ai venit!',
        subheadline: 'Ne bucurăm că ești aici. Îți scriem când avem modele noi, oferte sau un sfat bun pentru casă.',
        ctaLabel: 'Uită-te prin magazin',
        surface: 'soft',
      }),
      row('Cine suntem', '[completează: povestea magazinului, în două sau trei propoziții]'),
      row('Te ajutăm să alegi', 'Nu știi ce mărime sau ce material ți se potrivește? Răspunde la acest email și îți scriem noi.', { imageSide: 'right' }),
      products(4, { sectionTitle: 'Câteva modele, pentru început' }),
      block('benefits'),
    ],
  },
  {
    id: 'parerea-unei-cliente',
    name: 'Cuvintele unei cliente',
    category: 'clienti',
    when: 'Ai o părere adevărată și acordul clientei să o arăți.',
    subject: 'Ce ne-a scris o clientă',
    preheader: 'O părere adevărată despre un model de la noi',
    colors: LINEN,
    font: 'serif',
    blocks: ({ block, products }) => [
      block('hero', {
        eyebrow: 'Ne-a scris o clientă',
        headline: '„[completează: cuvintele ei, exact cum le-a scris]”',
        subheadline: '[completează: prenumele și orașul, cu acordul ei]',
        ctaLabel: '',
        surface: 'soft',
      }),
      products(1, { sectionTitle: 'Modelul despre care vorbește', columns: 1, ctaLabel: 'Vezi detalii și mărimi' }),
      block('text', {
        heading: 'Tu ce părere ai?',
        body: 'Dacă ai cumpărat de la noi, scrie-ne cum ți se pare. Citim fiecare răspuns.',
        align: 'center',
      }),
    ],
  },
  {
    id: 'cere-o-parere',
    name: 'Cum dormi în lenjeria nouă?',
    category: 'clienti',
    when: 'La câteva săptămâni după comandă, ca să ceri o părere.',
    subject: 'Cum ți se pare lenjeria?',
    preheader: 'Ne ajută mult să știm, chiar și în două rânduri',
    font: 'serif',
    blocks: ({ block }) => [
      block('text', {
        heading: 'Cum dormi în lenjeria nouă?',
        body: 'A trecut puțin timp de la comandă și ne-ar prinde bine părerea ta, bună sau mai puțin bună.\n\nRăspunde la acest email, chiar și în două rânduri:',
        surface: 'soft',
      }),
      block('text', { heading: 'Ce îți place cel mai mult?', body: 'Materialul, culoarea, croiala sau altceva.' }),
      block('text', { heading: 'Ce ai schimba?', body: 'Spune-ne direct. Așa facem modelele următoare mai bune.' }),
      block('text', {
        heading: 'Ceva nu e în regulă?',
        body: 'Scrie-ne sau sună-ne și găsim împreună o soluție.\n\nCu drag,\n[completează: numele tău]\n{{shop_name}}',
        surface: 'soft',
      }),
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
    id: 'doua-modele',
    name: 'Două modele, față în față',
    category: 'sfaturi',
    when: 'Clientele ezită între două produse și vrei să le ajuți.',
    subject: 'Care dintre ele ți se potrivește?',
    preheader: 'Două modele, comparate pe scurt',
    font: 'serif',
    blocks: ({ block, products }) => [
      block('text', {
        heading: 'Care ți se potrivește?',
        body: 'Amândouă sunt alegeri bune. Uite prin ce se deosebesc.',
        align: 'center',
        surface: 'soft',
      }),
      products(2, { sectionTitle: '' }),
      block('text', { heading: 'Alege-l pe primul dacă', body: '[completează: pentru cine este, de exemplu cine doarme mai răcoros]' }),
      block('spacer'),
      block('text', { heading: 'Alege-l pe al doilea dacă', body: '[completează: pentru cine este, de exemplu cine vrea ceva gros]' }),
      block('text', {
        heading: 'Tot nu ești sigură?',
        body: 'Răspunde la acest email și spune-ne cum dormi. Te ajutăm să alegi.',
        align: 'center',
        surface: 'soft',
      }),
    ],
  },
  {
    id: 'camera-de-oaspeti',
    name: 'Camera de oaspeți',
    category: 'sfaturi',
    when: 'Înainte de sărbători sau de vacanțe, când vine lumea în vizită.',
    subject: 'Vin musafiri? Lista pentru camera de oaspeți',
    preheader: 'Patru lucruri de pregătit din timp',
    font: 'serif',
    blocks: ({ block, hero, row, products }) => [
      hero({
        eyebrow: 'Vin musafiri?',
        headline: 'Lista pentru camera de oaspeți',
        subheadline: 'Patru lucruri de pregătit din timp, ca să nu cauți o pernă la miezul nopții.',
        ctaLabel: '',
      }),
      row('1. O lenjerie de schimb', 'Ca patul să fie proaspăt, chiar dacă a dormit cineva acolo săptămâna trecută.', {}, /lenjerie/i),
      row('2. Încă o pernă', 'Unii dorm cu capul sus, alții aproape fără pernă. Lasă-i să aleagă.', { imageSide: 'right' }, /pern/i),
      row('3. Prosoape curate', 'Un set pentru fiecare, lăsat la vedere pe pat.', {}, /prosop|prosoape/i),
      row('4. Ceva în plus de învelit', 'Cui îi este frig nu spune mereu. O pătură la picioarele patului rezolvă.', { imageSide: 'right' }, /p[aă]tur|cuvertur|pilot|pled/i),
      products(2, { sectionTitle: 'Ca să ai totul pregătit' }),
      block('benefits'),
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

/** Pictures without a theme show bedding, so pillows and throws stay free for the rows that name them. */
const BEDDING = /lenjerie/i;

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

  const take = (name: RegExp) => {
    const at = pool.findIndex((p) => name.test(p.title));
    return at < 0 ? undefined : pool.splice(at, 1)[0];
  };

  const make: Maker = {
    block: (type, values = {}) => ({ ...createBlockOfType(type, kit), ...values }) as never,
    hero: (values) => {
      const shown = take(BEDDING) || pool.shift();
      return {
        ...createBlockOfType('hero', kit),
        imageUrl: shown?.imageUrl || '',
        imageAlt: shown?.title || '',
        ...values,
      } as StudioBlock;
    },
    row: (heading, body, values = {}, photo) => {
      const shown = photo ? take(photo) : take(BEDDING) || pool.shift();
      return {
        ...createBlockOfType('text', kit),
        heading,
        body,
        imageUrl: shown?.imageUrl || '',
        imageAlt: shown?.title || '',
        imageSide: 'left',
        ...values,
      } as StudioBlock;
    },
    products: (count, values = {}) =>
      ({ ...createBlockOfType('products', kit), items: pool.splice(0, count), ...values }) as StudioBlock,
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
