import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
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

export type CampaignStep = 'audience' | 'content' | 'check' | 'launch';

export interface CampaignCheck {
  level: 'stop' | 'look' | 'passed';
  title: string;
  detail?: string;
  action?: {
    label: string;
    step?: CampaignStep;
    link?: string;
    confirmRisky?: boolean;
    retry?: boolean;
  };
}

@Component({
  selector: 'app-campaigns',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, AudienceFlowComponent],
  templateUrl: './campaigns.component.html',
  styleUrl: './campaigns.component.scss',
})
export class CampaignsComponent implements OnInit, OnDestroy {
  @ViewChild('createDialog') createDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('splitDialog') splitDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('segmentDialog') segmentDialogRef?: ElementRef<HTMLDialogElement>;

  readonly steps: CampaignStep[] = ['audience', 'content', 'check', 'launch'];
  readonly stepTitles: Record<CampaignStep, string> = {
    audience: '1. Cui trimitem?',
    content: '2. Ce trimitem?',
    check: '3. Verificare automată',
    launch: '4. Lansare & Rezultate',
  };
  readonly checkGroups = [
    { level: 'stop', title: 'Opresc lansarea (trebuie rezolvate)' },
    { level: 'look', title: 'Recomandări utile' },
    { level: 'passed', title: 'Verificări trecute cu succes' },
  ] as const;

  brandKits: StoreBrandKit[] = [...DEFAULT_BRAND_KITS];
  warmupStates: DomainWarmupState[] = [];
  campaigns: MarketingCampaign[] = [];
  templates: MarketingTemplate[] = [];
  segments: MarketingSegment[] = [];
  traceabilityBySegment = new Map<number, MarketingSegmentTraceability>();

  homeTab: 'campaigns' | 'segments' = 'campaigns';
  segmentStoreFilter = 0; // 0 = all stores

  selected: MarketingCampaign | null = null;
  step: CampaignStep = 'audience';

  filter: MarketingAudienceFilter = this.defaultFilter();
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

  // Schedule & delivery batching controls
  scheduleDateTimeLocal = '';
  deliveryBatchSize = 100;
  deliveryIntervalSec = 60;

  // Create campaign modal
  newCampaignDomainId = 1;
  newCampaignName = '';
  newCampaignTemplateId: number | null = null;
  preselectedSegmentId: number | null = null;
  preselectedLimit: number | null = null;

  // Split into fixed batches modal
  splitTargetSegment: MarketingSegment | null = null;
  splitBatchSize = 500;
  splitMaxBatches = 20;
  splitNamePrefix = '';
  splitting = false;

  // Create / Import CSV segment modal
  newSegDomainId = 1;
  newSegMode: 'rules' | 'manual_upload' = 'manual_upload';
  newSegName = '';
  newSegDescription = '';
  newSegEmailsText = '';
  newSegSourceLabel = 'zerobounce_valid_batch.csv';
  newSegOrderedWithinDays: number | null = 60;
  newSegMinOrders: number | null = 1;
  creatingSegment = false;

  loading = true;
  loaded = false;
  actionLoading = false;
  savingDraft = false;
  errorMessage = '';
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

