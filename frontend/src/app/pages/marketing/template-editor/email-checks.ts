import { SuppliKitCatalogProduct } from '../../../services/marketing-templates.service';
import { isReduced, StudioBlock, StudioDocument } from './studio-compiler.model';

export interface EmailCheck {
  level: 'error' | 'warning';
  text: string;
  /** Block to open when the author clicks the problem; null opens the email settings. */
  blockId: string | null;
  /** The price in the email differs from the shop; the editor offers to update it. */
  stalePrice?: boolean;
}

/** Text the author still has to write, e.g. "[completează: data]". Publishing stops on it. */
export const UNFINISHED = /\[completeaz[ăa][^\]]*\]/gi;

const GMAIL_LIMIT_BYTES = 102_400;

function unfinishedIn(value: unknown): string[] {
  if (typeof value === 'string') return value.match(UNFINISHED) || [];
  if (value && typeof value === 'object') return Object.values(value).flatMap(unfinishedIn);
  return [];
}

function isWebLink(url: string | undefined): boolean {
  return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test((url || '').trim()) || /^{{shop_url}}/.test(url || '');
}

export function checkEmail(input: {
  doc: StudioDocument | null;
  subject: string;
  preheader: string;
  htmlBytes?: number;
  /** Products read from the shop just now; null when the shop did not answer. */
  live: Map<string, SuppliKitCatalogProduct> | null;
}): EmailCheck[] {
  const { doc, subject, preheader, htmlBytes = 0, live } = input;
  const out: EmailCheck[] = [];
  const add = (level: EmailCheck['level'], text: string, block: StudioBlock | null = null) =>
    out.push({ level, text, blockId: block?.id ?? null });

  if (!subject.trim()) add('error', 'Emailul nu are subiect.');
  else if (subject.length > 70) add('warning', 'Subiectul are peste 70 de caractere. Pe telefon se vede doar începutul.');
  if (!preheader.trim()) add('warning', 'Lipsește textul de lângă subiect. Gmail va pune acolo primele cuvinte din email.');
  for (const found of [...unfinishedIn(subject), ...unfinishedIn(preheader)]) {
    add('error', `De completat în subiect sau lângă el: ${found}`);
  }
  if (htmlBytes >= GMAIL_LIMIT_BYTES) {
    add('warning', 'Emailul depășește 102 KB. Gmail îl taie și ascunde finalul, cu tot cu dezabonarea. Scoate câteva produse.');
  }

  for (const block of doc?.blocks || []) {
    for (const found of unfinishedIn(block)) add('error', `De completat: ${found}`, block);

    if (block.type === 'hero' || block.type === 'text' || block.type === 'coupon') {
      if (block.ctaLabel?.trim() && !isWebLink(block.ctaUrl)) {
        add('error', `Butonul „${block.ctaLabel}” nu are un link valid.`, block);
      }
    }
    if (block.type === 'hero' && block.imageUrl?.trim() && !block.imageAlt?.trim()) {
      add('warning', 'Imaginea principală nu are descriere. Cine nu vede imaginile nu află ce arată.', block);
    }
    if (block.type === 'text' && block.imageUrl?.trim() && !block.imageAlt?.trim()) {
      add('warning', 'Fotografia de lângă text nu are descriere. Cine nu vede imaginile nu află ce arată.', block);
    }
    if (block.type === 'text' && block.imageSide && !block.imageUrl?.trim()) {
      add('warning', 'Lipsește fotografia de lângă text. Fără ea, emailul pleacă doar cu textul.', block);
    }
    if (block.type === 'coupon') {
      if (!block.code?.trim()) add('error', 'Voucherul nu are cod.', block);
      else add('warning', `Verifică în magazin că voucherul ${block.code} există și este activ.`, block);
    }
    if (block.type === 'categories') {
      for (const tile of block.items) {
        if (tile.label.trim() && !isWebLink(tile.url)) {
          add('error', `Categoria „${tile.label}” nu are un link valid.`, block);
        }
      }
      const urls = block.items.map((tile) => tile.url);
      if (urls.length > 1 && new Set(urls).size === 1) {
        add('warning', 'Toate categoriile duc la aceeași pagină.', block);
      }
    }
    if (block.type === 'products') {
      if (!block.items.length) add('error', 'Blocul de produse este gol. Alege produse sau șterge blocul.', block);
      for (const item of block.items) {
        const now = live?.get(item.sku);
        if (!now) {
          if (live) add('warning', `Stocul pentru „${item.title}” este necunoscut.`, block);
          continue;
        }
        if (!now.inStock || now.stock <= 0) {
          add('error', `„${item.title}” nu mai este în stoc.`, block);
        } else if (
          now.regularPrice !== item.regularPrice
          || isReduced(now) !== isReduced(item)
          || (isReduced(item) && now.salePrice !== item.salePrice)
        ) {
          out.push({
            level: 'error',
            text: `Prețul s-a schimbat în magazin la „${item.title}”.`,
            blockId: block.id,
            stalePrice: true,
          });
        }
      }
      if (!live && block.items.length) {
        add('warning', 'Prețurile și stocul nu au putut fi verificate acum.', block);
      }
    }
  }
  return out.sort((a, b) => Number(a.level === 'warning') - Number(b.level === 'warning'));
}
