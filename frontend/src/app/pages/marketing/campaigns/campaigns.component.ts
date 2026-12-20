import { CommonModule, registerLocaleData } from '@angular/common';
import localeRo from '@angular/common/locales/ro';
import {
  Component,
  ElementRef,
  LOCALE_ID,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, catchError, forkJoin, of } from 'rxjs';
import {
  CampaignResultsReport,
  DomainWarmupState,
  MarketingAudienceFilter,
  MarketingAudiencePreview,
  MarketingCampaign,
  MarketingCampaignRecipient,
  MarketingCampaignsService,
  MarketingSegment,
  MarketingSegmentTraceability,
  OpensByHourResponse,
} from '../../../services/marketing-campaigns.service';
import {
  CompileResult,
  MarketingTemplate,
  MarketingTemplatesService,
  StoreBrandKit,
  TemplateStockCheckResult,
} from '../../../services/marketing-templates.service';
import { DEFAULT_BRAND_KITS } from '../template-editor/studio-compiler.model';
import { AudienceExit, AudienceFlowComponent } from './audience-flow.component';
import { SegmentBuilderComponent } from './segment-builder.component';
import { segmentSentence } from './segment-conditions';

registerLocaleData(localeRo);

const MAX_RECIPIENTS = 10000;

/** The API answers in English; these are the same findings in the language of the page. */
const ISSUE_TEXT: Record<string, string> = {
  subject_required: 'Emailul nu are subiect.',
  subject_long: 'Subiectul are peste 70 de caractere și poate fi tăiat pe telefon.',
  preheader_missing: 'Lipsește textul scurt care apare lângă subiect.',
  preheader_long: 'Textul de lângă subiect are peste 100 de caractere și poate fi tăiat.',
  content_required: 'Emailul nu are conținut.',
  unknown_merge_tag: 'Emailul folosește un câmp de personalizare necunoscut.',
  unsubscribe_link_required: 'Lipsește linkul de dezabonare.',
  gmail_html_clipped: 'Emailul trece de 102 KB, iar Gmail îi va tăia finalul.',
  gmail_html_near_clip: 'Emailul se apropie de 102 KB, limita de la care Gmail îi taie finalul.',
};

export type CampaignStep = 'audience' | 'content' | 'check' | 'launch';

export interface CampaignCheck {
  level: 'stop' | 'look' | 'passed';
  title: string;
  detail?: string;
  action?: {
    label: string;
    step?: CampaignStep;
    link?: string;
    limit?: number;
    confirmRisky?: boolean;
    retry?: boolean;
  };
}

/** A segment with the numbered batches that were cut from it. */
export interface SegmentGroup {
  segment: MarketingSegment;
  batches: MarketingSegment[];
  nextBatch?: MarketingSegment;
}

interface DraftPatch {
  audienceFilter: MarketingAudienceFilter;
  templateId?: number;
}

@Component({
  selector: 'app-campaigns',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, AudienceFlowComponent, SegmentBuilderComponent],
  providers: [{ provide: LOCALE_ID, useValue: 'ro' }],
  templateUrl: './campaigns.component.html',
  styleUrl: './campaigns.component.scss',
})
export class CampaignsComponent implements OnInit, OnDestroy {
  @ViewChild('createDialog') createDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('splitDialog') splitDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild(SegmentBuilderComponent) segmentBuilder?: SegmentBuilderComponent;

  readonly steps: CampaignStep[] = ['audience', 'content', 'check', 'launch'];
  readonly stepTitles: Record<CampaignStep, string> = {
    audience: 'Destinatari',
    content: 'Email',
    check: 'Verificare',
    launch: 'Probă și rezultate',
  };
  readonly segmentSentence = segmentSentence;

  brandKits: StoreBrandKit[] = [...DEFAULT_BRAND_KITS];
  warmupStates: DomainWarmupState[] = [];
  campaigns: MarketingCampaign[] = [];
  templates: MarketingTemplate[] = [];
  segments: MarketingSegment[] = [];
  traceabilityBySegment = new Map<number, MarketingSegmentTraceability>();

  homeTab: 'campaigns' | 'segments' = 'campaigns';
  storeFilter = 0; // 0 = all stores
  segmentGroups: SegmentGroup[] = [];
  openGroups = new Set<number>();

  selected: MarketingCampaign | null = null;
  step: CampaignStep = 'audience';

  filter: MarketingAudienceFilter = this.defaultFilter();
  audienceMode: 'all' | 'segments' = 'all';
  excludeOn = false;
  segmentSearch = '';
  preview: MarketingAudiencePreview | null = null;
  previewLoading = false;
  previewError = '';

  content: CompileResult | null = null;
  contentHtml: SafeHtml | null = null;
  contentError = '';
  previewSize: 'desktop' | 'phone' = 'desktop';
  stockCheck: TemplateStockCheckResult | null = null;

  recipients: MarketingCampaignRecipient[] = [];
  resultsReport: CampaignResultsReport | null = null;
  opensByHour: OpensByHourResponse | null = null;

  newCampaignDomainId = 1;
  newCampaignName = '';
  newCampaignTemplateId: number | null = null;
  preselectedSegment: MarketingSegment | null = null;

  splitTargetSegment: MarketingSegment | null = null;
  splitBatchSize = 500;
  splitMaxBatches = 20;
  splitting = false;

  loading = true;
  loaded = false;
  actionLoading = false;
  draftError = '';
  errorMessage = '';
  dialogError = '';
  successMessage = '';

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly campaignsService = inject(MarketingCampaignsService);
  private readonly templatesService = inject(MarketingTemplatesService);

