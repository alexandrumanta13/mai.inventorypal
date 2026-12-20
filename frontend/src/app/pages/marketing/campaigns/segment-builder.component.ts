import { DecimalPipe } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import {
  MarketingCampaignsService,
  MarketingSegment,
  MarketingSegmentCount,
  SegmentCondition,
} from '../../../services/marketing-campaigns.service';
import { StoreBrandKit } from '../../../services/marketing-templates.service';
import { CONDITION_FIELDS, OPERATORS, conditionField } from './segment-conditions';

const MAX_EMAILS = 50_000;
const MAX_CONDITIONS = 30;

/** Creates or edits a segment, with the number of matching contacts kept up to date. */
@Component({
  selector: 'app-segment-builder',
  standalone: true,
  imports: [DecimalPipe, FormsModule],
  templateUrl: './segment-builder.component.html',
  styleUrl: './segment-builder.component.scss',
})
export class SegmentBuilderComponent implements OnDestroy {
  @Input() stores: StoreBrandKit[] = [];
  @Output() saved = new EventEmitter<MarketingSegment>();
  @ViewChild('dialog', { static: true }) private dialog!: ElementRef<HTMLDialogElement>;

  readonly groups = (['Comenzi', 'Emailuri', 'Client'] as const).map((name) => ({
    name,
    fields: CONDITION_FIELDS.filter((field) => field.group === name),
  }));
  readonly operators = Object.entries(OPERATORS);
  readonly fieldOf = conditionField;
  readonly objectKeys = Object.keys;
  readonly maxConditions = MAX_CONDITIONS;

  editing: MarketingSegment | null = null;
  mode: 'rules' | 'manual_upload' = 'rules';
  name = '';
  domainId = 1;
  matchMode: 'all' | 'any' = 'all';
  conditions: SegmentCondition[] = [];
  emailsText = '';
  emails: string[] = [];
  fileName = '';

  count: MarketingSegmentCount | null = null;
  counting = false;
  countError = '';
  saving = false;
  error = '';

  private readonly api = inject(MarketingCampaignsService);
  private countTimer?: ReturnType<typeof setTimeout>;
  private countSub?: Subscription;

  ngOnDestroy(): void {
    this.stopCounting();
  }

  open(domainId: number, segment: MarketingSegment | null = null): void {
    this.editing = segment;
    this.mode = segment && segment.sourceType !== 'rules' ? 'manual_upload' : 'rules';
    this.name = segment?.name || '';
    this.domainId = Number(segment?.domainId || domainId);
    this.matchMode = segment?.matchMode || 'all';
    this.conditions = segment?.conditions?.length
      ? segment.conditions.map((item) => ({ ...item, value: [item.value].flat().join(', ') }))
      : [{ field: 'ordered_within_days', value: 60 }];
    this.emailsText = '';
    this.emails = [];
    this.fileName = '';
    this.error = '';
    this.saving = false;
    this.dialog.nativeElement.showModal();
    this.recount();
  }

  close(): void {
    this.dialog.nativeElement.close();
  }

  /** Fixed lists and frozen segments keep their members: only the name can change. */
  get nameOnly(): boolean {
    return Boolean(this.editing && (this.editing.isLocked || this.editing.sourceType !== 'rules'));
  }

  get tooManyEmails(): boolean {
    return this.emails.length > MAX_EMAILS;
  }

  get canSave(): boolean {
    if (this.saving || this.name.trim().length < 2) return false;
    if (this.nameOnly) return true;
    return this.mode === 'rules'
      ? this.conditions.length > 0 && this.conditions.every((item) => this.isFilled(item))
      : this.emails.length > 0 && !this.tooManyEmails;
  }

  setMode(mode: 'rules' | 'manual_upload'): void {
    this.mode = mode;
    this.recount();
  }