  ngOnInit(): void {
    this.routeSub = this.route.queryParamMap.subscribe(() => this.openFromUrl());
    this.loadWorkspace();
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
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
        this.segments = segments || [];
        this.traceabilityBySegment = new Map(
          (traceability || []).map((t) => [Number(t.segmentId), t]),
        );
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

  get filteredHomeSegments(): MarketingSegment[] {
    if (!this.segmentStoreFilter) return this.segments;
    return this.segments.filter(
      (s) => !s.domainId || Number(s.domainId) === Number(this.segmentStoreFilter),
    );
  }

  get campaignStoreSegments(): MarketingSegment[] {
    const domId = Number(this.filter.domainId || this.selected?.domainId || 0);
    if (!domId) return this.segments;
    return this.segments.filter((s) => !s.domainId || Number(s.domainId) === domId);
  }

  get templatesForNewCampaign(): MarketingTemplate[] {
    const matching = this.templates.filter(
      (t) => !t.domainId || Number(t.domainId) === Number(this.newCampaignDomainId),
    );
    return matching.length ? matching : this.templates;
  }

  get templatesForSelectedCampaign(): MarketingTemplate[] {
    const domId = Number(this.filter.domainId || this.selected?.domainId || 0);
    const matching = this.templates.filter(
      (t) => !domId || !t.domainId || Number(t.domainId) === domId,
    );
    return matching.length ? matching : this.templates;
  }

  segmentTrace(segmentId: number): MarketingSegmentTraceability | undefined {
    return this.traceabilityBySegment.get(Number(segmentId));
  }

  warmupForDomain(domainId?: number | null): DomainWarmupState | undefined {
    const target = Number(domainId || this.filter.domainId || this.selected?.domainId || 1);
    return this.warmupStates.find((w) => Number(w.domainId) === target);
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

  // Create campaign dialog
  openCreate(prefillSegment?: MarketingSegment): void {
    this.clearMessages();
    if (prefillSegment) {
      this.newCampaignDomainId = Number(prefillSegment.domainId || 1);
      this.preselectedSegmentId = Number(prefillSegment.id);
      this.preselectedLimit =
        prefillSegment.isLocked && prefillSegment.cachedCount > 0
          ? Math.min(10000, prefillSegment.cachedCount)
          : 500;
      this.newCampaignName = `Campanie — ${prefillSegment.name}`.slice(0, 175);
    } else {
      this.preselectedSegmentId = null;
      this.preselectedLimit = null;
      this.newCampaignName = '';
    }
    this.syncTemplateForStore(this.newCampaignDomainId);
    const dlg = this.createDialogRef?.nativeElement;
    if (dlg && !dlg.open) {
      this.attachLightDismiss(dlg);
      dlg.showModal();
    }
  }

  closeCreate(): void {
    this.createDialogRef?.nativeElement?.close();
  }

  onNewCampaignStoreChange(domainId: number): void {
    this.newCampaignDomainId = Number(domainId);
    this.syncTemplateForStore(this.newCampaignDomainId);
  }

  private syncTemplateForStore(domainId: number): void {
    const list = this.templates.filter((t) => Number(t.domainId) === Number(domainId));
    if (list.length) {
      this.newCampaignTemplateId = Number(list[0].id);
    } else if (this.templates.length) {
      this.newCampaignTemplateId = Number(this.templates[0].id);
    }
  }

  createCampaign(): void {
    const name = this.newCampaignName.trim();
    if (!name || !this.newCampaignTemplateId || this.actionLoading) return;
    this.actionLoading = true;
    this.clearMessages();

    const initialFilter: MarketingAudienceFilter = {
      ...this.defaultFilter(),
      domainId: Number(this.newCampaignDomainId),
      limit: this.preselectedLimit || 500,
      ...(this.preselectedSegmentId
        ? { includeSegmentIds: [this.preselectedSegmentId] }
        : {}),
    };

    this.campaignsService
      .create(name, Number(this.newCampaignTemplateId), Number(this.newCampaignDomainId), initialFilter)
      .subscribe({
        next: (created) => {
          this.campaigns = [created, ...this.campaigns];
          this.actionLoading = false;
          this.closeCreate();
          this.router.navigate(['/marketing/campaigns'], {
            queryParams: { campaign: created.id, step: 'audience' },
          });
        },
        error: (error) => {
          this.actionLoading = false;
          this.errorMessage = this.apiMessage(error, 'Campania nu a putut fi creată.');
        },
      });
  }

  // Split segment into fixed batches dialog
  openSplitModal(segment: MarketingSegment): void {
    this.clearMessages();
    this.splitTargetSegment = segment;
    this.splitBatchSize = 500;
    this.splitMaxBatches = 20;
    this.splitNamePrefix = segment.name.split(' — ')[0].trim();
    const dlg = this.splitDialogRef?.nativeElement;
    if (dlg && !dlg.open) {
      this.attachLightDismiss(dlg);
      dlg.showModal();
    }
  }

  closeSplitModal(): void {
    this.splitDialogRef?.nativeElement?.close();
  }

  confirmSplitBatches(): void {
    if (!this.splitTargetSegment || this.splitting) return;
    this.splitting = true;
    this.clearMessages();
    this.campaignsService
      .splitSegment(this.splitTargetSegment.id, {
        batchSize: Number(this.splitBatchSize) || 500,
        maxBatches: Number(this.splitMaxBatches) || 20,
        onlySafeToSend: true,
        namePrefix: this.splitNamePrefix.trim() || this.splitTargetSegment.name,
      })
      .subscribe({
        next: (batches) => {
          this.splitting = false;
          this.closeSplitModal();
          this.successMessage = `Au fost create ${batches.length} batch-uri înghețate (ordonate de la cei mai recenți clienți), fără suprapunere între ele.`;
          this.refreshSegmentsAndTraceability();
        },
        error: (err) => {
          this.splitting = false;
          this.errorMessage = this.apiMessage(
            err,
            'Împărțirea în batch-uri a eșuat.',
          );
        },
      });
  }

  // Create / Import CSV Segment modal
  openNewSegmentModal(): void {
    this.clearMessages();
    this.newSegDomainId = this.segmentStoreFilter || Number(this.filter.domainId || 1);
    this.newSegMode = 'manual_upload';
    this.newSegName = '';
    this.newSegDescription = '';
    this.newSegEmailsText = '';
    this.newSegSourceLabel = 'zerobounce_valid_batch.csv';
    const dlg = this.segmentDialogRef?.nativeElement;
    if (dlg && !dlg.open) {
      this.attachLightDismiss(dlg);
      dlg.showModal();
    }
  }

  closeNewSegmentModal(): void {
    this.segmentDialogRef?.nativeElement?.close();
  }

  onCsvFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.newSegSourceLabel = file.name;
    if (!this.newSegName.trim()) {
      this.newSegName = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 120);
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const matches = raw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
      const unique = Array.from(new Set(matches.map((m) => m.toLowerCase())));
      this.newSegEmailsText = unique.join('\n');
      input.value = '';
    };
    reader.readAsText(file);
  }