  private routeSub?: Subscription;
  private audienceSub?: Subscription;
  private contentSub?: Subscription;
  private recipientsSub?: Subscription;
  private resultsSub?: Subscription;
  private draftTimer?: ReturnType<typeof setTimeout>;
  private readonly savingDrafts = new Set<number>();
  private readonly queuedPatches = new Map<number, DraftPatch>();

  ngOnInit(): void {
    this.routeSub = this.route.queryParamMap.subscribe(() => this.openFromUrl());
    this.loadWorkspace();
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.flushDraft();
    this.stopRequests();
  }

  loadWorkspace(): void {
    this.loading = true;
    this.errorMessage = '';
    forkJoin({
      campaigns: this.campaignsService.list(),
      templates: this.templatesService.list(),
      segments: this.campaignsService.listSegments().pipe(catchError(() => of([]))),
      traceability: this.campaignsService
        .segmentTraceability()
        .pipe(catchError(() => of([]))),
      warmup: this.campaignsService.listWarmup().pipe(catchError(() => of([]))),
      brandKits: this.templatesService
        .listBrandKits()
        .pipe(catchError(() => of(DEFAULT_BRAND_KITS))),
    }).subscribe({
      next: ({ campaigns, templates, segments, traceability, warmup, brandKits }) => {
        if (brandKits?.length) this.brandKits = [...brandKits];
        this.campaigns = campaigns || [];
        this.templates = (templates || []).filter(
          (t) => t.status === 'active' && Number(t.currentVersion) > 0,
        );
        this.setSegments(segments, traceability);
        this.warmupStates = warmup || [];

        if (!this.newCampaignTemplateId && this.templates.length) {
          this.newCampaignTemplateId = Number(this.templates[0].id);
          this.newCampaignDomainId = Number(this.templates[0].domainId || 1);
        }
        this.loading = false;
        this.loaded = true;
        this.openFromUrl();
      },
      error: () => {
        this.errorMessage =
          'Campaniile nu au putut fi încărcate. Verifică conexiunea și încearcă din nou.';
        this.loading = false;
      },
    });
  }

  storeName(domainId?: number | null, shopDomain?: string | null): string {
    if (domainId) {
      const kit = this.brandKits.find((k) => Number(k.domainId) === Number(domainId));
      if (kit) return kit.shopName;
    }
    if (shopDomain) {
      const kit = this.brandKits.find(
        (k) => k.shopDomain.toLowerCase() === shopDomain.toLowerCase(),
      );
      if (kit) return kit.shopName;
    }
    return 'Toate magazinele';
  }

  storeKit(domainId?: number | null): StoreBrandKit {
    return (
      this.brandKits.find((k) => Number(k.domainId) === Number(domainId || 1))
      || this.brandKits[0]
    );
  }

  get homeCampaigns(): MarketingCampaign[] {
    if (!this.storeFilter) return this.campaigns;
    return this.campaigns.filter(
      (c) => Number(c.domainId || c.template?.domainId) === this.storeFilter,
    );
  }

  get homeSegments(): SegmentGroup[] {
    return this.groupsOfStore(this.storeFilter);
  }

  /** What the picker lists: this store's segments, narrowed by the search box. */
  get pickerGroups(): SegmentGroup[] {
    const term = this.segmentSearch.trim().toLowerCase();
    return this.groupsOfStore(Number(this.filter.domainId || 0)).filter(
      ({ segment }) => !term || segment.name.toLowerCase().includes(term),
    );
  }

  private groupsOfStore(domainId: number): SegmentGroup[] {
    return this.segmentGroups.filter(
      ({ segment }) => !domainId || !segment.domainId || Number(segment.domainId) === domainId,
    );
  }

  private setSegments(
    segments: MarketingSegment[] | null,
    traceability: MarketingSegmentTraceability[] | null,
  ): void {
    this.segments = segments || [];
    this.traceabilityBySegment = new Map(
      (traceability || []).map((t) => [Number(t.segmentId), t]),
    );
    const groups = new Map<number, SegmentGroup>(
      this.segments.map((segment) => [Number(segment.id), { segment, batches: [] }]),
    );
    for (const segment of this.segments) {
      const parent = groups.get(this.batchOf(segment)?.parentId ?? 0);
      if (!parent) continue;
      parent.batches.push(segment);
      groups.delete(Number(segment.id));
    }
    this.segmentGroups = [...groups.values()];
    for (const group of this.segmentGroups) {
      group.batches.sort((a, b) => this.batchOf(a)!.number - this.batchOf(b)!.number);
      group.nextBatch = group.batches.find((batch) => !this.segmentTrace(batch.id)?.campaignsCount);
    }
  }

  /** A chosen batch must not stay hidden inside its closed segment. */
  private revealChosenBatches(): void {
    const chosen = new Set([
      ...(this.filter.includeSegmentIds || []),
      ...(this.filter.excludeSegmentIds || []),
    ]);
    for (const { segment, batches } of this.segmentGroups) {
      if (batches.some((batch) => chosen.has(Number(batch.id)))) this.openGroups.add(Number(segment.id));
    }
  }

  private batchOf(segment: MarketingSegment): { parentId: number; number: number } | null {
    const match = segment.sourceType === 'split' && /^batch:(\d+):(\d+)$/.exec(segment.sourceLabel || '');
    return match ? { parentId: Number(match[1]), number: Number(match[2]) } : null;
  }

  /** "Lotul 3" instead of "Clienți fideli — Batch #03 (500)". */
  batchName(segment: MarketingSegment): string {
    const batch = this.batchOf(segment);
    return batch ? `Lotul ${batch.number}` : segment.name;
  }

  segmentFullName(segment: MarketingSegment): string {
    const batch = this.batchOf(segment);
    if (!batch) return segment.name;
    const parent = this.segments.find((item) => Number(item.id) === batch.parentId);
    return `${parent?.name || segment.name.split(' — ')[0]}, lotul ${batch.number}`;
  }

