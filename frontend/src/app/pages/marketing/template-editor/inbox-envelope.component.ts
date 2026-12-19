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
  MergeTagDefinition,
  StoreBrandKit,
} from '../../../services/marketing-templates.service';

export interface SpamHint {
  level: 'ok' | 'warn';
  text: string;
}

@Component({
  selector: 'app-inbox-envelope',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="env">
      <div class="env__fields">
        <!-- FIELD 1: SUBJECT -->
        <div class="env__group">
          <div class="env__label-row">
            <div>
              <label class="env__title" for="env-subject-input">
                1. Titlul emailului în Inbox (Subiect)
              </label>
              <span class="env__desc">
                Rândul îngroșat pe care îl vede clientul prima dată în Gmail sau pe telefon.
              </span>
            </div>
            <span
              class="env__counter"
              [class.is-warn]="renderedSubjectLength > 70"
              title="Lungime reală estimată după înlocuirea variabilelor (ex: Alex, Fabrica de Așternuturi)"
            >
              ~{{ renderedSubjectLength }} / 70 caractere vizibile
            </span>
          </div>

          <div class="env__input-row">
            <input
              #subjectInput
              id="env-subject-input"
              class="ui-input env__input"
              type="text"
              maxlength="255"
              [ngModel]="subject"
              (ngModelChange)="onSubjectInput($event)"
              (click)="rememberCursor('subject')"
              (keyup)="rememberCursor('subject')"
              (focus)="activeField = 'subject'; rememberCursor('subject')"
              placeholder="Ex: 🔥 Alex, 4 modele noi din bumbac finet în stoc"
            />
            <button
              class="ui-button env__emoji-btn"
              type="button"
              (click)="requestEmoji('subject')"
              title="Deschide librăria completă de emoji-uri pentru Subiect"
            >
              😊 Emoji
            </button>
          </div>

          <div class="env__chips">
            <span class="env__chips-label">Personalizare automată în titlu:</span>
            <button
              type="button"
              class="env__chip"
              (click)="insertAtCursor('subject', '{{first_name}}')"
              title="Înlocuiește automat cu prenumele clientului (ex: Alex)"
            >
              + Prenume client
            </button>
            <button
              type="button"
              class="env__chip"
              (click)="insertAtCursor('subject', '{{shop_name}}')"
              [title]="'Înlocuiește automat cu ' + brandKit.shopName"
            >
              + Nume magazin
            </button>
            <button
              type="button"
              class="env__chip"
              (click)="insertAtCursor('subject', '{{city}}')"
              title="Înlocuiește cu orașul clientului din comenzi (ex: București)"
            >
              + Oraș
            </button>

            @if (extraMergeTags.length) {
              <details #subjectMore class="env__more">
                <summary class="env__chip">Alte variabile ▾</summary>
                <div class="env__more-menu">
                  @for (tag of extraMergeTags; track tag.key) {
                    <button
                      type="button"
                      (click)="insertAtCursor('subject', tag.token); subjectMore.open = false"
                    >
                      <strong>{{ tag.label }}</strong>
                      <small>ex: {{ tagSample(tag) }}</small>
                    </button>
                  }
                </div>
              </details>
            }
          </div>
        </div>

        <!-- FIELD 2: PREHEADER -->
        <div class="env__group">
          <div class="env__label-row">
            <div>
              <label class="env__title" for="env-preheader-input">
                2. Textul gri de lângă titlu (Previzualizare Inbox)
              </label>
              <span class="env__desc">
                Fraza secundară afișată imediat după subiect, înainte ca emailul să fie deschis.
              </span>
            </div>
            <span
              class="env__counter"
              [class.is-warn]="renderedPreheaderLength > 100"
              title="Recomandat între 35 și 100 de caractere"
            >
              ~{{ renderedPreheaderLength }} / 100 caractere vizibile
            </span>
          </div>

          <div class="env__input-row">
            <input
              #preheaderInput
              id="env-preheader-input"
              class="ui-input env__input"
              type="text"
              maxlength="255"
              [ngModel]="preheader"
              (ngModelChange)="onPreheaderInput($event)"
              (click)="rememberCursor('preheader')"
              (keyup)="rememberCursor('preheader')"
              (focus)="activeField = 'preheader'; rememberCursor('preheader')"
              placeholder="Ex: Reduceri de până la -70% + cod extra PUCIOASA10 cu livrare rapidă din stoc"
            />
            <button
              class="ui-button env__emoji-btn"
              type="button"
              (click)="requestEmoji('preheader')"
              title="Deschide librăria completă de emoji-uri pentru textul de previzualizare"
            >
              😊 Emoji
            </button>
          </div>

          <div class="env__chips">
            <span class="env__chips-label">Personalizare în textul gri:</span>
            <button
              type="button"
              class="env__chip"
              (click)="insertAtCursor('preheader', '{{first_name}}')"
            >
              + Prenume client
            </button>
            <button
              type="button"
              class="env__chip"
              (click)="insertAtCursor('preheader', '{{shop_name}}')"
            >
              + Nume magazin
            </button>
            <button
              type="button"
              class="env__chip"
              (click)="insertAtCursor('preheader', '{{total_orders}}')"
              title="Numărul de comenzi ale clientului (ex: 4)"
            >
              + Nr. comenzi
            </button>
          </div>
        </div>
      </div>

      <!-- LIVE INBOX PREVIEW CARD -->
      <aside class="env__preview" aria-label="Simulare live în Inbox">
        <div class="env__preview-top">
          <span class="env__preview-kicker">Cum îl vede clientul în Gmail / Telefon</span>
          <span class="env__spam-badge" [class.is-warn]="spamHint.level === 'warn'">
            {{ spamHint.text }}
          </span>
        </div>

        <div class="env__gmail-card">
          <div
            class="env__avatar"
            [style.background]="brandKit.primaryColor || '#1e3a5f'"
          >
            {{ shopInitials }}
          </div>
          <div class="env__gmail-content">
            <div class="env__gmail-row1">
              <strong class="env__sender">{{ brandKit.shopName }}</strong>
              <span class="env__time">10:15</span>
            </div>
            <div class="env__gmail-subject">
              {{ renderedSubject || '(Scrie titlul emailului în câmpul 1)' }}
            </div>
            <div class="env__gmail-preheader">
              {{ renderedPreheader || '(Scrie textul secundar în câmpul 2 ca să nu apară gol în Inbox)' }}
            </div>
          </div>
        </div>

        <div class="env__preview-foot">
          Expeditor: <code>{{ brandKit.senderEmail }}</code> · Dacă prenumele lipsește la un client, spațiul în plus se curăță automat.
        </div>
      </aside>
    </div>
  `,
  styles: [
    `
      .env {
        display: grid;
        grid-template-columns: minmax(0, 1.35fr) minmax(320px, 0.95fr);
        gap: 16px;
        padding: 14px 20px;
        background: var(--color-surface);
        border-bottom: 1px solid var(--color-border);
        align-items: stretch;
      }
      .env__fields {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .env__group {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .env__label-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
      }
      .env__title {
        font-size: 13px;
        font-weight: 700;
        color: var(--color-text);
        margin-right: 8px;
      }
      .env__desc {
        font-size: 11.5px;
        color: var(--color-muted);
      }
      .env__counter {
        padding: 2px 8px;
        border-radius: 99px;
        background: var(--color-surface-muted);
        color: var(--color-muted);
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
      }
      .env__counter.is-warn {
        background: var(--color-warning-soft);
        color: var(--color-warning);
      }
      .env__input-row {
        display: flex;
        gap: 8px;
      }
      .env__input {
        flex: 1;
        font-size: 13.5px;
      }
      .env__emoji-btn {
        white-space: nowrap;
        padding-inline: 12px;
        font-weight: 600;
      }
      .env__chips {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px;
      }
      .env__chips-label {
        font-size: 11px;
        color: var(--color-muted);
        margin-right: 2px;
      }
      .env__chip {
        padding: 2px 9px;
        border: 1px solid var(--color-border);
        border-radius: 99px;
        background: var(--color-surface-muted);
        color: var(--color-text);
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
        list-style: none;
      }
      .env__chip::-webkit-details-marker {
        display: none;
      }
      .env__chip:hover {
        border-color: var(--color-primary);
        background: var(--color-primary-soft);
        color: var(--color-primary);
      }
      .env__more {
        position: relative;
      }
      .env__more-menu {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        z-index: 30;
        min-width: 230px;
        padding: 6px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        background: var(--color-surface);
        box-shadow: var(--shadow-md);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .env__more-menu button {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        padding: 6px 8px;
        border-radius: 4px;
        background: transparent;
        text-align: left;
        font-size: 12px;
        cursor: pointer;
      }
      .env__more-menu button:hover {
        background: var(--color-primary-soft);
      }
      .env__more-menu small {
        color: var(--color-muted);
        font-size: 11px;
      }
      .env__preview {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 8px;
        padding: 12px 14px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        background: var(--color-surface-muted);
      }
      .env__preview-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .env__preview-kicker {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--color-muted);
      }
      .env__spam-badge {
        padding: 2px 8px;
        border-radius: 99px;
        background: var(--color-success-soft);
        color: var(--color-success);
        font-size: 11px;
        font-weight: 600;
      }
      .env__spam-badge.is-warn {
        background: var(--color-warning-soft);
        color: var(--color-warning);
      }
      .env__gmail-card {
        display: flex;
        align-items: flex-start;
        gap: 11px;
        padding: 11px 12px;
        border: 1px solid var(--color-border);
        border-radius: 8px;
        background: #fff;
        color: #1f2937;
        box-shadow: 0 1px 2px rgb(15 23 42 / 5%);
      }
      .env__avatar {
        width: 34px;
        height: 34px;
        border-radius: 99px;
        color: #fff;
        font-size: 12px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .env__gmail-content {
        min-width: 0;
        flex: 1;
      }
      .env__gmail-row1 {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        margin-bottom: 1px;
      }
      .env__sender {
        font-size: 13px;
        font-weight: 700;
        color: #111827;
      }
      .env__time {
        font-size: 11px;
        color: #6b7280;
      }
      .env__gmail-subject {
        font-size: 13px;
        font-weight: 700;
        color: #111827;
        line-height: 1.35;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .env__gmail-preheader {
        font-size: 12.5px;
        color: #6b7280;
        line-height: 1.35;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .env__preview-foot {
        font-size: 11px;
        color: var(--color-muted);
      }
      @media (max-width: 1100px) {
        .env {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class InboxEnvelopeComponent {
  @ViewChild('subjectInput') subjectInputRef?: ElementRef<HTMLInputElement>;
  @ViewChild('preheaderInput') preheaderInputRef?: ElementRef<HTMLInputElement>;

  @Input() subject = '';
  @Input() preheader = '';
  @Input() brandKit!: StoreBrandKit;
  @Input() mergeTags: MergeTagDefinition[] = [];

  @Output() subjectChange = new EventEmitter<string>();
  @Output() preheaderChange = new EventEmitter<string>();
  @Output() openEmojiFor = new EventEmitter<'subject' | 'preheader'>();

  activeField: 'subject' | 'preheader' = 'subject';
  private cursorPos: { subject: number | null; preheader: number | null } = {
    subject: null,
    preheader: null,
  };

  get shopInitials(): string {
    const words = (this.brandKit?.shopName || 'MP').split(/\s+/).filter(Boolean);
    return words
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
  }

  get extraMergeTags(): MergeTagDefinition[] {
    const primary = new Set(['first_name', 'shop_name', 'city', 'unsubscribe_url']);
    return (this.mergeTags || []).filter((t) => !primary.has(t.key));
  }

  get renderedSubject(): string {
    return this.renderPreviewText(this.subject);
  }

  get renderedPreheader(): string {
    return this.renderPreviewText(this.preheader);
  }

  get renderedSubjectLength(): number {
    return Array.from(this.renderedSubject).length;
  }

  get renderedPreheaderLength(): number {
    return Array.from(this.renderedPreheader).length;
  }

  get spamHint(): SpamHint {
    const s = this.renderedSubject.trim();
    if (!s) {
      return { level: 'warn', text: 'Adaugă titlul emailului' };
    }
    if (/[!?]{3,}/.test(s)) {
      return { level: 'warn', text: 'Evită !!! sau ??? repetate (risc spam)' };
    }
    const letters = s.replace(/[^a-zA-ZăâîșțĂÂÎȘȚ]/g, '');
    if (letters.length >= 10) {
      const upper = letters.replace(/[^A-ZĂÂÎȘȚ]/g, '').length;
      if (upper / letters.length > 0.45) {
        return { level: 'warn', text: 'Prea multe MAJUSCULE în titlu (risc spam)' };
      }
    }
    if (/\b(100%\s*gratis|castiga acum|click aici|urgent!)\b/i.test(s)) {
      return { level: 'warn', text: 'Expresie promoțională agresivă (risc Promotions/Spam)' };
    }
    if (!this.renderedPreheader.trim()) {
      return { level: 'warn', text: 'Recomandat: completează și textul gri (câmpul 2)' };
    }
    if (this.renderedSubjectLength > 75) {
      return { level: 'warn', text: 'Titlul poate fi tăiat pe ecranele mici (>70 car.)' };
    }
    return { level: 'ok', text: '✓ Subiect curat pentru Inbox' };
  }

  tagSample(tag: MergeTagDefinition): string {
    if (tag.key === 'shop_name') return this.brandKit?.shopName || tag.sample;
    if (tag.key === 'shop_url') return this.brandKit?.shopUrl || tag.sample;
    if (tag.key === 'support_email') return this.brandKit?.replyToEmail || tag.sample;
    return tag.sample;
  }

  onSubjectInput(next: string): void {
    this.subject = next;
    this.subjectChange.emit(next);
    this.rememberCursor('subject');
  }

  onPreheaderInput(next: string): void {
    this.preheader = next;
    this.preheaderChange.emit(next);
    this.rememberCursor('preheader');
  }

  rememberCursor(field: 'subject' | 'preheader'): void {
    const el =
      field === 'subject'
        ? this.subjectInputRef?.nativeElement
        : this.preheaderInputRef?.nativeElement;
    if (el && typeof el.selectionStart === 'number') {
      this.cursorPos[field] = el.selectionStart;
    }
  }

  requestEmoji(field: 'subject' | 'preheader'): void {
    this.activeField = field;
    this.rememberCursor(field);
    this.openEmojiFor.emit(field);
  }

  insertAtCursor(field: 'subject' | 'preheader', snippet: string, padWithSpace = false): void {
    const current = field === 'subject' ? this.subject || '' : this.preheader || '';
    const el =
      field === 'subject'
        ? this.subjectInputRef?.nativeElement
        : this.preheaderInputRef?.nativeElement;
    const pos =
      el && typeof el.selectionStart === 'number' && document.activeElement === el
        ? el.selectionStart
        : (this.cursorPos[field] ?? current.length);

    const before = current.slice(0, pos);
    const after = current.slice(pos);
    const needLeadSpace = padWithSpace && before.length > 0 && !/\s$/.test(before);
    const inserted = `${needLeadSpace ? ' ' : ''}${snippet}`;
    const updated = `${before}${inserted}${after}`;
    const nextCursor = before.length + inserted.length;
    this.cursorPos[field] = nextCursor;

    if (field === 'subject') {
      this.subject = updated;
      this.subjectChange.emit(updated);
    } else {
      this.preheader = updated;
      this.preheaderChange.emit(updated);
    }

    setTimeout(() => {
      const inputEl =
        field === 'subject'
          ? this.subjectInputRef?.nativeElement
          : this.preheaderInputRef?.nativeElement;
      if (inputEl) {
        inputEl.focus();
        inputEl.setSelectionRange(nextCursor, nextCursor);
      }
    }, 10);
  }

  private renderPreviewText(raw: string): string {
    if (!raw) return '';
    const map: Record<string, string> = {
      first_name: 'Alex',
      last_name: 'Popescu',
      full_name: 'Alex Popescu',
      email: 'alex.popescu@gmail.com',
      company: 'Exemplu SRL',
      city: 'București',
      shop_name: this.brandKit?.shopName || 'Fabrica de Așternuturi',
      shop_url: this.brandKit?.shopUrl || 'https://fabricadeasternuturi.ro',
      support_email: this.brandKit?.replyToEmail || 'office@fabricadeasternuturi.ro',
      total_orders: '4',
      total_spent: '1.249 lei',
      last_order_date: '10 decembrie',
    };
    for (const tag of this.mergeTags || []) {
      if (!map[tag.key]) {
        map[tag.key] = tag.sample;
      }
    }
    return raw
      .replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_m, key: string) => map[key] ?? `{{${key}}}`)
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
}
