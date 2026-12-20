import { CommonModule } from '@angular/common';
import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, Subscription } from 'rxjs';
import { AuthService } from '../../../auth/services/auth.service';
import {
  CompileResult,
  MarketingAsset,
  MarketingTemplate,
  MarketingTemplatesService,
  MarketingTestSend,
  MergeTagDefinition,
  StoreBrandKit,
  SuppliKitCatalogProduct,
} from '../../../services/marketing-templates.service';
import { checkEmail, EmailCheck } from './email-checks';
import { BlockAction, EmailCanvasComponent } from './email-canvas.component';
import { EmojiPickerDialogComponent } from './emoji-picker-dialog.component';
import { InboxEnvelopeComponent } from './inbox-envelope.component';
import {
  buildCanonicalStoreProductUrl,
  catalogProductToStudioItem,
  compileStudioDocumentToMjml,
  createBlockOfType,
  createStarterStudioDocument,
  DEFAULT_BRAND_KITS,
  formatPriceRon,
  isReduced,
  isStudioDocument,
  nextBlockId,
  slugifyUtm,
  StudioBlock,
  StudioBlockType,
  StudioDocument,
  StudioHeroBlock,
  StudioProductItem,
  StudioProductsBlock,
  StudioTextBlock,
  withFixedEnds,
} from './studio-compiler.model';

type DialogName = 'products' | 'assets' | 'clone' | 'test' | 'publish' | 'add' | 'confirm';

@Component({
  selector: 'app-template-editor',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    EmailCanvasComponent,
    InboxEnvelopeComponent,
    EmojiPickerDialogComponent,
  ],
  templateUrl: './template-editor.component.html',
  styleUrl: './template-editor.component.scss',
})
export class TemplateEditorComponent implements OnInit, OnDestroy {
  @ViewChild('inboxEnvelope') inboxEnvelopeRef?: InboxEnvelopeComponent;
  @ViewChild('emojiDialog') emojiDialogRef?: EmojiPickerDialogComponent;
  @ViewChild('productDialog') private productDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('assetDialog') private assetDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('cloneDialog') private cloneDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('testDialog') private testDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('publishDialog') private publishDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('addDialog') private addDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('confirmDialog') private confirmDialogRef?: ElementRef<HTMLDialogElement>;

  readonly blockPalette: ReadonlyArray<{ type: StudioBlockType; label: string; hint: string }> = [
    { type: 'hero', label: 'Fotografie și titlu', hint: 'O imagine mare, un titlu și un buton' },
    { type: 'text', label: 'Text', hint: 'Câteva rânduri, cu sau fără o fotografie alături' },
    { type: 'products', label: 'Produse', hint: 'Din magazin, cu preț și stoc la zi' },
    { type: 'coupon', label: 'Voucher', hint: 'Un cod creat deja în magazin' },
    { type: 'urgency', label: 'Anunț important', hint: 'Un termen sau o informație de livrare' },
    { type: 'categories', label: 'Categorii', hint: 'Linkuri spre rafturile magazinului' },
    { type: 'benefits', label: 'Avantaje', hint: 'Trei motive să cumpere de la voi' },
    { type: 'spacer', label: 'Spațiu sau linie', hint: 'Desparte două secțiuni' },
  ];
  readonly badgeIdeas = ['Cel mai vândut', 'Model nou', 'Ultimele bucăți'];

  template: MarketingTemplate | null = null;
  studioDoc: StudioDocument | null = null;
  rawMjmlDraft = '';
  brandKits: StoreBrandKit[] = [...DEFAULT_BRAND_KITS];

  view: 'edit' | 'preview' | 'code' = 'edit';
  mobile = false;
  panel: 'block' | 'email' = 'block';
  /** Small screens show one column at a time. */
  pane: 'outline' | 'stage' | 'panel' = 'stage';
  selectedBlockId: string | null = null;
  editingProductSku: string | null = null;

  emojiTargetLabel = 'Subiect';
  private emojiTarget:
    | { kind: 'subject' | 'preheader' }
    | { kind: 'block'; block: object; field: string } = { kind: 'subject' };

  undoStack: string[] = [];
  redoStack: string[] = [];
  private historyTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCommittedSnapshot = '';
  dragBlockIdx: number | null = null;
  dragOverBlockIdx: number | null = null;
  private addAfterIndex = 0;

  loading = true;
  compiling = false;
  publishing = false;
  cloning = false;
  dirty = false;
  saveState: 'saved' | 'saving' | 'failed' | 'conflict' = 'saved';
  savedAt: Date | null = null;

  previewHtml: SafeHtml = '';
  previewSubject = '';
  previewPreheader = '';
  htmlBytes = 0;

  errorMessage = '';
  /** Shown inside whichever dialog is open, never behind it. */
  dialogError = '';

  mergeTags: MergeTagDefinition[] = [];