  segmentNames(ids: number[] | undefined): string {
    return (ids || [])
      .map((id) => this.segments.find((item) => Number(item.id) === Number(id)))
      .map((segment) => (segment ? this.segmentFullName(segment) : 'segment șters'))
      .join(', ');
  }

  toggleGroup(group: SegmentGroup): void {
    const id = Number(group.segment.id);
    if (!this.openGroups.delete(id)) this.openGroups.add(id);
  }

  templatesOfStore(domainId?: number | null): MarketingTemplate[] {
    return this.templates.filter((t) => !t.domainId || Number(t.domainId) === Number(domainId));
  }

  segmentTrace(segmentId: number): MarketingSegmentTraceability | undefined {
    return this.traceabilityBySegment.get(Number(segmentId));
  }

  warmupForDomain(domainId?: number | null): DomainWarmupState | undefined {
    const target = Number(domainId || this.filter.domainId || this.selected?.domainId || 1);
    return this.warmupStates.find((w) => Number(w.domainId) === target);
  }

  /** A campaign can still carry the template of another store, or one no longer published. */
  hasForeignTemplate(): boolean {
    const id = Number(this.selected?.template.id);
    return !this.templatesOfStore(this.filter.domainId).some((t) => Number(t.id) === id);
  }

  remainingToday(state: DomainWarmupState): number {
    return Math.max(0, state.dailyCap - state.sentTodayCount);
  }

  openRate(campaign: MarketingCampaign): number {
    return (campaign.uniqueOpenCount || 0) / (campaign.deliveredCount || 1);
  }

  clickRate(campaign: MarketingCampaign): number {
    return (campaign.uniqueClickCount || 0) / (campaign.deliveredCount || 1);
  }

  goTo(step: CampaignStep): void {
    this.router.navigate([], {
      queryParams: { step },
      queryParamsHandling: 'merge',
    });
    setTimeout(() => {
      const heading = this.host.querySelector<HTMLElement>('.step-focus-heading');
      heading?.focus();
    }, 30);
  }

  openCreate(segment: MarketingSegment | null = null): void {
    this.clearMessages();
    this.preselectedSegment = segment;
    if (segment?.domainId || this.storeFilter) {
      this.newCampaignDomainId = Number(segment?.domainId || this.storeFilter);
    }
    this.newCampaignName = segment ? this.segmentFullName(segment).slice(0, 180) : '';
    this.onNewCampaignStoreChange(this.newCampaignDomainId);
    this.showDialog(this.createDialogRef);
  }

  closeCreate(): void {
    this.createDialogRef?.nativeElement?.close();
  }

  onNewCampaignStoreChange(domainId: number): void {
    this.newCampaignDomainId = Number(domainId);
    const first = this.templatesOfStore(this.newCampaignDomainId)[0];
    this.newCampaignTemplateId = first ? Number(first.id) : null;
  }

  createCampaign(): void {
    const name = this.newCampaignName.trim();
    if (!name || !this.newCampaignTemplateId || this.actionLoading) return;
    this.actionLoading = true;
    this.dialogError = '';

    const segment = this.preselectedSegment;
    const audienceFilter: MarketingAudienceFilter = {
      ...this.defaultFilter(),
      domainId: this.newCampaignDomainId,
      includeSegmentIds: segment ? [Number(segment.id)] : [],
    };
    if (segment?.isLocked && segment.cachedCount) {
      audienceFilter.limit = Math.min(MAX_RECIPIENTS, segment.cachedCount);
    }

    this.campaignsService
      .create(name, Number(this.newCampaignTemplateId), this.newCampaignDomainId)
      .subscribe({
        next: (created) => {
          this.campaigns = [{ ...created, audienceFilter }, ...this.campaigns];
          this.actionLoading = false;
          this.closeCreate();
          // The API takes the audience only on an existing draft, so it is saved right after opening.
          this.router
            .navigate(['/marketing/campaigns'], {
              queryParams: { campaign: created.id, step: 'audience' },
            })
            .then(() => this.saveDraft());
        },
        error: (error) => {
          this.actionLoading = false;
          this.dialogError = this.apiMessage(error, 'Campania nu a putut fi creată.');
        },
      });
  }

  openSplitModal(segment: MarketingSegment): void {
    this.clearMessages();
    this.splitTargetSegment = segment;
    this.splitBatchSize = 500;
    this.splitMaxBatches = 20;
    this.showDialog(this.splitDialogRef);
  }

  closeSplitModal(): void {
    this.splitDialogRef?.nativeElement?.close();
  }

  confirmSplitBatches(): void {
    const segment = this.splitTargetSegment;
    if (!segment || this.splitting) return;
    this.splitting = true;
    this.dialogError = '';
    this.campaignsService
      .splitSegment(segment.id, {
        batchSize: Number(this.splitBatchSize),
        maxBatches: Number(this.splitMaxBatches),
        onlySafeToSend: true,
      })
      .subscribe({
        next: (batches) => {
          this.splitting = false;
          this.closeSplitModal();
          this.openGroups.add(Number(segment.id));
          this.successMessage = `„${segment.name}” a fost împărțit în ${batches.length} ${batches.length === 1 ? 'lot' : 'loturi'}.`;
          this.refreshSegments();
        },
        error: (err) => {
          this.splitting = false;
          this.dialogError = this.apiMessage(err, 'Segmentul nu a putut fi împărțit.');
        },
      });
  }

  openSegment(segment: MarketingSegment | null = null): void {
    this.clearMessages();
    this.segmentBuilder?.open(
      Number(this.selected ? this.filter.domainId : this.storeFilter) || 1,
      segment,
    );
  }

