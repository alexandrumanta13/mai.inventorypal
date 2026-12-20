import { CommonModule } from '@angular/common';
import { Component, ElementRef, EventEmitter, Input, Output, QueryList, ViewChildren } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MergeTagDefinition,
  StoreBrandKit,
} from '../../../services/marketing-templates.service';
import { withSampleValues } from './studio-compiler.model';

type EnvelopeField = 'subject' | 'preheader';

@Component({
  selector: 'app-inbox-envelope',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="env">
      <div class="inbox" aria-label="Cum apare în inbox">
        <span class="inbox__avatar" [style.background]="brandKit.primaryColor" aria-hidden="true">{{ shopInitials }}</span>
        <div>
          <strong>{{ brandKit.shopName }}</strong>
          <span class="inbox__subject">{{ renderedSubject || 'Fără subiect' }}</span>
          <span class="inbox__pre">{{ renderedPreheader || 'Fără text de lângă subiect' }}</span>
        </div>
      </div>

      @for (f of fields; track f.key) {
        @let length = f.key === 'subject' ? renderedSubjectLength : renderedPreheaderLength;
        <div class="env__field">
          <label [for]="'env-' + f.key">{{ f.label }}</label>
          <textarea
            #input
            class="ui-input"
            rows="2"
            maxlength="255"
            [id]="'env-' + f.key"
            [attr.aria-describedby]="'env-help-' + f.key"
            [ngModel]="f.key === 'subject' ? subject : preheader"
            (ngModelChange)="onInput(f.key, $event)"
            (keydown.enter)="$event.preventDefault()"
            (blur)="rememberCursor(f.key)"
          ></textarea>
          <div class="env__row">
            <button type="button" class="ui-button ui-button--sm" (click)="requestEmoji(f.key)">Emoji</button>
            <select class="ui-select" [attr.aria-label]="'Adaugă un câmp personal în ' + f.label" #tag (change)="insertAtCursor(f.key, tag.value); tag.value = ''">
              <option value="">Câmp personal</option>
              @for (t of personalTags; track t.key) {
                <option [value]="t.token">{{ t.label }}</option>
              }
            </select>
            <span class="env__count" [class.is-warn]="length > f.max">{{ length }} din {{ f.max }}</span>
          </div>
          <p class="env__help" [id]="'env-help-' + f.key" [class.is-warn]="f.key === 'subject' && subjectHint">
            {{ f.key === 'subject' ? subjectHint || f.help : f.help }}
          </p>
        </div>
      }
      @if (usesName) {
        <p class="env__help is-warn">Dacă prenumele lipsește, clientul vede „Client” în locul lui.</p>
      }
    </div>
  `,
  styles: [
    `
      .env,
      .env__field {
        display: grid;
        gap: 8px;
      }
      .env {
        gap: 20px;
      }
      .env__field label {
        font-weight: 500;
      }
      .env__field .ui-input {
        width: 100%;
        min-width: 0;
        height: auto;
        padding: 8px 12px;
        resize: vertical;
      }
      .env__row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .env__row .ui-select {
        flex: 1;
        min-width: 0;
        height: 30px;
        font-size: 0.8125rem;
      }
      .env__count,
      .env__help {
        color: var(--color-muted);
        font-size: 0.8125rem;
      }
      .env__count {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .env__count.is-warn,
      .env__help.is-warn {
        color: var(--color-warning);
      }
      .inbox {
        display: grid;
        grid-template-columns: 36px minmax(0, 1fr);
        gap: 12px;
        padding: 12px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
      }
      .inbox__avatar {
        display: grid;
        place-items: center;
        width: 36px;
        height: 36px;
        color: #fff;
        border-radius: 99px;
        font-size: 0.8125rem;
        font-weight: 600;
      }
      .inbox strong,
      .inbox__subject,
      .inbox__pre {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .inbox__pre {
        color: var(--color-muted);
      }
    `,
  ],
})
export class InboxEnvelopeComponent {
  @ViewChildren('input') private inputs?: QueryList<ElementRef<HTMLTextAreaElement>>;

  @Input() subject = '';
  @Input() preheader = '';
  @Input() brandKit!: StoreBrandKit;
  @Input() mergeTags: MergeTagDefinition[] = [];

  @Output() subjectChange = new EventEmitter<string>();
  @Output() preheaderChange = new EventEmitter<string>();
  @Output() openEmojiFor = new EventEmitter<EnvelopeField>();

  readonly fields: ReadonlyArray<{ key: EnvelopeField; label: string; max: number; help: string }> = [
    { key: 'subject', label: 'Subiect', max: 70, help: 'Primul lucru pe care îl vede clientul în inbox.' },
    {
      key: 'preheader',
      label: 'Text de lângă subiect',
      max: 100,
      help: 'Continuă subiectul, nu îl repeta.',
    },
  ];

  private cursor: Record<EnvelopeField, number | null> = { subject: null, preheader: null };

  get shopInitials(): string {
    return this.brandKit.shopName
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase() || '')
      .join('');
  }

  get personalTags(): MergeTagDefinition[] {
    return this.mergeTags.filter((tag) => tag.key !== 'unsubscribe_url');
  }

  get usesName(): boolean {
    return /{{\s*(first_name|full_name)\s*}}/.test(this.subject + this.preheader);
  }

  get renderedSubject(): string {
    return withSampleValues(this.subject, this.brandKit);
  }

  get renderedPreheader(): string {
    return withSampleValues(this.preheader, this.brandKit);
  }

  get renderedSubjectLength(): number {
    return Array.from(this.renderedSubject).length;
  }

  get renderedPreheaderLength(): number {
    return Array.from(this.renderedPreheader).length;
  }

  get subjectHint(): string {
    if (/[!?]{3,}/.test(this.subject)) return 'Mai multe semne de exclamare la rând arată a spam.';
    const letters = this.renderedSubject.replace(/[^\p{L}]/gu, '');
    const capitals = letters.replace(/[^\p{Lu}]/gu, '').length;
    if (letters.length >= 10 && capitals / letters.length > 0.45) {
      return 'Prea multe majuscule: se citește greu și arată a spam.';
    }
    return '';
  }

  onInput(field: EnvelopeField, next: string): void {
    const value = next.replace(/\s*\n\s*/g, ' ');
    this[field] = value;
    (field === 'subject' ? this.subjectChange : this.preheaderChange).emit(value);
  }

  rememberCursor(field: EnvelopeField): void {
    this.cursor[field] = this.inputOf(field)?.selectionStart ?? null;
  }

  requestEmoji(field: EnvelopeField): void {
    this.openEmojiFor.emit(field);
  }

  insertAtCursor(field: EnvelopeField, snippet: string): void {
    if (!snippet) return;
    const current = this[field] || '';
    const at = Math.min(this.cursor[field] ?? current.length, current.length);
    this.onInput(field, current.slice(0, at) + snippet + current.slice(at));
    this.cursor[field] = at + snippet.length;
  }

  private inputOf(field: EnvelopeField): HTMLTextAreaElement | undefined {
    return this.inputs?.get(field === 'subject' ? 0 : 1)?.nativeElement;
  }
}