  checks: EmailCheck[] = [];
  checking = false;
  publishedVersion: number | null = null;

  confirmation = { title: '', text: '', yes: '' };
  private onConfirm: () => void = () => undefined;

  activeProductsBlockId: string | null = null;
  productQuery = '';
  productInStockOnly = true;
  catalogLoading = false;
  catalogConfigured = true;
  catalogProducts: SuppliKitCatalogProduct[] = [];
  private live: Map<string, SuppliKitCatalogProduct> | null = null;

  assetTargetBlockId: string | null = null;
  assets: MarketingAsset[] = [];
  assetsLoading = false;
  assetCreating = false;
  assetUploading = false;
  assetName = '';
  assetUrl = '';

  cloneTargetDomainId = 2;
  cloneName = '';

  testRecipient = '';
  testSending = false;
  testSendResult: MarketingTestSend | null = null;

  private routeSub?: Subscription;
  private searchSub?: Subscription;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  private productSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<boolean> | null = null;
  private changeSequence = 0;

  readonly labelOf = (block: StudioBlock): string => this.blockTypeLabel(block.type);
  readonly stockOf = (sku: string): number | null => this.live?.get(sku)?.stock ?? null;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly templatesService: MarketingTemplatesService,
    private readonly authService: AuthService,
    private readonly sanitizer: DomSanitizer,
  ) {}

  ngOnInit(): void {
    this.templatesService.listBrandKits().subscribe({
      next: (kits) => {
        if (kits?.length) this.brandKits = kits;
      },
      error: () => undefined,
    });
    this.templatesService.mergeTags().subscribe({
      next: (tags) => (this.mergeTags = tags),
      error: () => undefined,
    });
    this.routeSub = this.route.paramMap.subscribe((params) => {
      const id = Number(params.get('id'));
      if (!Number.isFinite(id) || id < 1) {
        this.errorMessage = 'Acest șablon nu există.';
        this.loading = false;
        return;
      }
      this.loadTemplate(id);
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.searchSub?.unsubscribe();
    for (const timer of [this.autosaveTimer, this.productSearchTimer, this.historyTimer]) {
      if (timer) clearTimeout(timer);
    }
  }

  /** Route guard: the last change is saved before the page is left. */
  async canLeave(): Promise<boolean> {
    if (await this.flush()) return true;
    return window.confirm('Ultimele modificări nu s-au salvat. Pleci fără ele?');
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.dirty && !this.saving) return;
    void this.flush();
    event.preventDefault();
  }

  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return;
    const target = event.target as HTMLElement | null;
    if (target?.isContentEditable || target?.closest('input, textarea, select, dialog')) return;
    event.preventDefault();
    if (event.shiftKey) this.redo();
    else this.undo();
  }

  get currentBrandKit(): StoreBrandKit {
    const domainId = Number(this.studioDoc?.domainId || this.template?.domainId || 1);
    return this.brandKits.find((kit) => Number(kit.domainId) === domainId) || this.brandKits[0];
  }

  get selectedBlock(): StudioBlock | null {
    return this.studioDoc?.blocks.find((b) => b.id === this.selectedBlockId) || null;
  }

  get activeProductsBlock(): StudioProductsBlock | null {
    const found = this.studioDoc?.blocks.find((b) => b.id === this.activeProductsBlockId);
    return found?.type === 'products' ? found : null;
  }

  get errors(): EmailCheck[] {
    return this.checks.filter((check) => check.level === 'error');
  }

  get warnings(): EmailCheck[] {
    return this.checks.filter((check) => check.level === 'warning');
  }

  get hasStalePrices(): boolean {
    return this.checks.some((check) => check.stalePrice);
  }

  formatRon(price: number): string {
    return formatPriceRon(price);
  }

  reduced(product: { salePrice: number | null; regularPrice: number }): boolean {
    return isReduced(product);
  }

  isFixed(type: StudioBlockType): boolean {
    return type === 'header' || type === 'footer';
  }

  blockTypeLabel(type: StudioBlockType): string {
    if (type === 'header') return 'Antet';
    if (type === 'footer') return 'Subsol și dezabonare';
    return this.blockPalette.find((item) => item.type === type)?.label || type;
  }

  /** The words that tell two blocks of the same type apart in the outline. */
  blockSummary(block: StudioBlock): string {
    switch (block.type) {
      case 'hero':
      case 'urgency':
      case 'coupon':
        return block.headline;
      case 'text':
        return block.heading || block.body;
      case 'products':
        return block.items.length === 1 ? '1 produs' : `${block.items.length} produse`;
      case 'categories':
        return block.items.map((tile) => tile.label).join(', ');
      default:
        return '';
    }
  }

  // ---- Emoji ----

  openEmojiForEnvelope(field: 'subject' | 'preheader'): void {
    this.emojiTarget = { kind: field };
    this.emojiTargetLabel = field === 'subject' ? 'Subiect' : 'Text de lângă subiect';
    this.emojiDialogRef?.open();
  }

  openEmojiForBlock(block: object, field: string, label: string): void {
    this.emojiTarget = { kind: 'block', block, field };
    this.emojiTargetLabel = label;
    this.emojiDialogRef?.open();
  }

  onEmojiSelected(emoji: string): void {
    const target = this.emojiTarget;
    if (target.kind !== 'block') this.inboxEnvelopeRef?.insertAtCursor(target.kind, emoji);
    else this.appendTo(target.block, target.field, emoji);
  }

  appendTo(block: object, field: string, snippet: string): void {
    const values = block as Record<string, unknown>;
    const current = String(values[field] || '').trimEnd();
    values[field] = current ? `${current} ${snippet}` : snippet;
    this.markDirty();
  }

  setField(target: object, field: string, value: unknown): void {
    (target as Record<string, unknown>)[field] = value;
    this.markDirty();
  }

  onEnvelopeChange(field: 'subject' | 'preheader', next: string): void {
    if (!this.template) return;
    this.template[field] = next;
    this.markDirty();
  }

  // ---- Undo ----

  undo(): void {
    this.commitHistory();
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.redoStack.push(this.snapshot());
    this.restore(previous);
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.snapshot());
    this.restore(next);
  }

  private snapshot(): string {
    return JSON.stringify({
      name: this.template?.name || '',
      subject: this.template?.subject || '',
      preheader: this.template?.preheader || '',
      domainId: this.template?.domainId ?? null,
      studioDoc: this.studioDoc,
      raw: this.studioDoc ? null : this.rawMjmlDraft,
    });
  }

  private commitHistory(): void {
    if (this.historyTimer) clearTimeout(this.historyTimer);
    this.historyTimer = null;
    const now = this.snapshot();
    if (now === this.lastCommittedSnapshot) return;
    if (this.lastCommittedSnapshot) {
      this.undoStack.push(this.lastCommittedSnapshot);
      if (this.undoStack.length > 30) this.undoStack.shift();
    }
    this.redoStack = [];
    this.lastCommittedSnapshot = now;
  }

  private restore(raw: string): void {
    if (!this.template) return;
    const saved = JSON.parse(raw);
    Object.assign(this.template, {
      name: saved.name,
      subject: saved.subject,
      preheader: saved.preheader,
      domainId: saved.domainId,
    });
    this.studioDoc = saved.studioDoc;
    if (saved.raw !== null) this.rawMjmlDraft = saved.raw;
    if (!this.studioDoc) this.view = 'code';
    else if (this.view === 'code') this.view = 'edit';
    this.lastCommittedSnapshot = raw;
    this.touch();
  }

  // ---- Load ----

  private loadTemplate(id: number): void {
    this.loading = true;
    this.errorMessage = '';
    this.templatesService.get(id).subscribe({
      next: (template) => {
        this.template = template;
        this.live = null;
        if (isStudioDocument(template.builderProject)) {
          const doc: StudioDocument = JSON.parse(JSON.stringify(template.builderProject));
          this.studioDoc = withFixedEnds(doc, this.currentBrandKit);
          this.selectedBlockId = this.studioDoc.blocks[1]?.id || null;
          this.panel = 'block';
          this.view = 'edit';
        } else {
          this.studioDoc = null;
          this.selectedBlockId = null;
          this.panel = 'email';
          this.view = 'code';
        }
        this.rawMjmlDraft = template.mjmlSource || '';
        this.htmlBytes = template.compiledHtml ? new Blob([template.compiledHtml]).size : 0;
        this.dirty = false;
        this.saveState = 'saved';
        this.savedAt = null;
        this.undoStack = [];
        this.redoStack = [];
        this.lastCommittedSnapshot = this.snapshot();
        this.loading = false;
        void this.refreshLive();
      },
      error: () => {
        this.errorMessage = 'Șablonul nu a putut fi încărcat. Reîncarcă pagina.';
        this.loading = false;
      },
    });
  }

  // ---- Views ----

  setView(next: 'edit' | 'preview' | 'code'): void {
    if (next === 'edit' && !this.studioDoc) next = 'code';
    if (next === 'code') this.syncMjml();
    this.view = next;
    this.pane = 'stage';
    if (next === 'preview') void this.loadPreview();
  }

  private async loadPreview(): Promise<CompileResult | null> {
    if (!this.template) return null;
    this.compiling = true;
    this.errorMessage = '';
    try {
      const result = await firstValueFrom(
        this.templatesService.compile(
          this.template.id,
          this.getMjmlSource(),
          this.template.subject,
          this.template.preheader,
        ),
      );
      // Safe to trust: the iframe has an empty sandbox, so nothing in it can run.
      this.previewHtml = this.sanitizer.bypassSecurityTrustHtml(result.html);
      this.previewSubject = result.renderedSubject;
      this.previewPreheader = result.renderedPreheader;
      if (result.htmlBytes) this.htmlBytes = result.htmlBytes;
      return result;
    } catch (error) {
      this.errorMessage = this.apiError(error, 'Previzualizarea nu a putut fi generată.');
      return null;
    } finally {
      this.compiling = false;
    }
  }

  askCodeOnly(): void {
    this.ask(
      'Modifici codul direct?',
      'Emailul nu se va mai putea edita pe blocuri. Poți reveni cu „Anulează”, cât timp rămâi în pagină.',
      'Modific codul',
      () => {
        this.syncMjml();
        this.commitHistory();
        this.studioDoc = null;
        this.selectedBlockId = null;
        this.panel = 'email';
        this.view = 'code';
        this.markDirty();
      },
    );
  }

  askBlocks(): void {
    this.ask(
      'Treci la editarea pe blocuri?',
      'Codul de acum este înlocuit cu un email nou, gol. Poți reveni cu „Anulează”, cât timp rămâi în pagină.',
      'Încep un email nou',
      () => {
        if (!this.template) return;
        this.commitHistory();
        this.studioDoc = createStarterStudioDocument(this.currentBrandKit, this.template.name);
        this.selectedBlockId = this.studioDoc.blocks[1].id;
        this.panel = 'block';
        this.view = 'edit';
        this.markDirty();
      },
    );
  }

  private ask(title: string, text: string, yes: string, onConfirm: () => void): void {
    this.confirmation = { title, text, yes };
    this.onConfirm = onConfirm;
    this.open('confirm');
  }

  confirmYes(): void {
    this.close('confirm');
    this.onConfirm();
  }

  // ---- Store and colours ----

  onStoreBrandChange(newDomainId: number): void {
    if (!this.template) return;
    const prevKit = this.currentBrandKit;
    const nextKit = this.brandKits.find((k) => Number(k.domainId) === Number(newDomainId));
    if (!nextKit || nextKit === prevKit) return;
    this.template.domainId = nextKit.domainId;
    this.live = null;

    const doc = this.studioDoc;
    if (doc) {
      doc.domainId = nextKit.domainId;
      doc.shopDomain = nextKit.shopDomain;
      this.setKitColors(nextKit);
      const move = (url: string) => (!url || url.includes(prevKit.shopDomain) ? nextKit.shopUrl : url);
      for (const block of doc.blocks) {
        if (block.type === 'header') {
          block.logoUrl = nextKit.logoUrl;
          block.logoAlt = nextKit.logoAlt;
          block.logoWidthPx = nextKit.logoWidthPx;
          block.shopUrl = nextKit.shopUrl;
          if (!block.announcementText || block.announcementText === prevKit.announcementText) {
            block.announcementText = nextKit.announcementText;
          }
        } else if (block.type === 'hero' || block.type === 'text' || block.type === 'coupon') {
          block.ctaUrl = move(block.ctaUrl);
        } else if (block.type === 'benefits') {
          block.items = [
            { ...nextKit.benefits[0] },
            { ...nextKit.benefits[1] },
            { ...nextKit.benefits[2] },
          ];
        } else if (block.type === 'footer') {
          block.tagline = nextKit.footerTagline;
          block.contactLine = `Întrebări sau comenzi? Scrie-ne la {{support_email}} sau sună la ${nextKit.supportPhone}.`;
        } else if (block.type === 'categories') {
          for (const tile of block.items) tile.url = move(tile.url);
        } else if (block.type === 'products') {
          for (const item of block.items) {
            item.productUrl = buildCanonicalStoreProductUrl(nextKit, item.slug, item.sku);
          }
        }
      }
    }
    this.markDirty();
    void this.refreshLive().then(() => this.updateFromShop(true));
  }

  resetBrandColors(): void {
    this.setKitColors(this.currentBrandKit);
    this.markDirty();
  }

  private setKitColors(kit: StoreBrandKit): void {
    if (!this.studioDoc) return;
    this.studioDoc.theme = {
      primaryColor: kit.primaryColor,
      accentColor: kit.accentColor,
      canvasBg: kit.canvasBg,
      textColor: kit.textColor,
      headingFont: this.studioDoc.theme.headingFont,
    };
  }

  // ---- Blocks ----

  selectBlock(blockId: string, reveal = false): void {
    this.selectedBlockId = blockId;
    this.panel = 'block';
    if (reveal) {
      if (this.view !== 'edit') this.view = 'edit';
      this.pane = 'stage';
      setTimeout(() =>
        document.getElementById(`canvas-${blockId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
      );
    }
  }

  onBlockAction(index: number, action: BlockAction): void {
    const blocks = this.studioDoc?.blocks;
    if (!blocks) return;
    if (action === 'add') {
      this.openAdd(index);
      return;
    }
    if (this.isFixed(blocks[index].type)) return;
    if (action === 'up') this.moveTo(index, index - 1);
    if (action === 'down') this.moveTo(index, index + 1);
    if (action === 'duplicate') {
      const copy: StudioBlock = JSON.parse(JSON.stringify(blocks[index]));
      copy.id = nextBlockId(copy.type);
      blocks.splice(index + 1, 0, copy);
      this.selectBlock(copy.id, true);
      this.markDirty();
    }
    if (action === 'remove') {
      blocks.splice(index, 1);
      this.selectedBlockId = blocks[Math.min(index, blocks.length - 1)]?.id || null;
      this.markDirty();
    }
  }

  /** The header stays first and the footer last, whatever the author drags. */
  private moveTo(from: number, to: number): void {
    const blocks = this.studioDoc?.blocks;
    if (!blocks || this.isFixed(blocks[from].type)) return;
    const target = Math.max(1, Math.min(blocks.length - 2, to));
    if (target === from) return;
    const [moved] = blocks.splice(from, 1);
    blocks.splice(target, 0, moved);
    this.selectedBlockId = moved.id;
    this.markDirty();
  }

  onBlockDragStart(index: number, event: DragEvent): void {
    this.dragBlockIdx = index;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(index));
    }
  }

  onBlockDragOver(index: number, event: DragEvent): void {
    if (this.dragBlockIdx === null) return;
    event.preventDefault();
    this.dragOverBlockIdx = index;
  }

  onBlockDrop(index: number, event: DragEvent): void {
    event.preventDefault();
    if (this.dragBlockIdx !== null) this.moveTo(this.dragBlockIdx, index);
    this.onBlockDragEnd();
  }

  onBlockDragEnd(): void {
    this.dragBlockIdx = null;
    this.dragOverBlockIdx = null;
  }

  openAdd(afterIndex: number): void {
    const last = (this.studioDoc?.blocks.length || 1) - 1;
    this.addAfterIndex = Math.min(afterIndex, last - 1);
    this.open('add');
  }

  openAddAfterSelected(): void {
    const index = this.studioDoc?.blocks.findIndex((b) => b.id === this.selectedBlockId) ?? -1;
    this.openAdd(index < 0 ? Number.MAX_SAFE_INTEGER : index);
  }

  addBlock(type: StudioBlockType): void {
    if (!this.studioDoc) return;
    this.close('add');
    const block = createBlockOfType(type, this.currentBrandKit);
    this.studioDoc.blocks.splice(this.addAfterIndex + 1, 0, block);
    this.selectBlock(block.id, true);
    this.markDirty();
    if (type === 'products') this.openProductPicker(block.id);
  }

  addTile(block: Extract<StudioBlock, { type: 'categories' }>): void {
    block.items.push({ label: '', subtitle: '', url: this.currentBrandKit.shopUrl });
    this.markDirty();
  }

  // ---- Products ----

  openProductPicker(blockId: string): void {
    this.activeProductsBlockId = blockId;
    this.selectedBlockId = blockId;
    this.open('products');
    this.searchCatalog();
  }

  onProductSearchInput(): void {
    if (this.productSearchTimer) clearTimeout(this.productSearchTimer);
    this.productSearchTimer = setTimeout(() => this.searchCatalog(), 260);
  }

  searchCatalog(): void {
    this.catalogLoading = true;
    this.dialogError = '';
    this.searchSub?.unsubscribe();
    this.searchSub = this.templatesService
      .searchCatalogProducts({
        q: this.productQuery,
        domainId: this.currentBrandKit.domainId,
        inStockOnly: this.productInStockOnly,
        limit: 24,
      })
      .subscribe({
        next: (res) => {
          this.catalogConfigured = res.configured;
          this.catalogProducts = res.data || [];
          this.catalogLoading = false;
        },
        error: () => {
          this.catalogLoading = false;
          this.catalogProducts = [];
          this.dialogError = 'Produsele nu au putut fi încărcate. Încearcă din nou.';
        },
      });
  }

  isProductInActiveBlock(sku: string): boolean {
    return Boolean(this.activeProductsBlock?.items.some((item) => item.sku === sku));
  }

  toggleProductInBlock(product: SuppliKitCatalogProduct): void {
    const block = this.activeProductsBlock;
    if (!block) return;
    const index = block.items.findIndex((item) => item.sku === product.sku);
    if (index >= 0) block.items.splice(index, 1);
    else if (product.inStock && product.stock > 0) block.items.push(catalogProductToStudioItem(product));
    else return;
    this.live?.set(product.sku, product);
    this.markDirty();
  }

  moveProduct(block: StudioProductsBlock, index: number, delta: -1 | 1): void {
    const target = index + delta;
    if (target < 0 || target >= block.items.length) return;
    const [item] = block.items.splice(index, 1);
    block.items.splice(target, 0, item);
    this.markDirty();
  }

  removeProduct(block: StudioProductsBlock, index: number): void {
    block.items.splice(index, 1);
    this.markDirty();
  }

  setBadge(product: StudioProductItem, badge: string): void {
    product.customBadge = product.customBadge === badge ? '' : badge;
    this.markDirty();
  }

  private get skus(): string[] {
    const all = (this.studioDoc?.blocks || []).flatMap((b) =>
      b.type === 'products' ? b.items.map((item) => item.sku) : [],
    );
    return [...new Set(all.filter(Boolean))];
  }

  /** Reads today's price and stock for the products in the email; null when the shop does not answer. */
  private async refreshLive(): Promise<void> {
    const skus = this.skus;
    if (!skus.length) {
      this.live = new Map();
      return;
    }
    try {
      const res = await firstValueFrom(
        this.templatesService.searchCatalogProducts({
          domainId: this.currentBrandKit.domainId,
          skus,
          inStockOnly: false,
          limit: Math.max(24, skus.length),
        }),
      );
      this.live = res.configured ? new Map((res.data || []).map((p) => [p.sku, p])) : null;
    } catch {
      this.live = null;
    }
  }

  /** Copies the shop's current prices into the email, and titles and links when the store changed. */
  updateFromShop(withTitles = false): void {
    let changed = false;
    for (const block of this.studioDoc?.blocks || []) {
      if (block.type !== 'products') continue;
      for (const item of block.items) {
        const now = this.live?.get(item.sku);
        if (!now) continue;
        changed = true;
        item.regularPrice = now.regularPrice;
        item.salePrice = now.salePrice;
        item.discountPercent = now.discountPercent;
        item.stock = now.stock;
        if (withTitles) Object.assign(item, { title: now.title, slug: now.slug, productUrl: now.productUrl });
      }
    }
    if (changed) this.markDirty();
    this.runChecks();
  }

  // ---- Pictures ----

  openAssets(targetBlockId: string): void {
    this.assetTargetBlockId = targetBlockId;
    this.open('assets');
    this.assetsLoading = true;
    this.templatesService.listAssets().subscribe({
      next: (assets) => {
        this.assets = assets;
        this.assetsLoading = false;
      },
      error: () => {
        this.assetsLoading = false;
        this.dialogError = 'Imaginile nu au putut fi încărcate. Încearcă din nou.';
      },
    });
  }

  onImageFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.dialogError = '';
    if (file.size > 5 * 1024 * 1024) {
      this.dialogError = 'Imaginea are peste 5 MB. Alege una mai mică.';
      return;
    }
    const failed = (error?: unknown) => {
      this.assetUploading = false;
      this.dialogError = this.apiError(error, 'Imaginea nu a putut fi încărcată. Încearcă din nou.');
    };
    this.assetUploading = true;
    const reader = new FileReader();
    reader.onerror = () => failed();
    reader.onload = () => {
      const name = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 120) || 'Imagine';
      this.templatesService.uploadAsset({ name, dataUrl: String(reader.result || '') }).subscribe({
        next: (asset) => {
          this.assetUploading = false;
          this.useAsset(asset);
        },
        error: failed,
      });
    };
    reader.readAsDataURL(file);
  }

  createAsset(): void {
    if (!this.assetName.trim() || !this.assetUrl.trim() || this.assetCreating) return;
    this.assetCreating = true;
    this.dialogError = '';
    this.templatesService
      .createAsset({ name: this.assetName.trim(), url: this.assetUrl.trim() })
      .subscribe({
        next: (asset) => {
          this.assetCreating = false;
          this.assetName = '';
          this.assetUrl = '';
          this.useAsset(asset);
        },
        error: (error) => {
          this.assetCreating = false;
          this.dialogError = this.apiError(error, 'Imaginea nu a putut fi adăugată.');
        },
      });
  }

  removePhoto(block: StudioHeroBlock | StudioTextBlock): void {
    block.imageUrl = '';
    block.imageAlt = '';
    if (block.type === 'text') delete block.imageSide;
    this.markDirty();
  }

  useAsset(asset: MarketingAsset): void {
    const block = this.studioDoc?.blocks.find((b) => b.id === this.assetTargetBlockId);
    // A file name is not a description: leave it empty so the author is asked for one.
    const alt = asset.altText && asset.altText !== asset.name ? asset.altText : '';
    if (block?.type === 'hero' || block?.type === 'text') {
      block.imageUrl = asset.url;
      block.imageAlt = alt;
      if (block.type === 'text') block.imageSide ||= 'left';
    } else if (block?.type === 'header') {
      block.logoUrl = asset.url;
      block.logoAlt = alt || this.currentBrandKit.shopName;
    }
    this.close('assets');
    this.markDirty();
  }

  // ---- Save ----

  markDirty(): void {
    this.touch();
    if (this.historyTimer) clearTimeout(this.historyTimer);
    this.historyTimer = setTimeout(() => this.commitHistory(), 400);
  }

  private touch(): void {
    if (this.studioDoc && this.template && !this.studioDoc.utmCampaign) {
      this.studioDoc.utmCampaign = slugifyUtm(this.template.name);
    }
    this.dirty = true;
    this.changeSequence += 1;
    if (this.saveState === 'conflict') return;
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => void this.save(), 900);
  }

  /** Saves what is pending and answers whether everything reached the server. */
  async flush(): Promise<boolean> {
    if (this.saving) await this.saving;
    while (this.dirty) {
      if (!(await this.save())) return false;
    }
    return true;
  }

  save(): Promise<boolean> {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = null;
    if (this.saving) return this.saving.then(() => (this.dirty ? this.save() : true));
    if (!this.template || this.saveState === 'conflict') return Promise.resolve(false);
    this.saving = this.sendSave(this.template).finally(() => (this.saving = null));
    return this.saving;
  }

  private async sendSave(template: MarketingTemplate): Promise<boolean> {
    const sequence = this.changeSequence;
    const mjmlSource = this.getMjmlSource();
    this.saveState = 'saving';
    try {
      const updated = await firstValueFrom(
        this.templatesService.update(template.id, {
          revision: template.revision,
          domainId: Number(this.studioDoc?.domainId ?? template.domainId ?? 1),
          // The server requires a name; an emptied field keeps the last one until it is filled in.
          name: template.name.trim() || undefined,
          subject: template.subject,
          preheader: template.preheader,
          // null: the template is code only, so old blocks must not come back on reload.
          builderProject: this.studioDoc
            ? (this.studioDoc as unknown as Record<string, unknown>)
            : isStudioDocument(template.builderProject)
              ? null
              : undefined,
          mjmlSource,
        }),
      );
      // Only what the server decides: anything typed meanwhile stays on the page.
      template.revision = updated.revision;
      template.updatedAt = updated.updatedAt;
      template.mjmlSource = mjmlSource;
      template.builderProject = updated.builderProject;
      if (updated.compiledHtml) this.htmlBytes = new Blob([updated.compiledHtml]).size;
      this.dirty = sequence !== this.changeSequence;
      this.saveState = 'saved';
      this.savedAt = new Date();
      this.errorMessage = '';
      if (this.dirty && !this.autosaveTimer) {
        this.autosaveTimer = setTimeout(() => void this.save(), 900);
      }
      return true;
    } catch (error) {
      if ((error as { status?: number })?.status === 409) {
        this.saveState = 'conflict';
        this.errorMessage =
          'Șablonul a fost modificat în altă fereastră. Copiază ce ai scris aici și reîncarcă pagina.';
      } else {
        this.saveState = 'failed';
        this.errorMessage = this.apiError(error, 'Modificările nu s-au salvat. Verifică internetul.');
      }
      return false;
    }
  }

  private syncMjml(): void {
    if (!this.studioDoc) return;
    this.rawMjmlDraft = compileStudioDocumentToMjml(this.studioDoc, this.currentBrandKit, {
      title: this.template?.subject || this.template?.name,
      preheader: this.template?.preheader,
    });
  }

  private getMjmlSource(): string {
    this.syncMjml();
    return this.rawMjmlDraft.trim();
  }

  /** The server keeps what the last save compiled, so an older layout is saved again before it is used. */
  private async saveCurrentLayout(): Promise<boolean> {
    if (this.template && this.getMjmlSource() !== this.template.mjmlSource.trim()) this.touch();
    return this.flush();
  }

  // ---- Publish ----

  async openPublish(): Promise<void> {
    if (!this.template) return;
    this.publishedVersion = null;
    this.checks = [];
    this.checking = true;
    this.open('publish');
    await Promise.all([this.refreshLive(), this.loadPreview().then((r) => this.readServerIssues(r))]);
    this.runChecks();
    this.checking = false;
  }

  private serverChecks: EmailCheck[] = [];

  private readServerIssues(result: CompileResult | null): void {
    if (!result) {
      this.serverChecks = [{ level: 'error', text: 'Emailul nu a putut fi generat. ' + this.errorMessage, blockId: null }];
      return;
    }
    // Subject, preheader and size are checked here already; these two only the server knows.
    this.serverChecks = result.validation.issues
      .filter((issue) => ['unknown_merge_tag', 'unsubscribe_link_required', 'content_required'].includes(issue.code))
      .map((issue) => ({
        level: 'error' as const,
        blockId: null,
        text:
          issue.code === 'unknown_merge_tag'
            ? `Câmpul ${issue.token} nu există. Verifică-l sau șterge-l.`
            : issue.code === 'content_required'
              ? 'Emailul este gol.'
              : 'Lipsește linkul de dezabonare ({{unsubscribe_url}}).',
      }));
  }

  private runChecks(): void {
    if (!this.template) return;
    this.checks = [
      ...this.serverChecks,
      ...checkEmail({
        doc: this.studioDoc,
        subject: this.template.subject || '',
        preheader: this.template.preheader || '',
        htmlBytes: this.htmlBytes,
        live: this.live,
      }),
    ];
  }

  goToCheck(check: EmailCheck): void {
    this.close('publish');
    if (check.blockId) {
      this.selectBlock(check.blockId, true);
    } else {
      this.panel = 'email';
      this.pane = this.studioDoc || this.view !== 'code' ? 'panel' : 'stage';
    }
  }

  async publish(): Promise<void> {
    if (!this.template || this.publishing || this.checking || this.errors.length) return;
    this.publishing = true;
    this.dialogError = '';
    try {
      if (!(await this.saveCurrentLayout())) {
        this.dialogError = this.errorMessage || 'Modificările nu s-au salvat, deci nu am publicat.';
        return;
      }
      const version = await firstValueFrom(this.templatesService.publish(this.template.id));
      this.template.currentVersion = version.version;
      this.template.status = 'active';
      this.publishedVersion = version.version;
    } catch (error) {
      this.dialogError = this.apiError(error, 'Publicarea nu a reușit. Încearcă din nou.');
    } finally {
      this.publishing = false;
    }
  }

  // ---- Copy to another store ----

  openClone(): void {
    if (!this.template) return;
    const currentId = this.currentBrandKit.domainId;
    const other = this.brandKits.find((k) => k.domainId !== currentId) || this.brandKits[0];
    this.setCloneTarget(other.domainId);
    this.open('clone');
  }

  setCloneTarget(domainId: number): void {
    this.cloneTargetDomainId = Number(domainId);
    const kit = this.brandKits.find((k) => Number(k.domainId) === this.cloneTargetDomainId);
    const baseName = (this.template?.name || '').split(' — ')[0].trim();
    this.cloneName = `${baseName} — ${kit?.shopName || ''}`.slice(0, 180);
  }

  async confirmClone(): Promise<void> {
    if (!this.template || this.cloning) return;
    this.cloning = true;
    this.dialogError = '';
    try {
      if (!(await this.flush())) {
        this.dialogError = 'Modificările nu s-au salvat, deci nu am făcut copia.';
        return;
      }
      const cloned = await firstValueFrom(
        this.templatesService.cloneToStore(this.template.id, this.cloneTargetDomainId, this.cloneName),
      );
      this.close('clone');
      void this.router.navigate(['/marketing/templates', cloned.id, 'edit']);
    } catch (error) {
      this.dialogError = this.apiError(error, 'Copia nu a putut fi făcută. Încearcă din nou.');
    } finally {
      this.cloning = false;
    }
  }

  // ---- Test email ----

  openTestSend(): void {
    this.testRecipient = this.testRecipient || this.authService.getCurrentUser()?.email || '';
    this.testSendResult = null;
    this.open('test');
  }

  async runTestSend(): Promise<void> {
    if (!this.template || !this.testRecipient.trim() || this.testSending) return;
    this.testSending = true;
    this.testSendResult = null;
    this.dialogError = '';
    try {
      if (!(await this.saveCurrentLayout())) {
        this.dialogError = this.errorMessage || 'Modificările nu s-au salvat, deci nu am trimis testul.';
        return;
      }
      this.testSendResult = await firstValueFrom(
        this.templatesService.testSend(this.template.id, this.testRecipient.trim(), true),
      );
    } catch (error) {
      this.dialogError = this.apiError(error, 'Testul nu a putut fi trimis. Încearcă din nou.');
    } finally {
      this.testSending = false;
    }
  }

  // ---- Dialogs ----

  private dialog(name: DialogName): HTMLDialogElement | undefined {
    const refs: Record<DialogName, ElementRef<HTMLDialogElement> | undefined> = {
      products: this.productDialogRef,
      assets: this.assetDialogRef,
      clone: this.cloneDialogRef,
      test: this.testDialogRef,
      publish: this.publishDialogRef,
      add: this.addDialogRef,
      confirm: this.confirmDialogRef,
    };
    return refs[name]?.nativeElement;
  }

  private open(name: DialogName): void {
    this.dialogError = '';
    const dialog = this.dialog(name);
    if (dialog && !dialog.open) dialog.showModal();
  }

  close(name: DialogName): void {
    this.dialog(name)?.close();
  }

  /** A click on the backdrop closes the dialog; a click inside it never targets the dialog itself. */
  onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) (event.currentTarget as HTMLDialogElement).close();
  }

  private apiError(error: unknown, fallback: string): string {
    const message = (error as { error?: { message?: unknown } })?.error?.message;
    if (Array.isArray(message)) return message.join(' ');
    return typeof message === 'string' ? message : fallback;
  }
}