  onSegmentSaved(segment: MarketingSegment): void {
    this.successMessage = `Segmentul „${segment.name}” a fost salvat.`;
    const known = this.segments.some((item) => Number(item.id) === Number(segment.id));
    if (!known && this.selected && !this.locked && this.audienceMode === 'segments') {
      this.toggleIncludeSegment(segment);
    }
    this.refreshSegments();
  }

  deleteSegment(segment: MarketingSegment): void {
    const used = this.segmentTrace(segment.id)?.campaignsCount;
    const warning = used
      ? ' Este folosit în campanii: ciornele care îl folosesc nu vor mai putea număra destinatarii.'
      : '';
    if (!confirm(`Ștergi segmentul „${this.segmentFullName(segment)}”? Contactele rămân în MailPal.${warning}`)) {
      return;
    }
    this.clearMessages();
    this.campaignsService.deleteSegment(segment.id).subscribe({
      next: () => {
        this.successMessage = `Segmentul „${this.segmentFullName(segment)}” a fost șters.`;
        this.refreshSegments();
      },
      error: (err) =>
        (this.errorMessage = this.apiMessage(err, 'Segmentul nu a putut fi șters.')),
    });
  }

  private refreshSegments(): void {
    forkJoin({
      segments: this.campaignsService.listSegments(),
      traceability: this.campaignsService.segmentTraceability().pipe(catchError(() => of([]))),
    }).subscribe({
      next: ({ segments, traceability }) => this.setSegments(segments, traceability),
      error: () =>
        (this.errorMessage = 'Lista de segmente nu a putut fi reîncărcată. Reîncarcă pagina.'),
    });
  }

  private showDialog(ref?: ElementRef<HTMLDialogElement>): void {
    this.dialogError = '';
    ref?.nativeElement.showModal();
  }

  setAudienceMode(mode: 'all' | 'segments'): void {
    if (this.audienceMode === mode) return;
    this.audienceMode = mode;
    if (mode === 'all') this.filter.includeSegmentIds = [];
    this.segmentsChanged();
  }

  setExcludeOn(on: boolean): void {
    this.excludeOn = on;
    if (on || !this.filter.excludeSegmentIds?.length) return;
    this.filter.excludeSegmentIds = [];
    this.segmentsChanged();
  }

  onCampaignStoreChange(domainId: number): void {
    this.filter.domainId = Number(domainId);
    const allowed = (id: number) => {
      const segment = this.segments.find((item) => Number(item.id) === Number(id));
      return Boolean(segment && (!segment.domainId || Number(segment.domainId) === Number(domainId)));
    };
    this.filter.includeSegmentIds = (this.filter.includeSegmentIds || []).filter(allowed);
    this.filter.excludeSegmentIds = (this.filter.excludeSegmentIds || []).filter(allowed);
    this.segmentsChanged();
    this.loadOpensByHour(Number(domainId));
  }

  isSegmentIncluded(segmentId: number): boolean {
    return Boolean(this.filter.includeSegmentIds?.includes(Number(segmentId)));
  }

  isSegmentExcluded(segmentId: number): boolean {
    return Boolean(this.filter.excludeSegmentIds?.includes(Number(segmentId)));
  }

  toggleIncludeSegment(segment: MarketingSegment): void {
    const id = Number(segment.id);
    const ids = new Set(this.filter.includeSegmentIds || []);
    if (!ids.delete(id)) {
      ids.add(id);
      this.filter.excludeSegmentIds = this.filter.excludeSegmentIds?.filter((x) => x !== id);
    }
    this.filter.includeSegmentIds = [...ids];
    this.segmentsChanged();
  }

  toggleExcludeSegment(segment: MarketingSegment): void {
    const id = Number(segment.id);
    const ids = new Set(this.filter.excludeSegmentIds || []);
    if (!ids.delete(id)) {
      ids.add(id);
      this.filter.includeSegmentIds = this.filter.includeSegmentIds?.filter((x) => x !== id);
    }
    this.filter.excludeSegmentIds = [...ids];
    this.segmentsChanged();
  }

  private segmentsChanged(): void {
    // A confirmation given for one risky segment must not cover the next one.
    this.filter.confirmRiskySegments = undefined;
    this.filterChanged();
  }

  /** Recounts and saves together, shortly after the last change. */
  filterChanged(): void {
    if (!this.selected || this.locked) return;
    clearTimeout(this.draftTimer);
    this.draftTimer = undefined;
    this.audienceSub?.unsubscribe();
    this.previewError = '';
    if (this.needsSegment) {
      this.preview = null;
      this.previewLoading = false;
      return;
    }
    this.previewLoading = true;
    this.draftTimer = setTimeout(() => {
      this.countAudience();
      this.flushDraft();
    }, 350);
  }

  setLimit(limit: number): void {
    this.filter.limit = limit;
    this.filterChanged();
  }

  /** "Only some segments" with none picked yet would otherwise mean everybody. */
  get needsSegment(): boolean {
    return this.audienceMode === 'segments' && !this.filter.includeSegmentIds?.length;
  }

  get extraFilterCount(): number {
    const { orderedWithinDays, notOrderedWithinDays, minOrders, minTotalSpent, city } = this.filter;
    return [orderedWithinDays, notOrderedWithinDays, minOrders, minTotalSpent, city?.trim()].filter(Boolean).length;
  }

  get draftPending(): boolean {
    return this.draftTimer !== undefined || this.savingDrafts.has(Number(this.selected?.id));
  }

  private flushDraft(): void {
    if (this.draftTimer === undefined) return;
    clearTimeout(this.draftTimer);
    this.draftTimer = undefined;
    this.saveDraft();
  }

  saveDraft(templateId?: number): void {
    if (!this.selected || this.locked || this.needsSegment) return;
    this.sendDraft(this.selected, {
      audienceFilter: this.cleanFilter(),
      ...(templateId ? { templateId } : {}),
    });
  }