  get parsedUploadEmailsCount(): number {
    if (!this.newSegEmailsText.trim()) return 0;
    const matches =
      this.newSegEmailsText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    return new Set(matches.map((e) => e.toLowerCase())).size;
  }

  saveNewSegment(): void {
    if (!this.newSegName.trim() || this.creatingSegment) return;
    this.creatingSegment = true;
    this.clearMessages();

    if (this.newSegMode === 'manual_upload') {
      const emails = Array.from(
        new Set(
          (
            this.newSegEmailsText.match(
              /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
            ) || []
          ).map((e) => e.toLowerCase()),
        ),
      );
      if (!emails.length) {
        this.creatingSegment = false;
        this.errorMessage = 'Adaugă cel puțin o adresă de email sau încarcă un fișier CSV.';
        return;
      }
      this.campaignsService
        .createSegment({
          name: this.newSegName.trim(),
          description: this.newSegDescription.trim() || undefined,
          domainId: Number(this.newSegDomainId),
          sourceType: 'manual_upload',
          sourceLabel: this.newSegSourceLabel.trim() || 'manual_list',
          emails,
          isLocked: true,
        })
        .subscribe({
          next: (seg) => {
            this.creatingSegment = false;
            this.closeNewSegmentModal();
            this.successMessage = `Segmentul „${seg.name}” (${seg.cachedCount} contacte din baza MailPal) a fost salvat.`;
            this.refreshSegmentsAndTraceability();
          },
          error: (err) => {
            this.creatingSegment = false;
            this.errorMessage = this.apiMessage(err, 'Segmentul nu a putut fi salvat.');
          },
        });
      return;
    }

    const conditions: Array<{ field: string; operator?: string; value: any }> = [];
    if (this.newSegOrderedWithinDays && this.newSegOrderedWithinDays > 0) {
      conditions.push({
        field: 'ordered_within_days',
        value: Number(this.newSegOrderedWithinDays),
      });
    }
    if (this.newSegMinOrders && this.newSegMinOrders > 0) {
      conditions.push({
        field: 'order_count',
        operator: 'gte',
        value: Number(this.newSegMinOrders),
      });
    }
    if (!conditions.length) {
      conditions.push({ field: 'order_count', operator: 'gte', value: 1 });
    }

    this.campaignsService
      .createSegment({
        name: this.newSegName.trim(),
        description: this.newSegDescription.trim() || undefined,
        domainId: Number(this.newSegDomainId),
        sourceType: 'rules',
        conditions,
      })
      .subscribe({
        next: (seg) => {
          this.creatingSegment = false;
          this.closeNewSegmentModal();
          this.successMessage = `Segmentul dinamic „${seg.name}” a fost creat.`;
          this.refreshSegmentsAndTraceability();
        },
        error: (err) => {
          this.creatingSegment = false;
          this.errorMessage = this.apiMessage(err, 'Segmentul nu a putut fi creat.');
        },
      });
  }

