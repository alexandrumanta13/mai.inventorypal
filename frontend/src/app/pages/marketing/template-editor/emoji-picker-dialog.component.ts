import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ALL_EMOJIS_DEDUPED,
  EMOJI_CATEGORIES,
  EmojiEntry,
  POPULAR_ECOMMERCE_EMOJIS,
} from './emoji-library.data';

const RECENT_STORAGE_KEY = 'mailpal_recent_emojis_v1';

@Component({
  selector: 'app-emoji-picker-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <dialog
      #dialogEl
      class="ep-dialog"
      [attr.closedby]="'any'"
      aria-labelledby="ep-dialog-title"
    >
      <header class="ep-head">
        <div>
          <h2 id="ep-dialog-title">Librărie Emoji — {{ targetLabel }}</h2>
          <p>Click pe orice emoji pentru a-l insera exact la poziția cursorului.</p>
        </div>
        <button class="ui-button" type="button" (click)="close()">Închide</button>
      </header>

      <div class="ep-toolbar">
        <input
          #searchInput
          class="ui-input ep-search"
          type="search"
          [(ngModel)]="query"
          placeholder="Caută în română: foc, pat, cadou, reducere, inimă, livrare, iarnă, crăciun..."
        />
        <label class="ep-keep">
          <input type="checkbox" [(ngModel)]="keepOpen" />
          <span>Inserează mai multe</span>
        </label>
      </div>

      @if (!query.trim()) {
        <div class="ep-cats" role="tablist" aria-label="Categorii emoji">
          <button
            type="button"
            [class.is-active]="activeCategory === 'recent'"
            (click)="activeCategory = 'recent'"
          >
            🕒 Populare & Recente
          </button>
          @for (cat of categories; track cat.id) {
            <button
              type="button"
              [class.is-active]="activeCategory === cat.id"
              (click)="activeCategory = cat.id"
            >
              {{ cat.icon }} {{ cat.label }}
            </button>
          }
        </div>
      }

      <div class="ep-body">
        @if (query.trim()) {
          @let results = filteredEmojis;
          @if (!results.length) {
            <div class="ep-empty">
              Niciun emoji găsit pentru „{{ query }}”. Încearcă: <em>foc, pat, cadou, stea, inimă, livrare</em>.
            </div>
          } @else {
            <div class="ep-section-label">Rezultate căutare ({{ results.length }})</div>
            <div class="ep-grid">
              @for (item of results; track item.char) {
                <button
                  type="button"
                  class="ep-btn"
                  [title]="item.nameRo"
                  (click)="pick(item)"
                >
                  <span class="ep-char">{{ item.char }}</span>
                  <small>{{ item.nameRo }}</small>
                </button>
              }
            </div>
          }
        } @else if (activeCategory === 'recent') {
          @if (recentEmojis.length) {
            <div class="ep-section-label">Folosite recent de tine</div>
            <div class="ep-grid ep-grid--compact">
              @for (char of recentEmojis; track char) {
                <button
                  type="button"
                  class="ep-tile"
                  [title]="'Inserează ' + char"
                  (click)="pickChar(char)"
                >
                  {{ char }}
                </button>
              }
            </div>
          }
          <div class="ep-section-label">Cele mai folosite în subiecte E-Commerce</div>
          <div class="ep-grid">
            @for (item of popularEmojis; track item.char) {
              <button
                type="button"
                class="ep-btn"
                [title]="item.nameRo"
                (click)="pick(item)"
              >
                <span class="ep-char">{{ item.char }}</span>
                <small>{{ item.nameRo }}</small>
              </button>
            }
          </div>
        } @else {
          @let cat = currentCategoryObj;
          @if (cat) {
            <div class="ep-section-label">{{ cat.icon }} {{ cat.label }} ({{ cat.items.length }})</div>
            <div class="ep-grid">
              @for (item of cat.items; track item.char) {
                <button
                  type="button"
                  class="ep-btn"
                  [title]="item.nameRo"
                  (click)="pick(item)"
                >
                  <span class="ep-char">{{ item.char }}</span>
                  <small>{{ item.nameRo }}</small>
                </button>
              }
            </div>
          }
        }
      </div>

      @if (lastInserted) {
        <footer class="ep-foot">
          Inserat: <strong>{{ lastInserted }}</strong> — alege încă unul sau apasă Închide.
        </footer>
      }
    </dialog>
  `,
  styles: [
    `
      .ep-dialog[open] {
        margin: auto;
        width: min(740px, calc(100vw - 24px));
        max-height: 84vh;
        padding: 0;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        background: var(--color-surface);
        color: var(--color-text);
        box-shadow: var(--shadow-lg);
        display: flex;
        flex-direction: column;
      }
      .ep-dialog:modal {
        overscroll-behavior: contain;
      }
      .ep-dialog::backdrop {
        overflow: hidden;
        overscroll-behavior: contain;
        background: rgb(15 28 43 / 52%);
        backdrop-filter: blur(2px);
      }
      .ep-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 18px;
        border-bottom: 1px solid var(--color-border);
      }
      .ep-head h2 {
        font-size: 16px;
        font-weight: 600;
      }
      .ep-head p {
        font-size: 12px;
        color: var(--color-muted);
        margin-top: 2px;
      }
      .ep-toolbar {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 18px;
        background: var(--color-surface-muted);
        border-bottom: 1px solid var(--color-border);
      }
      .ep-search {
        flex: 1;
      }
      .ep-keep {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        white-space: nowrap;
        cursor: pointer;
      }
      .ep-cats {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        padding: 10px 18px;
        border-bottom: 1px solid var(--color-border);
      }
      .ep-cats button {
        padding: 5px 10px;
        border: 1px solid var(--color-border);
        border-radius: 99px;
        background: var(--color-surface);
        font-size: 12px;
        cursor: pointer;
      }
      .ep-cats button.is-active {
        border-color: var(--color-primary);
        background: var(--color-primary);
        color: #fff;
      }
      .ep-body {
        overflow-y: auto;
        padding: 14px 18px 18px;
        flex: 1;
      }
      .ep-section-label {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--color-muted);
        margin: 4px 0 8px;
      }
      .ep-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: 6px;
        margin-bottom: 14px;
      }
      .ep-grid--compact {
        grid-template-columns: repeat(auto-fill, minmax(42px, 1fr));
      }
      .ep-btn {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 7px 9px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        background: var(--color-surface);
        text-align: left;
        cursor: pointer;
      }
      .ep-btn:hover,
      .ep-tile:hover {
        border-color: var(--color-primary);
        background: var(--color-primary-soft);
      }
      .ep-char {
        font-size: 20px;
        line-height: 1;
      }
      .ep-btn small {
        font-size: 11.5px;
        line-height: 1.25;
        color: var(--color-text);
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ep-tile {
        height: 40px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        background: var(--color-surface);
        font-size: 21px;
        cursor: pointer;
      }
      .ep-empty {
        padding: 32px 12px;
        text-align: center;
        color: var(--color-muted);
        font-size: 13px;
      }
      .ep-foot {
        padding: 8px 18px;
        border-top: 1px solid var(--color-border);
        background: var(--color-surface-muted);
        font-size: 12px;
      }
    `,
  ],
})
export class EmojiPickerDialogComponent {
  @ViewChild('dialogEl') dialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;

  @Input() targetLabel = 'Subiect email';
  @Output() emojiSelected = new EventEmitter<string>();

  readonly categories = EMOJI_CATEGORIES;
  readonly popularEmojis = POPULAR_ECOMMERCE_EMOJIS;

  activeCategory = 'recent';
  query = '';
  keepOpen = false;
  lastInserted = '';
  recentEmojis: string[] = this.loadRecent();

  get currentCategoryObj() {
    return this.categories.find((c) => c.id === this.activeCategory) || this.categories[0];
  }

  get filteredEmojis(): ReadonlyArray<EmojiEntry> {
    const q = this.normalize(this.query);
    if (!q) return [];
    const terms = q.split(/\s+/).filter(Boolean);
    return ALL_EMOJIS_DEDUPED.filter((item) => {
      const hay = this.normalize(`${item.nameRo} ${item.keywords} ${item.char}`);
      return terms.every((t) => hay.includes(t));
    });
  }

  open(): void {
    this.query = '';
    this.lastInserted = '';
    this.recentEmojis = this.loadRecent();
    const dialog = this.dialogRef?.nativeElement;
    if (!dialog) return;
    this.attachLightDismissFallback(dialog);
    if (!dialog.open) {
      dialog.showModal();
    }
    setTimeout(() => this.searchInputRef?.nativeElement?.focus(), 30);
  }

  close(): void {
    this.dialogRef?.nativeElement?.close();
  }

  pick(item: EmojiEntry): void {
    this.pickChar(item.char);
  }

  pickChar(char: string): void {
    this.saveRecent(char);
    this.lastInserted = char;
    this.emojiSelected.emit(char);
    if (!this.keepOpen) {
      this.close();
    }
  }

  private normalize(text: string): string {
    return (text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  private loadRecent(): string[] {
    try {
      const raw = localStorage.getItem(RECENT_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 16) : [];
    } catch {
      return [];
    }
  }

  private saveRecent(char: string): void {
    const next = [char, ...this.recentEmojis.filter((c) => c !== char)].slice(0, 16);
    this.recentEmojis = next;
    try {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }

  private attachLightDismissFallback(dialog: HTMLDialogElement): void {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    if ((dialog as any).__mwgFallbackAttached) return;
    (dialog as any).__mwgFallbackAttached = true;
    dialog.addEventListener('click', (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY
        && event.clientY <= rect.top + rect.height
        && rect.left <= event.clientX
        && event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }
}