  private sendDraft(campaign: MarketingCampaign, patch: DraftPatch): void {
    const id = Number(campaign.id);
    if (this.savingDrafts.has(id)) {
      this.queuedPatches.set(id, { ...this.queuedPatches.get(id), ...patch });
      return;
    }
    this.savingDrafts.add(id);
    this.draftError = '';
    this.campaignsService
      .updateDraft(id, {
        revision: campaign.revision,
        domainId: patch.audienceFilter.domainId,
        confirmRiskySegments: Boolean(patch.audienceFilter.confirmRiskySegments),
        ...patch,
      })
      .subscribe({
        next: (updated) => {
          this.savingDrafts.delete(id);
          this.replaceCampaign(updated);
          if (patch.templateId && Number(this.selected?.id) === id) this.loadContent(updated);
          const queued = this.queuedPatches.get(id);
          this.queuedPatches.delete(id);
          if (queued) this.sendDraft(updated, queued);
        },
        error: (err) => {
          this.savingDrafts.delete(id);
          this.queuedPatches.delete(id);
          this.draftError = err?.status === 409
            ? 'Campania a fost schimbată în altă fereastră. Reîncarcă pagina ca să vezi ultima variantă.'
            : this.apiMessage(err, 'Ultimele modificări nu s-au salvat.');
        },
      });
  }

  onChangeCampaignTemplate(templateId: number): void {
    if (!this.selected || Number(templateId) === Number(this.selected.templateId)) return;
    this.saveDraft(Number(templateId));
  }

  confirmRiskySegments(): void {
    this.filter.confirmRiskySegments = true;
    this.saveDraft();
  }

  countAudience(): void {
    if (!this.selected || this.locked || this.needsSegment) return;
    this.audienceSub?.unsubscribe();
    this.previewLoading = true;
    this.previewError = '';
    this.audienceSub = this.campaignsService
      .preview(this.selected.id, this.cleanFilter())
      .subscribe({
        next: (preview) => {
          this.preview = preview;
          this.previewLoading = false;
        },
        error: (error) => {
          this.preview = null;
          this.previewLoading = false;
          this.previewError = this.apiMessage(
            error,
            'Destinatarii nu au putut fi numărați. Încearcă din nou.',
          );
        },
      });
  }

  retryChecks(): void {
    if (!this.selected) return;
    if (!this.locked && this.previewError) this.countAudience();
    this.loadContent(this.selected);
  }

  freezeAudience(): void {
    if (!this.selected || !this.canFreeze) return;
    this.actionLoading = true;
    this.clearMessages();
    this.campaignsService.snapshot(this.selected.id, this.cleanFilter()).subscribe({
      next: (result) => {
        this.preview = result.preview;
        this.replaceCampaign(result.campaign);
        this.actionLoading = false;
        this.loadRecipients(result.campaign.id);
        this.loadResults(result.campaign.id);
        this.goTo('launch');
      },
      error: (error) => {
        this.actionLoading = false;
        this.errorMessage = this.apiMessage(
          error,
          'Lista nu a putut fi confirmată.',
        );
      },
    });
  }

  runDryRun(): void {
    if (!this.selected || !this.locked || this.actionLoading || this.checking || this.problemCount) {
      return;
    }
    this.actionLoading = true;
    this.clearMessages();
    const id = this.selected.id;
    this.campaignsService.dryRun(id).subscribe({
      next: () => {
        this.reloadSelected(id);
      },
      error: (error) => {
        this.actionLoading = false;
        this.errorMessage = this.apiMessage(error, 'Proba nu a putut fi rulată.');
      },
    });
  }

  /** A saved schedule would go out for real as soon as sending is switched on. */
  stopSchedule(): void {
    if (!this.selected || this.actionLoading) return;
    this.actionLoading = true;
    this.clearMessages();
    const id = this.selected.id;
    this.campaignsService.pause(id).subscribe({
      next: () => this.reloadSelected(id),
      error: (err) => {
        this.actionLoading = false;
        this.errorMessage = this.apiMessage(err, 'Programarea nu a putut fi oprită.');
      },
    });
  }

  get locked(): boolean {
    return Boolean(this.selected?.snapshotAt);
  }

  get checking(): boolean {
    return (!this.locked && this.previewLoading) || (!this.content && !this.contentError);
  }

  get canFreeze(): boolean {
    return Boolean(
      this.selected
      && !this.locked
      && !this.actionLoading
      && !this.checking
      && !this.draftPending
      && !this.draftError
      && !this.problemCount
      && this.recipientCount,
    );
  }

  get recipientCount(): number | null {
    if (this.locked && this.selected) return this.selected.snapshotCount;
    return this.preview ? this.preview.snapshotSize : null;
  }

  /** Live count for a draft, the saved one for a confirmed list. */
  private get counts(): Partial<MarketingAudiencePreview> | null {
    return (this.locked ? this.selected?.snapshotSummary : this.preview) || null;
  }

  get matchedCount(): number | null {
    if (this.recipientCount === null) return null;
    return this.recipientCount + this.exits.reduce((sum, exit) => sum + exit.count, 0);
  }

  get overlapping(): boolean {
    return Boolean(this.preview?.segmentBreakdown?.some((item) => item.unique < item.total));
  }