  private refreshSegmentsAndTraceability(): void {
    forkJoin({
      segments: this.campaignsService.listSegments(),
      traceability: this.campaignsService.segmentTraceability(),
    }).subscribe({
      next: ({ segments, traceability }) => {
        this.segments = segments || [];
        this.traceabilityBySegment = new Map(
          (traceability || []).map((t) => [Number(t.segmentId), t]),
        );
      },
    });
  }

  // Audience filters & segment toggles
  onCampaignStoreChange(domainId: number): void {
    if (this.locked) return;
    this.filter.domainId = Number(domainId);
    // Keep only segments belonging to this store or global
    const validIds = new Set(
      this.segments
        .filter((s) => !s.domainId || Number(s.domainId) === Number(domainId))
        .map((s) => Number(s.id)),
    );
    this.filter.includeSegmentIds = (this.filter.includeSegmentIds || []).filter((id) =>
      validIds.has(Number(id)),
    );
    this.filter.excludeSegmentIds = (this.filter.excludeSegmentIds || []).filter((id) =>
      validIds.has(Number(id)),
    );
    this.countAudience();
    this.loadOpensByHour(Number(domainId));
  }

  isSegmentIncluded(segmentId: number): boolean {
    return Boolean(this.filter.includeSegmentIds?.includes(Number(segmentId)));
  }

  isSegmentExcluded(segmentId: number): boolean {
    return Boolean(this.filter.excludeSegmentIds?.includes(Number(segmentId)));
  }

  toggleIncludeSegment(seg: MarketingSegment): void {
    if (this.locked) return;
    const id = Number(seg.id);
    const cur = new Set(this.filter.includeSegmentIds || []);
    if (cur.has(id)) {
      cur.delete(id);
    } else {
      cur.add(id);
      this.filter.excludeSegmentIds = (this.filter.excludeSegmentIds || []).filter(
        (x) => Number(x) !== id,
      );
      if (seg.isLocked && seg.cachedCount > 0 && cur.size === 1) {
        this.filter.limit = Math.min(10000, Math.max(this.filter.limit || 500, seg.cachedCount));
      }
    }
    this.filter.includeSegmentIds = Array.from(cur);
    this.countAudience();
  }

  toggleExcludeSegment(seg: MarketingSegment): void {
    if (this.locked) return;
    const id = Number(seg.id);
    const cur = new Set(this.filter.excludeSegmentIds || []);
    if (cur.has(id)) {
      cur.delete(id);
    } else {
      cur.add(id);
      this.filter.includeSegmentIds = (this.filter.includeSegmentIds || []).filter(
        (x) => Number(x) !== id,
      );
    }
    this.filter.excludeSegmentIds = Array.from(cur);
    this.countAudience();
  }

  setFatigueDays(days: number | undefined): void {
    if (this.locked) return;
    this.filter.skipEmailedWithinDays = days;
    this.countAudience();
  }

  setQuickRecency(days: number | undefined, winback = false): void {
    if (this.locked) return;
    if (winback) {
      this.filter.orderedWithinDays = undefined;
      this.filter.notOrderedWithinDays = 180;
    } else {
      this.filter.notOrderedWithinDays = undefined;
      this.filter.orderedWithinDays = days;
    }
    this.countAudience();
  }

