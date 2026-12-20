import { CommonModule, registerLocaleData } from '@angular/common';
import localeRo from '@angular/common/locales/ro';
import { Component, ElementRef, LOCALE_ID, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  MarketingTemplate,
  MarketingTemplatesService,
  StoreBrandKit,
  SuppliKitCatalogProduct,
} from '../../../services/marketing-templates.service';
import { checkEmail } from '../template-editor/email-checks';
import { EmailCanvasComponent } from '../template-editor/email-canvas.component';
import {
  compileStudioDocumentToMjml,
  DEFAULT_BRAND_KITS,
  isStudioDocument,
  StudioDocument,
} from '../template-editor/studio-compiler.model';
import {
  buildStarter,
  STARTER_CATEGORIES,
  StarterCategory,
  TEMPLATE_STARTERS,
  TemplateStarter,
} from './template-starters';

registerLocaleData(localeRo);

interface Model {
  starter: TemplateStarter;
  doc: StudioDocument;
}

@Component({
  selector: 'app-template-library',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, EmailCanvasComponent],
  providers: [{ provide: LOCALE_ID, useValue: 'ro' }],
  templateUrl: './template-library.component.html',
  styleUrl: './template-library.component.scss',
})
export class TemplateLibraryComponent implements OnInit, OnDestroy {
  @ViewChild('previewDialog') private previewDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('cloneDialog') private cloneDialogRef?: ElementRef<HTMLDialogElement>;

  readonly categories = STARTER_CATEGORIES;
  readonly starterCount = TEMPLATE_STARTERS.length;

  tab: 'mine' | 'models' = 'mine';
  brandKits: StoreBrandKit[] = [...DEFAULT_BRAND_KITS];
  errorMessage = '';
  dialogError = '';

  templates: MarketingTemplate[] = [];
  loading = true;
  storeFilter = 0;

  modelStoreId = Number(DEFAULT_BRAND_KITS[0].domainId);
  category: StarterCategory | '' = '';
  models: Model[] = [];
  /** The shop did not answer, so models are shown without its products. */
  withoutProducts = false;

  picked: Model | null = null;
  pickedName = '';
  previewMobile = false;
  creating = false;

  cloneSource: MarketingTemplate | null = null;
  cloneTargetDomainId = 2;
  cloneName = '';
  cloning = false;

  private readonly docs = new WeakMap<MarketingTemplate, StudioDocument | null>();
  private readonly htmls = new WeakMap<MarketingTemplate, SafeHtml>();
  private routeSub?: Subscription;
  private catalogSub?: Subscription;

  constructor(
    private readonly templatesService: MarketingTemplatesService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly sanitizer: DomSanitizer,
  ) {}

  ngOnInit(): void {
    this.routeSub = this.route.queryParamMap.subscribe((params) => {
      this.tab = params.get('tab') === 'models' ? 'models' : 'mine';
      if (this.tab === 'models' && !this.models.length) this.loadModels();
    });
    this.templatesService.listBrandKits().subscribe({
      next: (kits) => {
        if (!kits?.length) return;
        this.brandKits = kits;
        if (this.models.length) this.loadModels();
      },
      error: () => undefined,
    });
    this.loadTemplates();
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.catalogSub?.unsubscribe();
  }