  get exits(): AudienceExit[] {
    const counts = this.counts;
    if (!counts?.byEligibility || counts.eligible === undefined || this.recipientCount === null) {
      const held = this.locked ? this.selected?.snapshotExcludedCount || 0 : 0;
      return held ? [{ label: 'Lăsați pe dinafară', count: held, fill: 'var(--fill-other)' }] : [];
    }
    const byState = counts.byEligibility;
    const recent = counts.skippedRecentEmailCount || 0;
    const safe = counts.technicallySafe ?? byState.safe_to_send;
    return [
      { label: 'Peste limita campaniei', count: counts.eligible - this.recipientCount, fill: 'var(--fill-limit)' },
      { label: 'Din segmentele excluse', count: counts.excludedBySegmentsCount || 0, fill: 'var(--fill-other)' },
      { label: 'Au primit email recent', count: recent, fill: 'var(--fill-other)' },
      { label: 'Dezabonați', count: safe - counts.eligible - recent, fill: 'var(--fill-other)' },
      { label: 'Adrese de verificat', count: byState.review, fill: 'var(--fill-review)' },
      { label: 'Adrese neverificate', count: byState.pending, fill: 'var(--fill-pending)' },
      { label: 'Adrese blocate', count: byState.do_not_send, fill: 'var(--fill-blocked)' },
    ].filter((item) => item.count > 0);
  }

  /** The chosen audience in words, for a list that can no longer be edited. */
  get audienceFacts(): string[] {
    const f = this.filter;
    return [
      f.includeSegmentIds?.length
        ? `Segmente: ${this.segmentNames(f.includeSegmentIds)}`
        : `Toți clienții ${this.storeName(f.domainId)}`,
      f.excludeSegmentIds?.length ? `Fără: ${this.segmentNames(f.excludeSegmentIds)}` : '',
      f.skipEmailedWithinDays
        ? `Fără cei care au primit email în ultimele ${f.skipEmailedWithinDays === 1 ? '24 de ore' : f.skipEmailedWithinDays + ' zile'}`
        : '',
      f.orderedWithinDays ? `Au comandat în ultimele ${f.orderedWithinDays} zile` : '',
      f.notOrderedWithinDays ? `Nu au comandat în ultimele ${f.notOrderedWithinDays} zile` : '',
      f.minOrders ? `Cel puțin ${f.minOrders} comenzi` : '',
      f.minTotalSpent ? `Au cheltuit cel puțin ${this.num(f.minTotalSpent)} lei` : '',
      f.city ? `Orașul ${f.city}` : '',
      `Cel mult ${this.num(this.filterLimit)} destinatari`,
    ].filter(Boolean);
  }

  private num(value: number): string {
    return value.toLocaleString('ro-RO');
  }

  get checks(): CampaignCheck[] {
    if (!this.selected) return [];
    const list: CampaignCheck[] = [];
    const stop = (title: string, action?: CampaignCheck['action'], detail?: string) =>
      list.push({ level: 'stop', title, action, detail });
    const look = (title: string, action?: CampaignCheck['action'], detail?: string) =>
      list.push({ level: 'look', title, action, detail });
    const pass = (title: string) => list.push({ level: 'passed', title });

    const { template, templateVersion: version } = this.selected;
    const studio = { label: 'Deschide în Studio', link: `/marketing/templates/${template.id}/edit` };
    const toAudience: CampaignCheck['action'] = { label: 'Vezi destinatarii', step: 'audience' };
    const count = this.recipientCount;

    if (this.needsSegment) {
      stop('Niciun segment ales.', { label: 'Alege segmente', step: 'audience' });
    } else if (!this.locked && this.previewError) {
      stop('Destinatarii nu au putut fi numărați.', { label: 'Numără din nou', retry: true }, this.previewError);
    } else if (count === 0) {
      stop('Nimeni nu se potrivește cu alegerile făcute.', toAudience, 'Alege alt segment sau renunță la un filtru.');
    } else if (count !== null) {
      pass(`${this.num(count)} destinatari, toți cu adrese verificate și fără dezabonați.`);
    }

    if (!this.locked && this.preview?.hasRiskySegments && !this.filter.confirmRiskySegments) {
      const names = (this.preview.riskySegments || []).map((item) => item.name).join(', ');
      stop(
        `Numele „${names}” sugerează dezabonați sau adrese respinse.`,
        { label: 'Am verificat, e în regulă', confirmRisky: true },
        'Scoate segmentul sau confirmă că oamenii din el pot primi emailuri.',
      );
    }

    const quota = this.warmupForDomain();
    if (quota && count !== null) {
      const left = this.remainingToday(quota);
      const store = this.storeName(quota.domainId, quota.shopDomain);
      if (quota.circuitTrippedAt) {
        stop(
          `Trimiterile ${store} sunt oprite de protecție.`,
          undefined,
          'Prea multe adrese respinse sau reclamații. Verifică lista înainte de reluare.',
        );
      } else if (count > left) {
        look(
          `Lista depășește ce mai poți trimite azi: ${this.num(left)} din ${this.num(quota.dailyCap)}.`,
          !this.locked && left ? { label: `Limitează la ${this.num(left)}`, limit: left } : undefined,
          'Restul ar pleca în zilele următoare.',
        );
      } else {
        pass(`Lista încape în ce mai poți trimite azi: ${this.num(left)}.`);
      }
    }

    if (template.domainId && Number(template.domainId) !== Number(this.filter.domainId)) {
      stop(
        `Șablonul este făcut pentru ${this.storeName(template.domainId)}, iar campania pleacă de la ${this.storeName(this.filter.domainId)}.`,
        { label: 'Alege alt șablon', step: 'content' },
      );
    }

    const stock = this.stockCheck;
    if (stock?.outOfStock.length) {
      stop(
        stock.outOfStock.length === 1 ? 'Un produs din email nu mai e în stoc.' : `${stock.outOfStock.length} produse din email nu mai sunt în stoc.`,
        studio,
        stock.outOfStock.map((item) => item.title || item.sku).join(', '),
      );
    } else if (stock?.checkedSkus) {
      pass(`Toate cele ${stock.checkedSkus} produse din email sunt în stoc.`);
    }
    if (stock?.lowStock.length) {
      look('Stoc mic la unele produse.', undefined, stock.lowStock.map((item) => `${item.title || item.sku}: ${item.stock} buc.`).join(', '));
    }

    if (this.contentError) {
      stop('Emailul nu a putut fi verificat.', { label: 'Încearcă din nou', retry: true }, this.contentError);
    } else if (this.content) {
      for (const issue of this.content.validation.issues) {
        const title = ISSUE_TEXT[issue.code] || issue.message;
        if (issue.severity === 'error') stop(title, studio);
        else look(title, studio);
      }
      if (this.content.validation.valid) pass('Emailul are subiect, conținut valid și link de dezabonare.');
    }
    return list;
  }