  setQuickLimit(limit: number): void {
    if (this.locked) return;
    this.filter.limit = limit;
    this.countAudience();
  }

  saveDraftSettings(templateIdOverride?: number): void {
    if (!this.selected || this.locked || this.savingDraft) return;
    this.savingDraft = true;
    this.campaignsService
      .updateDraft(this.selected.id, {
        revision: this.selected.revision,
        domainId: this.filter.domainId ? Number(this.filter.domainId) : undefined,
        templateId: templateIdOverride ? Number(templateIdOverride) : undefined,
        audienceFilter: this.cleanFilter(),
        confirmRiskySegments: Boolean(this.filter.confirmRiskySegments),
      })
      .subscribe({
        next: (updated) => {
          this.savingDraft = false;
          this.replaceCampaign(updated);
          if (templateIdOverride) {
            this.loadContent(updated);
          }
          this.successMessage = 'Setările campaniei au fost salvate.';
        },
        error: (err) => {
          this.savingDraft = false;
          this.errorMessage = this.apiMessage(err, 'Setările nu au putut fi salvate.');
        },
      });
  }

  onChangeCampaignTemplate(nextTemplateId: number): void {
    if (!this.selected || this.locked) return;
    if (Number(nextTemplateId) === Number(this.selected.templateId)) return;
    this.saveDraftSettings(Number(nextTemplateId));
  }

  confirmRiskySegmentsAndRetry(): void {
    this.filter.confirmRiskySegments = true;
    this.saveDraftSettings();
  }