  openTab(tab: 'mine' | 'models'): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tab === 'models' ? tab : null },
    });
  }

  kitFor(domainId?: number | null): StoreBrandKit {
    return (
      this.brandKits.find((kit) => Number(kit.domainId) === Number(domainId || 1)) || this.brandKits[0]
    );
  }

  // ---- My emails ----

  get visibleTemplates(): MarketingTemplate[] {
    if (!this.storeFilter) return this.templates;
    return this.templates.filter((t) => Number(t.domainId || 1) === Number(this.storeFilter));
  }

  loadTemplates(): void {
    this.loading = true;
    this.errorMessage = '';
    this.templatesService.list().subscribe({
      next: (templates) => {
        this.templates = templates;
        this.loading = false;
      },
      error: () => {
        this.errorMessage = 'Emailurile tale nu au putut fi încărcate.';
        this.loading = false;
      },
    });
  }

  docOf(template: MarketingTemplate): StudioDocument | null {
    if (!this.docs.has(template)) {
      this.docs.set(template, isStudioDocument(template.builderProject) ? template.builderProject : null);
    }
    return this.docs.get(template) ?? null;
  }

  /** Code-only templates are shown from their compiled HTML, in an iframe where nothing can run. */
  htmlOf(template: MarketingTemplate): SafeHtml {
    let html = this.htmls.get(template);
    if (!html) {
      html = this.sanitizer.bypassSecurityTrustHtml(template.compiledHtml || '');
      this.htmls.set(template, html);
    }
    return html;
  }

  statusLabel(template: MarketingTemplate): string {
    if (template.status === 'archived') return 'Arhivat';
    return template.currentVersion ? `Publicat, versiunea ${template.currentVersion}` : 'Nepublicat';
  }

  // ---- Models ----

  get modelKit(): StoreBrandKit {
    return this.kitFor(this.modelStoreId);
  }

  get visibleModels(): Model[] {
    return this.category
      ? this.models.filter((model) => model.starter.category === this.category)
      : this.models;
  }

  loadModels(): void {
    const kit = this.modelKit;
    this.buildModels([]);
    this.catalogSub?.unsubscribe();
    this.catalogSub = this.templatesService
      .searchCatalogProducts({ domainId: kit.domainId, inStockOnly: true, limit: 60 })
      .subscribe({
        next: (res) => {
          this.withoutProducts = !res.configured || !res.data?.length;
          this.buildModels(res.data || []);
        },
        error: () => (this.withoutProducts = true),
      });
  }

  private buildModels(catalog: SuppliKitCatalogProduct[]): void {
    this.models = TEMPLATE_STARTERS.map((starter) => ({
      starter,
      doc: buildStarter(starter, this.modelKit, catalog),
    }));
    if (this.picked) {
      const id = this.picked.starter.id;
      this.picked = this.models.find((model) => model.starter.id === id) || null;
    }
  }

  openModel(model: Model): void {
    this.picked = model;
    this.pickedName = `${model.starter.name}, ${new Date().toLocaleDateString('ro-RO', { day: 'numeric', month: 'long' })}`;
    this.previewMobile = false;
    this.dialogError = '';
    setTimeout(() => this.previewDialogRef?.nativeElement.showModal());
  }

  /** What is left to write before this model can be published. */
  get pickedTodo(): string[] {
    if (!this.picked) return [];
    const { doc, starter } = this.picked;
    return checkEmail({ doc, subject: starter.subject, preheader: starter.preheader, live: null })
      .filter((check) => check.level === 'error')
      .map((check) => check.text.replace(/^De completat: \[completeaz[ăa]: (.*)\]$/, 'De completat: $1'));
  }

  createFromModel(): void {
    const name = this.pickedName.trim();
    if (!this.picked || !name || this.creating) return;
    const { starter } = this.picked;
    const kit = this.modelKit;
    const doc: StudioDocument = JSON.parse(JSON.stringify(this.picked.doc));
    this.creating = true;
    this.dialogError = '';
    this.templatesService
      .create({
        name,
        domainId: Number(kit.domainId),
        subject: starter.subject,
        preheader: starter.preheader,
        builderProject: doc as unknown as Record<string, unknown>,
        mjmlSource: compileStudioDocumentToMjml(doc, kit, {
          title: starter.subject,
          preheader: starter.preheader,
        }).trim(),
      })
      .subscribe({
        next: (template) => {
          this.creating = false;
          this.close('preview');
          void this.router.navigate(['/marketing/templates', template.id, 'edit']);
        },
        error: () => {
          this.creating = false;
          this.dialogError = 'Emailul nu a putut fi creat. Încearcă din nou.';
        },
      });
  }

  // ---- Copy to another store ----

  openClone(template: MarketingTemplate): void {
    this.cloneSource = template;
    const other =
      this.brandKits.find((kit) => Number(kit.domainId) !== Number(template.domainId || 1)) ||
      this.brandKits[0];
    this.setCloneTarget(other.domainId);
    this.dialogError = '';
    this.cloneDialogRef?.nativeElement.showModal();
  }

  setCloneTarget(domainId: number): void {
    this.cloneTargetDomainId = Number(domainId);
    const baseName = (this.cloneSource?.name || '').split(' — ')[0].trim();
    this.cloneName = `${baseName} — ${this.kitFor(domainId).shopName}`.slice(0, 180);
  }

  confirmClone(): void {
    if (!this.cloneSource || this.cloning) return;
    this.cloning = true;
    this.dialogError = '';
    this.templatesService
      .cloneToStore(this.cloneSource.id, this.cloneTargetDomainId, this.cloneName)
      .subscribe({
        next: (cloned) => {
          this.cloning = false;
          this.close('clone');
          void this.router.navigate(['/marketing/templates', cloned.id, 'edit']);
        },
        error: () => {
          this.cloning = false;
          this.dialogError = 'Copia nu a putut fi făcută. Încearcă din nou.';
        },
      });
  }

  close(name: 'preview' | 'clone'): void {
    (name === 'preview' ? this.previewDialogRef : this.cloneDialogRef)?.nativeElement.close();
  }

  onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) (event.currentTarget as HTMLDialogElement).close();
  }
}