  runCheckAction({ action }: CampaignCheck): void {
    if (action?.confirmRisky) this.confirmRiskySegments();
    else if (action?.limit) this.setLimit(action.limit);
    else if (action?.step) this.goTo(action.step);
    else this.retryChecks();
  }

  get problemCount(): number {
    return this.checks.filter((c) => c.level === 'stop').length;
  }

  ofLevel(checks: CampaignCheck[], level: CampaignCheck['level']): CampaignCheck[] {
    return checks.filter((c) => c.level === level);
  }

  stepState(step: CampaignStep): 'ok' | 'bad' | 'idle' {
    const { template } = this.selected!;
    switch (step) {
      case 'audience':
        if (this.previewError || this.recipientCount === 0) return 'bad';
        return this.recipientCount ? 'ok' : 'idle';
      case 'content':
        if (
          this.contentError
          || this.content?.validation.valid === false
          || this.stockCheck?.outOfStock.length
          || (template.domainId && Number(template.domainId) !== Number(this.filter.domainId))
        ) {
          return 'bad';
        }
        return this.content ? 'ok' : 'idle';
      case 'check':
        if (this.checking) return 'idle';
        if (this.problemCount) return 'bad';
        return this.locked ? 'ok' : 'idle';
      case 'launch':
        return this.selected?.dryRunAt || this.selected?.sentCount ? 'ok' : 'idle';
    }
  }

  stepNote(step: CampaignStep): string {
    const campaign = this.selected!;
    switch (step) {
      case 'audience':
        if (this.needsSegment) return 'Alege un segment';
        if (this.recipientCount === null) return this.previewError ? 'Nu s-au putut număra' : 'Se numără';
        return `${this.num(this.recipientCount)} destinatari`;
      case 'content':
        return campaign.template.name;
      case 'check':
        if (this.checking) return 'Se verifică';
        if (this.problemCount) return `${this.problemCount} de rezolvat`;
        return this.locked ? 'Listă confirmată' : 'Gata de confirmat';
      case 'launch':
        if (campaign.sentCount) return 'Trimisă';
        return campaign.dryRunAt ? 'Probă făcută' : 'Fără probă încă';
    }
  }

  statusTone(status: string): string {
    if (status === 'paused' || status === 'cancelled') return 'ui-badge--danger';
    if (status === 'scheduled' || status === 'sending') return 'ui-badge--warning';
    return status === 'ready' || status === 'completed' ? 'ui-badge--success' : 'ui-badge--muted';
  }

  statusLabel(value: string): string {
    const labels: Record<string, string> = {
      draft: 'Ciornă',
      ready: 'Pregătită',
      scheduled: 'Programată',
      sending: 'În trimitere',
      paused: 'Oprită',
      completed: 'Trimisă',
      cancelled: 'Anulată',
      consented: 'Acord explicit',
      existing_customer_basis: 'Client existent',
      unknown: 'Necunoscut',
      eligible: 'Eligibil',
      simulated: 'Trecut de probă',
      suppressed: 'Oprit',
      sent: 'Trimis',
      delivered: 'Livrat',
      bounced: 'Adresă respinsă',
      complained: 'Reclamat ca spam',
      unsubscribed: 'Dezabonat',
    };
    return (
      labels[value]
      || value.replace(/_/g, ' ').replace(/^\w/, (l) => l.toUpperCase())
    );
  }

  private openFromUrl(): void {
    if (!this.loaded) return;
    const params = this.route.snapshot.queryParamMap;
    const id = Number(params.get('campaign'));
    this.homeTab = params.get('tab') === 'segments' ? 'segments' : 'campaigns';
    const requestedStep = params.get('step') as CampaignStep;
    this.step = this.steps.includes(requestedStep) ? requestedStep : 'audience';

    if (Number(this.selected?.id || 0) !== id) this.flushDraft();
    if (!id) {
      this.stopRequests();
      this.selected = null;
      return;
    }

    const campaign = this.campaigns.find((item) => Number(item.id) === id);
    if (!campaign) {
      this.selected = null;
      this.errorMessage = 'Campania nu a fost găsită.';
      return;
    }
    if (Number(this.selected?.id) === Number(campaign.id)) return;

    this.stopRequests();
    this.clearMessages();
    this.selected = campaign;
    this.filter = this.readFilter(campaign);
    this.audienceMode = this.filter.includeSegmentIds?.length ? 'segments' : 'all';
    this.excludeOn = Boolean(this.filter.excludeSegmentIds?.length);
    this.segmentSearch = '';
    this.revealChosenBatches();
    this.preview = null;
    this.previewError = '';
    this.recipients = [];
    this.resultsReport = null;
    this.stockCheck = null;

    this.loadContent(campaign);
    this.loadOpensByHour(Number(this.filter.domainId || campaign.domainId || 1));
    if (campaign.snapshotAt) {
      this.loadRecipients(campaign.id);
      this.loadResults(campaign.id);
    } else {
      this.countAudience();
    }
  }