  countAudience(): void {
    if (!this.selected || this.locked) return;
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
            'Audiența nu a putut fi calculată. Încearcă din nou.',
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
        this.successMessage = `Lista de ${result.snapshotCount.toLocaleString()} destinatari verificați a fost confirmată și blocată.`;
        this.loadRecipients(result.campaign.id);
        this.loadResults(result.campaign.id);
        this.goTo('launch');
      },
      error: (error) => {
        this.actionLoading = false;
        this.errorMessage = this.apiMessage(
          error,
          'Lista de destinatari nu a putut fi confirmată.',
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
      next: (result) => {
        this.successMessage = `Simulare reușită: ${result.simulated.toLocaleString()} destinatari pregătiți pentru livrare, ${result.suppressed.toLocaleString()} opriți automat de filtrele de protecție (niciun email real nu a fost trimis).`;
        this.reloadSelected(id);
      },
      error: (error) => {
        this.actionLoading = false;
        this.errorMessage = this.apiMessage(error, 'Simularea nu a putut fi rulată.');
      },
    });
  }

  scheduleCampaign(rehearsal = true): void {
    if (!this.selected || !this.locked || this.actionLoading) return;
    this.actionLoading = true;
    this.clearMessages();
    const iso = this.scheduleDateTimeLocal
      ? new Date(this.scheduleDateTimeLocal).toISOString()
      : undefined;
    const id = this.selected.id;
    this.campaignsService
      .schedule(id, {
        scheduledAt: iso,
        scheduleTimezone: 'Europe/Bucharest',
        batchSize: Number(this.deliveryBatchSize) || 100,
        batchIntervalSeconds: Number(this.deliveryIntervalSec) || 60,
        rehearsal,
      })
      .subscribe({
        next: () => {
          this.successMessage = rehearsal
            ? 'Programarea și eșalonarea pe sub-loturi au fost testate și salvate în mod Simulare (SES extern rămâne oprit).'
            : 'Campania a fost programată pentru trimitere.';
          this.reloadSelected(id);
        },
        error: (err) => {
          this.actionLoading = false;
          this.errorMessage = this.apiMessage(err, 'Programarea campaniei a eșuat.');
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
      && !this.problemCount
      && this.recipientCount,
    );
  }

  get recipientCount(): number | null {
    if (this.locked && this.selected) return this.selected.snapshotCount;
    return this.preview ? this.preview.snapshotSize : null;
  }

  get matchedCount(): number | null {
    if (this.recipientCount === null) return null;
    if (this.preview) return this.preview.total;
    return this.selected ? this.selected.snapshotCount + this.selected.snapshotExcludedCount : null;
  }

  get limitReached(): boolean {
    return Boolean(
      !this.locked
      && this.preview
      && this.preview.eligible >= this.filterLimit
      && this.preview.snapshotSize === this.filterLimit,
    );
  }

  get exits(): AudienceExit[] {
    if (!this.preview) {
      const held = this.selected?.snapshotExcludedCount ?? 0;
      return held ? [{ label: 'Opriți pentru protecție', count: held, fill: 'var(--fill-other)' }] : [];
    }
    const counts = this.preview.byEligibility;
    const skippedFatigue = this.preview.skippedRecentEmailCount || 0;
    const overLimit = Math.max(0, this.preview.eligible - this.preview.snapshotSize);
    const optedOut = Math.max(
      0,
      (this.preview.technicallySafe ?? counts.safe_to_send)
        - this.preview.eligible
        - skippedFatigue,
    );
    return [
      { label: 'Peste limita campaniei', count: overLimit, fill: 'var(--fill-limit)' },
      { label: 'Au primit email recent (pauză)', count: skippedFatigue, fill: 'var(--fill-other)' },
      { label: 'Dezabonați pe magazin', count: optedOut, fill: 'var(--fill-other)' },
      { label: 'În coada ZeroBounce (review)', count: counts.review, fill: 'var(--fill-review)' },
      { label: 'Neverificați încă', count: counts.pending, fill: 'var(--fill-pending)' },
      { label: 'Invalizi / Hard Bounce / Spam', count: counts.do_not_send, fill: 'var(--fill-blocked)' },
    ].filter((item) => item.count > 0);
  }

  get checks(): CampaignCheck[] {
    if (!this.selected) return [];
    const list: CampaignCheck[] = [];
    const version = this.selected.templateVersion;
    const editLink = `/marketing/templates/${this.selected.template.id}/edit`;
    const warmup = this.warmupForDomain();

    if (!this.selected.name.trim()) {
      list.push({ level: 'stop', title: 'Campania nu are nume.' });
    } else {
      list.push({ level: 'passed', title: 'Numele campaniei este completat.' });
    }

    // Audience checks
    if (!this.locked && this.previewError) {
      list.push({
        level: 'stop',
        title: 'Audiența nu a putut fi numărată.',
        detail: this.previewError,
        action: { label: 'Recalculează', retry: true },
      });
    } else if (this.recipientCount === 0) {
      list.push({
        level: 'stop',
        title: 'Niciun client nu se potrivește filtrelor alese.',
        detail: 'Selectează alt segment sau lărgește perioada comenzilor.',
        action: { label: 'Mergi la Audiență', step: 'audience' },
      });
    } else if (this.recipientCount !== null) {
      list.push({
        level: 'passed',
        title: `${this.recipientCount.toLocaleString()} destinatari verificați (doar adrese safe_to_send, fără dezabonați).`,
      });
    }

    // Risky segment name guard
    if (
      !this.locked
      && this.preview?.hasRiskySegments
      && !this.filter.confirmRiskySegments
    ) {
      const names = (this.preview.riskySegments || []).map((r) => r.name).join(', ');
      list.push({
        level: 'stop',
        title: `Segmentul selectat (${names}) are un nume ce sugerează dezabonați sau bounce.`,
        detail: 'Elimină segmentul sau confirmă explicit că este sigur.',
        action: { label: 'Confirm că este sigur', confirmRisky: true },
      });
    }

    // Warm-up daily cap check
    if (warmup && this.recipientCount !== null) {
      const remainingToday = Math.max(0, warmup.dailyCap - warmup.sentToday);
      if (warmup.circuitBreakerTrippedAt) {
        list.push({
          level: 'stop',
          title: `Protecția anti-spam (Circuit Breaker) este activă pe ${warmup.shopDomain}.`,
          detail: warmup.circuitBreakerReason || 'Verifică rata de bounce/spam înainte de reluare.',
        });
      } else if (this.recipientCount > remainingToday) {
        list.push({
          level: 'look',
          title: `Lista (${this.recipientCount.toLocaleString()}) depășește cota Warm-Up rămasă azi (${remainingToday.toLocaleString()} / ${warmup.dailyCap.toLocaleString()} pe ${warmup.shopDomain}).`,
          detail: 'Pentru Etapa 1 de Warm-Up recomandăm batch-uri de câte 500 destinatari/zi.',
          action: { label: 'Ajustează la 500', step: 'audience' },
        });
      } else {
        list.push({
          level: 'passed',
          title: `Încadrare în cota Warm-Up Etapa ${warmup.warmupStage} (${this.recipientCount.toLocaleString()} din ${remainingToday.toLocaleString()} disponibili azi pe ${warmup.shopDomain}).`,
        });
      }
    }

    // Stock Guard check
    if (this.stockCheck && !this.stockCheck.allInStock) {
      const oos = this.stockCheck.outOfStock.map((p) => p.sku).join(', ');
      list.push({
        level: 'stop',
        title: `Stock Guard: ${this.stockCheck.outOfStock.length} produs(e) din email au STOC 0 în SuppliKit (${oos}).`,
        detail: 'Înlocuiește produsul epuizat în Studio și republică șablonul.',
        action: { label: 'Deschide în Studio', link: editLink },
      });
    } else if (this.stockCheck && this.stockCheck.checkedSkus > 0) {
      list.push({
        level: 'passed',
        title: `Stock Guard: toate cele ${this.stockCheck.checkedSkus} produse din email au stoc activ în SuppliKit.`,
      });
      if (this.stockCheck.lowStock.length > 0) {
        const low = this.stockCheck.lowStock.map((p) => `${p.sku} (${p.stock} buc.)`).join(', ');
        list.push({
          level: 'look',
          title: `Stoc redus în depozit la: ${low}.`,
        });
      }
    }

    // Content & Subject checks
    const subject = (this.content?.renderedSubject || version.subject || '').trim();
    const preheader = (this.content?.renderedPreheader || version.preheader || '').trim();
    if (!subject) {
      list.push({
        level: 'stop',
        title: 'Șablonul nu are titlu (Subiect) completat.',
        action: { label: 'Editează în Studio', link: editLink },
      });
    } else if (subject.length > 78) {
      list.push({
        level: 'look',
        title: 'Titlul emailului este lung (>75 caractere) și poate fi scurtat pe telefon.',
        action: { label: 'Vezi emailul', step: 'content' },
      });
    } else {
      list.push({ level: 'passed', title: 'Titlul (Subiectul) are o lungime bună pentru Inbox.' });
    }

    if (!preheader) {
      list.push({
        level: 'look',
        title: 'Textul gri de lângă subiect (Preheader) nu este completat.',
        action: { label: 'Editează în Studio', link: editLink },
      });
    }

    if (this.contentError) {
      list.push({
        level: 'stop',
        title: 'Emailul nu a putut fi compilat pentru verificare.',
        detail: this.contentError,
        action: { label: 'Reîncearcă', retry: true },
      });
    } else if (this.content) {
      for (const issue of this.content.validation.issues) {
        list.push({
          level: issue.severity === 'error' ? 'stop' : 'look',
          title: issue.message,
          action: { label: 'Deschide în Studio', link: editLink },
        });
      }
      if (this.content.validation.valid) {
        const kb = this.content.htmlBytes
          ? ` (${(this.content.htmlBytes / 1024).toFixed(1)} KB / 102 KB Gmail)`
          : '';
        list.push({
          level: 'passed',
          title: `HTML valid, variabile corecte și link de dezabonare prezent${kb}.`,
        });
      }
    }

    return list;
  }

  get problemCount(): number {
    return this.checks.filter((c) => c.level === 'stop').length;
  }

  ofLevel(checks: CampaignCheck[], level: CampaignCheck['level']): CampaignCheck[] {
    return checks.filter((c) => c.level === level);
  }

  stepState(step: CampaignStep): 'ok' | 'bad' | 'idle' {
    if (step === 'audience') {
      if (this.previewError || this.recipientCount === 0) return 'bad';
      return this.recipientCount ? 'ok' : 'idle';
    }
    if (step === 'content') {
      if (this.contentError || (this.content && !this.content.validation.valid)) return 'bad';
      if (this.stockCheck && !this.stockCheck.allInStock) return 'bad';
      return this.content ? 'ok' : 'idle';
    }
    if (step === 'check') {
      if (this.checking) return 'idle';
      if (this.problemCount) return 'bad';
      return this.locked ? 'ok' : 'idle';
    }
    return this.selected?.dryRunAt || this.selected?.scheduledAt ? 'ok' : 'idle';
  }

  statusLabel(value: string): string {
    const labels: Record<string, string> = {
      draft: 'Ciornă',
      ready: 'Pregătită',
      scheduled: 'Programată',
      sending: 'În trimitere',
      paused: 'Pauză (Protecție)',
      completed: 'Finalizată',
      cancelled: 'Anulată',
      consented: 'Consimțământ bifat',
      existing_customer_basis: 'Client existent (comandă)',
      unknown: 'Client din comenzi',
      eligible: 'Eligibil',
      simulated: 'Verificat (Simulare)',
      suppressed: 'Oprit automat',
      sent: 'Trimis',
      delivered: 'Livrat',
      bounced: 'Hard Bounce',
      complained: 'Raportat Spam',
      unsubscribed: 'Dezabonat',
    };
    return (
      labels[value]
      || value.replace(/_/g, ' ').replace(/^\w/, (l) => l.toUpperCase())
    );
  }

  maxHourActivity(): number {
    if (!this.opensByHour?.hours?.length) return 1;
    return Math.max(
      1,
      ...this.opensByHour.hours.map((h) => h.opens + h.clicks),
    );
  }

  private openFromUrl(): void {
    if (!this.loaded) return;
    const params = this.route.snapshot.queryParamMap;
    const id = Number(params.get('campaign'));
    const requestedStep = params.get('step') as CampaignStep;
    this.step = this.steps.includes(requestedStep) ? requestedStep : 'audience';

    if (!id) {
      this.stopRequests();
      this.selected = null;
      return;
    }

    const campaign = this.campaigns.find((item) => Number(item.id) === id);
    if (!campaign) {
      this.selected = null;
      this.errorMessage = 'Campania selectată nu a fost găsită.';
      return;
    }
    if (Number(this.selected?.id) === Number(campaign.id)) return;

    this.stopRequests();
    this.clearMessages();
    this.selected = campaign;
    this.filter = this.readFilter(campaign);
    this.preview = null;
    this.previewError = '';
    this.recipients = [];
    this.resultsReport = null;
    this.stockCheck = null;
    this.deliveryBatchSize = campaign.batchSize || 100;
    this.deliveryIntervalSec = campaign.batchIntervalSeconds || 60;
    this.initDefaultScheduleTime();

    this.loadContent(campaign);
    this.loadOpensByHour(Number(this.filter.domainId || campaign.domainId || 1));
    if (campaign.snapshotAt) {
      this.loadRecipients(campaign.id);
      this.loadResults(campaign.id);
    } else {
      this.countAudience();
    }
  }

  private initDefaultScheduleTime(): void {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(10, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    this.scheduleDateTimeLocal = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T10:00`;
  }

  private loadContent(campaign: MarketingCampaign): void {
    this.contentSub?.unsubscribe();
    this.content = null;
    this.contentHtml = null;
    this.contentError = '';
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
    this.selected = campaign;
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

  private get filterLimit(): number {
    return Math.min(10000, Math.max(1, Math.trunc(Number(this.filter.limit) || 500)));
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
  }

  private apiMessage(error: any, fallback: string): string {
    const message = error?.error?.message;
    if (Array.isArray(message)) return message.join(' ');
    return typeof message === 'string' && message.trim() ? message : fallback;
  }

  private attachLightDismiss(dialog: HTMLDialogElement): void {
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