  addCondition(): void {
    const used = new Set(this.conditions.map((item) => item.field));
    const next = CONDITION_FIELDS.find((field) => !used.has(field.key)) || CONDITION_FIELDS[0];
    this.conditions = [...this.conditions, { field: next.key, value: next.start }];
    this.recount();
  }

  removeCondition(index: number): void {
    this.conditions = this.conditions.filter((_, position) => position !== index);
    this.recount();
  }

  changeField(condition: SegmentCondition, key: string): void {
    condition.field = key;
    condition.operator = undefined;
    condition.value = conditionField(key)?.start ?? '';
    this.recount();
  }

  readEmails(): void {
    const found = this.emailsText.match(/[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || [];
    this.emails = [...new Set(found.map((email) => email.toLowerCase()))];
    this.recount();
  }

  async pickFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.fileName = file.name;
    if (!this.name.trim()) this.name = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 180);
    this.emailsText = await file.text();
    input.value = '';
    this.readEmails();
  }

  recount(): void {
    this.stopCounting();
    this.count = null;
    this.countError = '';
    const ready = this.mode === 'rules'
      ? this.conditions.length > 0 && this.conditions.every((item) => this.isFilled(item))
      : this.emails.length > 0 && !this.tooManyEmails;
    this.counting = ready && !this.nameOnly;
    if (!this.counting) return;
    this.countTimer = setTimeout(() => {
      this.countSub = this.api.previewSegment(this.definition()).subscribe({
        next: (count) => {
          this.count = count;
          this.counting = false;
        },
        error: () => {
          this.countError = 'Numărul nu a putut fi calculat.';
          this.counting = false;
        },
      });
    }, 350);
  }

  save(): void {
    if (!this.canSave) return;
    this.saving = true;
    this.error = '';
    const request = this.editing
      ? this.api.updateSegment(
          this.editing.id,
          this.nameOnly ? { name: this.name.trim() } : this.definition(),
        )
      : this.api.createSegment({
          ...this.definition(),
          name: this.name.trim(),
          sourceType: this.mode,
          ...(this.mode === 'manual_upload'
            ? { isLocked: true, sourceLabel: this.fileName || 'listă lipită' }
            : {}),
        });
    request.subscribe({
      next: (segment) => {
        this.saving = false;
        this.close();
        this.saved.emit(segment);
      },
      error: (error) => {
        this.saving = false;
        const message = [error?.error?.message].flat().filter(Boolean).join(' ');
        this.error = message || 'Segmentul nu a putut fi salvat. Încearcă din nou.';
      },
    });
  }

  private isFilled({ field, value }: SegmentCondition): boolean {
    const text = String(value ?? '').trim();
    if (!text) return false;
    const kind = conditionField(field)?.kind;
    if (kind === 'days') return Number(text) >= 1 && Number(text) <= 3650;
    return kind !== 'number' || Number(text) >= 0;
  }

  private definition() {
    const name = this.name.trim();
    const base = { domainId: Number(this.domainId), ...(name ? { name } : {}) };
    if (this.mode === 'manual_upload') return { ...base, emails: this.emails };
    return {
      ...base,
      matchMode: this.matchMode,
      conditions: this.conditions.map((condition) => this.cleanCondition(condition)),
    };
  }

  private cleanCondition({ field, operator, value }: SegmentCondition): SegmentCondition {
    const kind = conditionField(field)?.kind;
    if (kind === 'days') return { field, value: Math.floor(Number(value)) };
    if (kind === 'number') return { field, operator: operator || 'gte', value: Number(value) };
    const text = String(value).trim();
    const list = text.split(',').map((item) => item.trim()).filter(Boolean);
    const takesList = field === 'email_domain' || field === 'acquisition_source';
    return takesList && list.length > 1
      ? { field, operator: 'in', value: list }
      : { field, value: text };
  }

  private stopCounting(): void {
    clearTimeout(this.countTimer);
    this.countSub?.unsubscribe();
    this.counting = false;
  }
}