  private loadContent(campaign: MarketingCampaign): void {
    this.contentSub?.unsubscribe();
    this.content = null;
    this.contentHtml = null;
    this.contentError = '';
    this.stockCheck = null;
    const version = campaign.templateVersion;

    this.templatesService
      .checkStock(campaign.template.id)
      .pipe(catchError(() => of(null)))
      .subscribe((stock) => {
        if (stock) this.stockCheck = stock;
      });

    this.contentSub = this.templatesService
      .compile(
        campaign.template.id,
        version.mjmlSource,
        version.subject,
        version.preheader,
      )
      .subscribe({
        next: (result) => {
          this.content = result;
          this.contentHtml = this.sanitizer.bypassSecurityTrustHtml(result.html);
        },
        error: (error) => {
          this.contentError = this.apiMessage(
            error,
            'Previzualizarea emailului nu a putut fi încărcată.',
          );
        },
      });
  }

  private loadRecipients(id: number): void {
    this.recipientsSub?.unsubscribe();
    this.recipientsSub = this.campaignsService.recipients(id, 1, 50).subscribe({
      next: (page) => (this.recipients = page.rows),
      error: () => (this.recipients = []),
    });
  }

  private loadResults(id: number): void {
    this.resultsSub?.unsubscribe();
    this.resultsSub = this.campaignsService
      .results(id)
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        this.resultsReport = res;
      });
  }

  private loadOpensByHour(domainId?: number): void {
    this.campaignsService
      .opensByHour(domainId)
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        this.opensByHour = res;
      });
  }

  private reloadSelected(id: number): void {
    this.campaignsService.get(id).subscribe({
      next: (campaign) => {
        this.replaceCampaign(campaign);
        this.loadRecipients(id);
        this.loadResults(id);
        this.actionLoading = false;
      },
      error: () => {
        this.actionLoading = false;
      },
    });
  }

  private replaceCampaign(campaign: MarketingCampaign): void {
    if (Number(this.selected?.id) === Number(campaign.id)) this.selected = campaign;
    this.campaigns = this.campaigns.map((item) =>
      Number(item.id) === Number(campaign.id) ? campaign : item,
    );
  }

  private defaultFilter(): MarketingAudienceFilter {
    return {
      domainId: 1,
      emailDomain: '',
      acquisitionSource: '',
      customerOnly: false,
      marketingPermission: '',
      includeSegmentIds: [],
      excludeSegmentIds: [],
      skipEmailedWithinDays: 3,
      limit: 500,
    };
  }

  private readFilter(campaign: MarketingCampaign): MarketingAudienceFilter {
    const saved = campaign.audienceFilter;
    const domId = Number(
      saved?.domainId || campaign.domainId || campaign.template?.domainId || 1,
    );
    if (!saved) {
      return { ...this.defaultFilter(), domainId: domId };
    }
    return {
      ...this.defaultFilter(),
      ...saved,
      domainId: domId,
      includeSegmentIds: Array.isArray(saved.includeSegmentIds)
        ? saved.includeSegmentIds.map(Number)
        : [],
      excludeSegmentIds: Array.isArray(saved.excludeSegmentIds)
        ? saved.excludeSegmentIds.map(Number)
        : [],
      limit: Number(saved.limit || 500),
    };
  }

  get filterLimit(): number {
    return Math.min(MAX_RECIPIENTS, Math.max(1, Math.trunc(Number(this.filter.limit) || 500)));
  }

  private cleanFilter(): MarketingAudienceFilter {
    const out: MarketingAudienceFilter = {
      customerOnly: Boolean(this.filter.customerOnly),
      limit: this.filterLimit,
    };
    if (this.filter.domainId) out.domainId = Number(this.filter.domainId);
    if (this.filter.emailDomain?.trim()) out.emailDomain = this.filter.emailDomain.trim();
    if (this.filter.acquisitionSource?.trim()) {
      out.acquisitionSource = this.filter.acquisitionSource.trim();
    }
    if (this.filter.marketingPermission) {
      out.marketingPermission = this.filter.marketingPermission;
    }
    if (this.filter.minQualityScore !== undefined && this.filter.minQualityScore !== null && String(this.filter.minQualityScore) !== '') {
      out.minQualityScore = Math.min(100, Math.max(0, Number(this.filter.minQualityScore)));
    }
    if (this.filter.orderedWithinDays) {
      out.orderedWithinDays = Number(this.filter.orderedWithinDays);
    }
    if (this.filter.notOrderedWithinDays) {
      out.notOrderedWithinDays = Number(this.filter.notOrderedWithinDays);
    }
    if (this.filter.minOrders) out.minOrders = Number(this.filter.minOrders);
    if (this.filter.minTotalSpent) out.minTotalSpent = Number(this.filter.minTotalSpent);
    if (this.filter.city?.trim()) out.city = this.filter.city.trim();
    if (this.filter.state?.trim()) out.state = this.filter.state.trim();
    if (this.filter.includeSegmentIds?.length) {
      out.includeSegmentIds = this.filter.includeSegmentIds.map(Number);
    }
    if (this.filter.excludeSegmentIds?.length) {
      out.excludeSegmentIds = this.filter.excludeSegmentIds.map(Number);
    }
    if (this.filter.skipEmailedWithinDays) {
      out.skipEmailedWithinDays = Number(this.filter.skipEmailedWithinDays);
    }
    if (this.filter.confirmRiskySegments) {
      out.confirmRiskySegments = true;
    }
    return out;
  }

  private stopRequests(): void {
    this.audienceSub?.unsubscribe();
    this.contentSub?.unsubscribe();
    this.recipientsSub?.unsubscribe();
    this.resultsSub?.unsubscribe();
    this.previewLoading = false;
  }

  private clearMessages(): void {
    this.errorMessage = '';
    this.successMessage = '';
    this.draftError = '';
  }

  private apiMessage(error: any, fallback: string): string {
    const message = error?.error?.message;
    if (Array.isArray(message)) return message.join(' ');
    return typeof message === 'string' && message.trim() ? message : fallback;
  }
}
