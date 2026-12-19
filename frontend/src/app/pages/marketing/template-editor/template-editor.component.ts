import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthService } from '../../../auth/services/auth.service';
import {
  MarketingAsset,
  MarketingTemplate,
  MarketingTemplatesService,
  MarketingTestSend,
  MergeTagDefinition,
  StoreBrandKit,
  SuppliKitCatalogProduct,
  TemplateContentValidation,
  TemplateStockCheckResult,
} from '../../../services/marketing-templates.service';
import {
  buildCanonicalStoreProductUrl,
  buildPresetStudioDocument,
  catalogProductToStudioItem,
  compileStudioDocumentToMjml,
  createBlockOfType,
  createStarterStudioDocument,
  DEFAULT_BRAND_KITS,
  formatPriceRon,
  isStudioDocument,
  nextBlockId,
  slugifyUtm,
  STUDIO_PRESETS,
  StudioBlock,
  StudioBlockType,
  StudioDocument,
  StudioPresetId,
  StudioProductItem,
  StudioProductsBlock,
} from './studio-compiler.model';
import { EmojiPickerDialogComponent } from './emoji-picker-dialog.component';
import { InboxEnvelopeComponent } from './inbox-envelope.component';

@Component({
  selector: 'app-template-editor',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    InboxEnvelopeComponent,
    EmojiPickerDialogComponent,
  ],
  templateUrl: './template-editor.component.html',
  styleUrl: './template-editor.component.scss',
})
export class TemplateEditorComponent implements OnInit, OnDestroy {
  @ViewChild('inboxEnvelope') inboxEnvelopeRef?: InboxEnvelopeComponent;
  @ViewChild('emojiDialog') emojiDialogRef?: EmojiPickerDialogComponent;
  @ViewChild('productDialog') productDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('assetDialog') assetDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('cloneDialog') cloneDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('testSendDialog') testSendDialogRef?: ElementRef<HTMLDialogElement>;

  readonly blockPalette: ReadonlyArray<{ type: StudioBlockType; label: string; hint: string }> = [
    { type: 'hero', label: '+ Hero Banner', hint: 'Imagine + titlu + buton' },
    { type: 'products', label: '+ Produse SuppliKit', hint: 'Grilă 1–3 col. cu stoc live' },
    { type: 'urgency', label: '+ Urgență & Transport', hint: 'Expirare ofertă / livrare' },
    { type: 'categories', label: '+ Categorii 2×2', hint: '4 butoane rapide magazin' },
    { type: 'coupon', label: '+ Cod Reducere', hint: 'Voucher cu cod & CTA' },
    { type: 'text', label: '+ Text & Salut', hint: 'Paragraf personalizat' },
    { type: 'benefits', label: '+ Beneficii (3 col)', hint: 'Încredere & livrare' },
    { type: 'spacer', label: '+ Spațiator / Linie', hint: 'Delimitare vizuală' },
    { type: 'header', label: '+ Antet Magazin', hint: 'Logo + bară anunț' },
    { type: 'footer', label: '+ Subsol Legal', hint: 'Contact + dezabonare' },
  ];

  readonly presets = STUDIO_PRESETS;

  template: MarketingTemplate | null = null;
  studioDoc: StudioDocument | null = null;
  rawMjmlDraft = '';
  brandKits: StoreBrandKit[] = [...DEFAULT_BRAND_KITS];

  editorView: 'studio' | 'preview' | 'mjml' = 'studio';
  viewportMode: 'desktop' | 'mobile' = 'desktop';
  darkModePreview = false;
  selectedBlockId: string | null = null;
  editingProductSku: string | null = null;

  // Emoji picker routing
  emojiTargetLabel = 'Titlu email (Subiect)';
  private emojiTarget:
    | { kind: 'subject' | 'preheader' }
    | { kind: 'block'; block: Record<string, any>; field: string } = { kind: 'subject' };

  // Undo / Redo & Drag-and-Drop
  undoStack: string[] = [];
  redoStack: string[] = [];
  private historyTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCommittedSnapshot = '';
  private isRestoringHistory = false;
  dragBlockIdx: number | null = null;
  dragOverBlockIdx: number | null = null;
  dragProdIdx: number | null = null;

  loading = true;
  saving = false;
  compiling = false;
  publishing = false;
  cloning = false;
  dirty = false;
  saveState: 'saved' | 'saving' | 'unsaved' | 'conflict' = 'saved';

  previewHtml = '';
  previewSubject = '';
  previewPreheader = '';
  htmlBytes = 0;
  gmailClippingStatus: 'safe' | 'warning' | 'clipped' = 'safe';

  message = '';
  errorMessage = '';

  mergeTags: MergeTagDefinition[] = [];
  selectedMergeTag = 'first_name';
  insertionTarget: 'subject' | 'preheader' | 'content' = 'subject';
  validation: TemplateContentValidation | null = null;

  // Live SuppliKit Product Picker & Stock Guard
  activeProductsBlockId: string | null = null;
  productQuery = '';
  productInStockOnly = true;
  catalogLoading = false;
  catalogConfigured = true;
  catalogProducts: SuppliKitCatalogProduct[] = [];
  stockCheck: TemplateStockCheckResult | null = null;
  liveStockBySku = new Map<string, SuppliKitCatalogProduct>();

  // Assets & Direct Upload
  assetTargetBlockId: string | null = null;
  assets: MarketingAsset[] = [];
  assetsLoading = false;
  assetCreating = false;
  assetUploading = false;
  assetName = '';
  assetUrl = '';
  assetAltText = '';

  // Cross-store clone
  cloneTargetDomainId = 2;
  cloneName = '';

  // Test send
  testRecipient = '';
  testSending = false;
  testSendHistory: MarketingTestSend[] = [];
  testSendResult: MarketingTestSend | null = null;

  private routeSub?: Subscription;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  private productSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private previewRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private previewQueued = false;
  private changeSequence = 0;
  private autosaveQueued = false;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly templatesService: MarketingTemplatesService,
    private readonly authService: AuthService,
  ) {}

  ngOnInit(): void {
    this.templatesService.listBrandKits().subscribe({
      next: (kits) => {
        if (kits?.length) this.brandKits = kits;
      },
    });

    this.templatesService.mergeTags().subscribe({
      next: (tags) => {
        this.mergeTags = tags;
        if (!tags.some((tag) => tag.key === this.selectedMergeTag)) {
          this.selectedMergeTag = tags[0]?.key || '';
        }
      },
    });

    this.routeSub = this.route.paramMap.subscribe((params) => {
      const id = Number(params.get('id'));
      if (!Number.isFinite(id) || id < 1) {
        this.errorMessage = 'ID template invalid.';
        this.loading = false;
        return;
      }
      this.loadTemplate(id);
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    if (this.productSearchTimer) clearTimeout(this.productSearchTimer);
    if (this.previewRefreshTimer) clearTimeout(this.previewRefreshTimer);
    if (this.historyTimer) clearTimeout(this.historyTimer);
  }

  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    const isMod = event.metaKey || event.ctrlKey;
    if (!isMod || event.key.toLowerCase() !== 'z') return;
    const tag = (event.target as HTMLElement | null)?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    event.preventDefault();
    if (event.shiftKey) {
      this.redo();
    } else {
      this.undo();
    }
  }

  get currentBrandKit(): StoreBrandKit {
    const domainId = Number(this.studioDoc?.domainId || this.template?.domainId || 1);
    return this.brandKits.find((kit) => kit.domainId === domainId) || this.brandKits[0];
  }

  get selectedBlock(): StudioBlock | null {
    if (!this.studioDoc || !this.selectedBlockId) return null;
    return this.studioDoc.blocks.find((b) => b.id === this.selectedBlockId) || null;
  }

  get activeProductsBlock(): StudioProductsBlock | null {
    if (!this.studioDoc || !this.activeProductsBlockId) return null;
    const found = this.studioDoc.blocks.find((b) => b.id === this.activeProductsBlockId);
    return found?.type === 'products' ? found : null;
  }

  get gmailSizeKb(): string {
    const bytes = this.htmlBytes || this.estimateHtmlBytes();
    return (bytes / 1024).toFixed(1);
  }

  get effectiveClippingStatus(): 'safe' | 'warning' | 'clipped' {
    const bytes = this.htmlBytes || this.estimateHtmlBytes();
    if (bytes >= 102_400) return 'clipped';
    if (bytes >= 85_000) return 'warning';
    return 'safe';
  }

  formatRon(price: number): string {
    return formatPriceRon(price);
  }

  productCols(block: StudioProductsBlock): 1 | 2 | 3 {
    const c = Number(block?.columns);
    return c === 1 || c === 2 || c === 3 ? c : 2;
  }

  setProductsColumns(block: StudioProductsBlock, cols: 1 | 2 | 3): void {
    block.columns = cols;
    if (this.studioDoc) {
      const target = this.studioDoc.blocks.find((b) => b.id === block.id);
      if (target && target.type === 'products') {
        target.columns = cols;
      }
    }
    this.markDirty();
  }

  setBlockAlign(
    block: { id: string; align: 'left' | 'center' },
    align: 'left' | 'center',
  ): void {
    block.align = align;
    if (this.studioDoc) {
      const target = this.studioDoc.blocks.find((b) => b.id === block.id);
      if (target && (target.type === 'hero' || target.type === 'text')) {
        target.align = align;
      }
    }
    this.markDirty();
  }

  setUrgencyTone(
    block: { id: string; tone: 'warm' | 'brand' },
    tone: 'warm' | 'brand',
  ): void {
    block.tone = tone;
    if (this.studioDoc) {
      const target = this.studioDoc.blocks.find((b) => b.id === block.id);
      if (target && target.type === 'urgency') {
        target.tone = tone;
      }
    }
    this.markDirty();
  }

  toggleEditProduct(sku: string): void {
    this.editingProductSku = this.editingProductSku === sku ? null : sku;
  }

  applyQuickBadge(prod: StudioProductItem, badge: string): void {
    prod.customBadge = prod.customBadge === badge ? '' : badge;
    this.markDirty();
  }

  applyPreset(presetId: StudioPresetId): void {
    if (!this.template) return;
    const preset = this.presets.find((p) => p.id === presetId);
    if (!preset) return;
    const existingProducts: StudioProductItem[] = [];
    if (this.studioDoc) {
      for (const b of this.studioDoc.blocks) {
        if (b.type === 'products') {
          for (const item of b.items) {
            if (!existingProducts.some((x) => x.sku === item.sku)) {
              existingProducts.push(item);
            }
          }
        }
      }
    }
    this.commitImmediateHistory();
    this.studioDoc = buildPresetStudioDocument(presetId, this.currentBrandKit, existingProducts);
    this.template.subject = preset.suggestedSubject;
    this.template.preheader = preset.suggestedPreheader;
    this.selectedBlockId = this.studioDoc.blocks[1]?.id || this.studioDoc.blocks[0]?.id || null;
    this.editorView = 'studio';
    this.markDirty();
    this.message = `Structura „${preset.label}” a fost aplicată (produsele tale au fost păstrate).`;
  }

  // Emoji Picker integration
  openEmojiForEnvelope(field: 'subject' | 'preheader'): void {
    this.emojiTarget = { kind: field };
    this.emojiTargetLabel =
      field === 'subject'
        ? 'Titlul emailului (Subiect)'
        : 'Textul gri de lângă titlu (Previzualizare)';
    this.emojiDialogRef?.open();
  }

  openEmojiForBlock(block: Record<string, any>, field: string, label: string): void {
    this.emojiTarget = { kind: 'block', block, field };
    this.emojiTargetLabel = label;
    this.emojiDialogRef?.open();
  }

  onEmojiSelected(emoji: string): void {
    const target = this.emojiTarget;
    if (target.kind !== 'block') {
      this.inboxEnvelopeRef?.insertAtCursor(target.kind, emoji);
      return;
    }
    const { block, field } = target;
    const cur = String(block[field] || '');
    block[field] = cur ? `${cur} ${emoji}` : emoji;
    this.markDirty();
  }

  onEnvelopeSubjectChange(next: string): void {
    if (!this.template) return;
    this.template.subject = next;
    this.markDirty();
  }

  onEnvelopePreheaderChange(next: string): void {
    if (!this.template) return;
    this.template.preheader = next;
    this.markDirty();
  }

  // Undo / Redo
  undo(): void {
    if (!this.undoStack.length || !this.template) return;
    const current = this.serializeHistorySnapshot();
    const prev = this.undoStack.pop()!;
    this.redoStack.push(current);
    this.restoreHistorySnapshot(prev);
  }

  redo(): void {
    if (!this.redoStack.length || !this.template) return;
    const current = this.serializeHistorySnapshot();
    const next = this.redoStack.pop()!;
    this.undoStack.push(current);
    this.restoreHistorySnapshot(next);
  }

  private serializeHistorySnapshot(): string {
    return JSON.stringify({
      subject: this.template?.subject || '',
      preheader: this.template?.preheader || '',
      studioDoc: this.studioDoc,
    });
  }

  private commitImmediateHistory(): void {
    if (!this.lastCommittedSnapshot) return;
    this.undoStack.push(this.lastCommittedSnapshot);
    if (this.undoStack.length > 30) this.undoStack.shift();
    this.redoStack = [];
    this.lastCommittedSnapshot = this.serializeHistorySnapshot();
  }

  private queueHistorySnapshot(): void {
    if (this.isRestoringHistory) return;
    if (this.historyTimer) clearTimeout(this.historyTimer);
    this.historyTimer = setTimeout(() => {
      this.historyTimer = null;
      const snap = this.serializeHistorySnapshot();
      if (snap !== this.lastCommittedSnapshot) {
        if (this.lastCommittedSnapshot) {
          this.undoStack.push(this.lastCommittedSnapshot);
          if (this.undoStack.length > 30) this.undoStack.shift();
        }
        this.redoStack = [];
        this.lastCommittedSnapshot = snap;
      }
    }, 380);
  }

  private restoreHistorySnapshot(raw: string): void {
    if (!this.template) return;
    try {
      this.isRestoringHistory = true;
      const parsed = JSON.parse(raw);
      this.template.subject = parsed.subject ?? this.template.subject;
      this.template.preheader = parsed.preheader ?? this.template.preheader;
      this.studioDoc = parsed.studioDoc ?? null;
      this.lastCommittedSnapshot = raw;
      this.markDirty();
    } finally {
      this.isRestoringHistory = false;
    }
  }

  // Drag & Drop reordering for blocks and products
  onBlockDragStart(idx: number, event: DragEvent): void {
    this.dragBlockIdx = idx;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(idx));
    }
  }

  onBlockDragOver(idx: number, event: DragEvent): void {
    if (this.dragBlockIdx === null) return;
    event.preventDefault();
    this.dragOverBlockIdx = idx;
  }

  onBlockDrop(targetIdx: number, event: DragEvent): void {
    event.preventDefault();
    if (!this.studioDoc || this.dragBlockIdx === null || this.dragBlockIdx === targetIdx) {
      this.onBlockDragEnd();
      return;
    }
    const [moved] = this.studioDoc.blocks.splice(this.dragBlockIdx, 1);
    this.studioDoc.blocks.splice(targetIdx, 0, moved);
    this.selectedBlockId = moved.id;
    this.onBlockDragEnd();
    this.markDirty();
  }

  onBlockDragEnd(): void {
    this.dragBlockIdx = null;
    this.dragOverBlockIdx = null;
  }

  onProdDragStart(idx: number): void {
    this.dragProdIdx = idx;
  }

  onProdDragOver(event: DragEvent): void {
    if (this.dragProdIdx === null) return;
    event.preventDefault();
  }

  onProdDrop(block: StudioProductsBlock, targetIdx: number): void {
    if (this.dragProdIdx === null || this.dragProdIdx === targetIdx) {
      this.dragProdIdx = null;
      return;
    }
    const [item] = block.items.splice(this.dragProdIdx, 1);
    block.items.splice(targetIdx, 0, item);
    this.dragProdIdx = null;
    this.markDirty();
  }

  blockTypeLabel(type: StudioBlockType): string {
    const labels: Record<StudioBlockType, string> = {
      header: 'Antet Magazin',
      hero: 'Hero Banner',
      urgency: 'Urgență & Transport',
      text: 'Text & Personalizare',
      products: 'Grilă Produse SuppliKit',
      categories: 'Categorii Rapide (2×2)',
      coupon: 'Cod Reducere',
      benefits: 'Beneficii (3 col.)',
      spacer: 'Spațiator / Linie',
      footer: 'Subsol & Dezabonare',
    };
    return labels[type] || type;
  }

  private loadTemplate(id: number): void {
    this.loading = true;
    this.clearMessages();
    this.templatesService.get(id).subscribe({
      next: (template) => {
        this.template = template;
        if (isStudioDocument(template.builderProject)) {
          this.studioDoc = JSON.parse(JSON.stringify(template.builderProject));
          this.selectedBlockId = this.studioDoc!.blocks[1]?.id || this.studioDoc!.blocks[0]?.id || null;
          this.editorView = 'studio';
        } else {
          this.studioDoc = null;
          this.selectedBlockId = null;
          this.editorView = 'mjml';
        }
        this.rawMjmlDraft = template.mjmlSource || '';
        this.htmlBytes = template.compiledHtml ? new Blob([template.compiledHtml]).size : 0;
        this.dirty = false;
        this.saveState = 'saved';
        this.loading = false;
        this.undoStack = [];
        this.redoStack = [];
        this.lastCommittedSnapshot = this.serializeHistorySnapshot();
        this.validateCurrent();
        this.refreshLiveStockForTemplate();
      },
      error: () => {
        this.errorMessage = 'Template-ul nu a putut fi încărcat.';
        this.loading = false;
      },
    });
  }

  convertToVisualStudio(): void {
    if (!this.template) return;
    const kit = this.currentBrandKit;
    this.studioDoc = createStarterStudioDocument(kit, this.template.name);
    this.selectedBlockId = this.studioDoc.blocks[1]?.id || this.studioDoc.blocks[0]?.id || null;
    this.editorView = 'studio';
    this.syncMjmlFromStudio();
    this.markDirty();
  }

  switchEditorView(next: 'studio' | 'preview' | 'mjml'): void {
    if (next === 'studio' && !this.studioDoc) {
      this.convertToVisualStudio();
      return;
    }
    if (this.studioDoc && next !== 'studio') {
      this.syncMjmlFromStudio();
    }
    this.editorView = next;
    if (next === 'preview') {
      this.compilePreviewHtml();
    }
  }

  onStoreBrandChange(newDomainId: number): void {
    if (!this.template) return;
    const targetId = Number(newDomainId);
    const prevKit = this.currentBrandKit;
    const nextKit = this.brandKits.find((k) => k.domainId === targetId) || this.brandKits[0];
    this.template.domainId = nextKit.domainId;

    if (this.studioDoc) {
      this.studioDoc.domainId = nextKit.domainId;
      this.studioDoc.shopDomain = nextKit.shopDomain;
      this.studioDoc.theme = {
        primaryColor: nextKit.primaryColor,
        accentColor: nextKit.accentColor,
        canvasBg: nextKit.canvasBg,
        textColor: nextKit.textColor,
      };

      const skusToRefresh = new Set<string>();
      for (const block of this.studioDoc.blocks) {
        if (block.type === 'header') {
          block.logoUrl = nextKit.logoUrl;
          block.logoAlt = nextKit.logoAlt;
          block.logoWidthPx = nextKit.logoWidthPx;
          block.shopUrl = nextKit.shopUrl;
          if (!block.announcementText || block.announcementText === prevKit.announcementText) {
            block.announcementText = nextKit.announcementText;
          }
        } else if (block.type === 'hero' || block.type === 'text' || block.type === 'coupon') {
          if (!block.ctaUrl || block.ctaUrl.includes(prevKit.shopDomain)) {
            block.ctaUrl = nextKit.shopUrl;
          }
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
          for (const tile of block.items) {
            if (!tile.url || tile.url.includes(prevKit.shopDomain)) {
              tile.url = nextKit.shopUrl;
            }
          }
        } else if (block.type === 'products') {
          for (const item of block.items) {
            if (item.sku) skusToRefresh.add(item.sku);
            item.productUrl = buildCanonicalStoreProductUrl(nextKit, item.slug, item.sku);
          }
        }
      }

      if (skusToRefresh.size > 0) {
        this.templatesService
          .searchCatalogProducts({
            domainId: nextKit.domainId,
            skus: Array.from(skusToRefresh),
            inStockOnly: false,
            limit: Math.max(24, skusToRefresh.size),
          })
          .subscribe({
            next: (res) => {
              const bySku = new Map(res.data.map((p) => [p.sku, p]));
              if (!this.studioDoc) return;
              for (const b of this.studioDoc.blocks) {
                if (b.type === 'products') {
                  for (const item of b.items) {
                    const live = bySku.get(item.sku);
                    if (live) {
                      item.title = live.title;
                      item.slug = live.slug;
                      item.productUrl = live.productUrl;
                      item.regularPrice = live.regularPrice;
                      item.salePrice = live.salePrice;
                      item.discountPercent = live.discountPercent;
                      item.stock = live.stock;
                    }
                  }
                }
              }
              this.markDirty();
              this.refreshLiveStockForTemplate();
            },
          });
      }
    }

    this.markDirty();
  }

  resetBrandColors(): void {
    if (!this.studioDoc) return;
    const kit = this.currentBrandKit;
    this.studioDoc.theme = {
      primaryColor: kit.primaryColor,
      accentColor: kit.accentColor,
      canvasBg: kit.canvasBg,
      textColor: kit.textColor,
    };
    this.markDirty();
  }

  addBlock(type: StudioBlockType): void {
    if (!this.studioDoc) return;
    const block = createBlockOfType(type, this.currentBrandKit);
    const footerIdx = this.studioDoc.blocks.findIndex((b) => b.type === 'footer');
    if (type !== 'footer' && footerIdx >= 0) {
      this.studioDoc.blocks.splice(footerIdx, 0, block);
    } else {
      this.studioDoc.blocks.push(block);
    }
    this.selectedBlockId = block.id;
    this.markDirty();
    if (type === 'products') {
      this.openProductPicker(block.id);
    }
  }

  selectBlock(blockId: string): void {
    this.selectedBlockId = blockId;
  }

  moveBlock(index: number, delta: -1 | 1, event?: Event): void {
    event?.stopPropagation();
    if (!this.studioDoc) return;
    const target = index + delta;
    if (target < 0 || target >= this.studioDoc.blocks.length) return;
    const [moved] = this.studioDoc.blocks.splice(index, 1);
    this.studioDoc.blocks.splice(target, 0, moved);
    this.markDirty();
  }

  duplicateBlock(index: number, event?: Event): void {
    event?.stopPropagation();
    if (!this.studioDoc) return;
    const copy: StudioBlock = JSON.parse(JSON.stringify(this.studioDoc.blocks[index]));
    copy.id = nextBlockId(copy.type);
    this.studioDoc.blocks.splice(index + 1, 0, copy);
    this.selectedBlockId = copy.id;
    this.markDirty();
  }

  removeBlock(index: number, event?: Event): void {
    event?.stopPropagation();
    if (!this.studioDoc || this.studioDoc.blocks.length <= 1) return;
    const [removed] = this.studioDoc.blocks.splice(index, 1);
    if (this.selectedBlockId === removed.id) {
      this.selectedBlockId = this.studioDoc.blocks[Math.max(0, index - 1)]?.id || null;
    }
    this.markDirty();
  }

  // SuppliKit Product Picker
  openProductPicker(blockId: string): void {
    this.activeProductsBlockId = blockId;
    this.selectedBlockId = blockId;
    const dialog = this.productDialogRef?.nativeElement;
    if (dialog && !dialog.open) {
      this.attachLightDismissFallback(dialog);
      dialog.showModal();
    }
    this.searchCatalog();
  }

  closeProductPicker(): void {
    this.productDialogRef?.nativeElement?.close();
  }

  onProductSearchInput(): void {
    if (this.productSearchTimer) clearTimeout(this.productSearchTimer);
    this.productSearchTimer = setTimeout(() => this.searchCatalog(), 260);
  }

  searchCatalog(): void {
    this.catalogLoading = true;
    this.templatesService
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
          for (const p of this.catalogProducts) {
            this.liveStockBySku.set(p.sku, p);
          }
          this.catalogLoading = false;
        },
        error: () => {
          this.catalogLoading = false;
        },
      });
  }

  isProductInActiveBlock(sku: string): boolean {
    const block = this.activeProductsBlock;
    return Boolean(block?.items.some((item) => item.sku === sku));
  }

  toggleProductInBlock(prod: SuppliKitCatalogProduct): void {
    const block = this.activeProductsBlock;
    if (!block) return;
    const existingIdx = block.items.findIndex((i) => i.sku === prod.sku);
    if (existingIdx >= 0) {
      block.items.splice(existingIdx, 1);
    } else {
      if (!prod.inStock || prod.stock <= 0) {
        this.errorMessage = `Produsul ${prod.sku} are stoc 0 și este blocat de Stock Guard.`;
        return;
      }
      block.items.push(catalogProductToStudioItem(prod));
    }
    this.liveStockBySku.set(prod.sku, prod);
    this.recomputeLocalStockCheck();
    this.markDirty();
  }

  moveProductInBlock(block: StudioProductsBlock, idx: number, delta: -1 | 1): void {
    const next = idx + delta;
    if (next < 0 || next >= block.items.length) return;
    const [item] = block.items.splice(idx, 1);
    block.items.splice(next, 0, item);
    this.markDirty();
  }

  removeProductFromBlock(block: StudioProductsBlock, idx: number): void {
    block.items.splice(idx, 1);
    this.recomputeLocalStockCheck();
    this.markDirty();
  }

  productLiveStock(sku: string, fallback?: number): number | null {
    if (this.liveStockBySku.has(sku)) {
      return this.liveStockBySku.get(sku)!.stock;
    }
    return fallback ?? null;
  }

  refreshLiveStockForTemplate(): void {
    if (!this.studioDoc) {
      this.stockCheck = null;
      return;
    }
    const skus = new Set<string>();
    for (const b of this.studioDoc.blocks) {
      if (b.type === 'products') {
        for (const item of b.items) {
          if (item.sku) skus.add(item.sku);
        }
      }
    }
    if (!skus.size) {
      this.stockCheck = { checkedSkus: 0, allInStock: true, outOfStock: [], lowStock: [], products: [] };
      return;
    }

    this.templatesService
      .searchCatalogProducts({
        domainId: this.currentBrandKit.domainId,
        skus: Array.from(skus),
        inStockOnly: false,
        limit: Math.max(24, skus.size),
      })
      .subscribe({
        next: (res) => {
          for (const p of res.data || []) {
            this.liveStockBySku.set(p.sku, p);
          }
          this.recomputeLocalStockCheck();
        },
      });
  }

  private recomputeLocalStockCheck(): void {
    if (!this.studioDoc) return;
    const seen = new Set<string>();
    const outOfStock: Array<{ sku: string; title: string; stock: number }> = [];
    const lowStock: Array<{ sku: string; title: string; stock: number }> = [];

    for (const b of this.studioDoc.blocks) {
      if (b.type === 'products') {
        for (const item of b.items) {
          if (!item.sku || seen.has(item.sku)) continue;
          seen.add(item.sku);
          const live = this.liveStockBySku.get(item.sku);
          const stock = live ? live.stock : (item.stock ?? 1);
          const inStock = live ? live.inStock : stock > 0;
          if (!inStock || stock <= 0) {
            outOfStock.push({ sku: item.sku, title: item.title, stock: 0 });
          } else if (stock <= 5) {
            lowStock.push({ sku: item.sku, title: item.title, stock });
          }
        }
      }
    }

    this.stockCheck = {
      checkedSkus: seen.size,
      allInStock: outOfStock.length === 0,
      outOfStock,
      lowStock,
      products: [],
    };
  }

  // Assets & File Upload
  openAssets(targetBlockId: string | null = null): void {
    this.assetTargetBlockId = targetBlockId;
    const dialog = this.assetDialogRef?.nativeElement;
    if (dialog && !dialog.open) {
      this.attachLightDismissFallback(dialog);
      dialog.showModal();
    }
    this.loadAssets();
  }

  closeAssets(): void {
    this.assetDialogRef?.nativeElement?.close();
  }

  loadAssets(): void {
    this.assetsLoading = true;
    this.templatesService.listAssets().subscribe({
      next: (assets) => {
        this.assets = assets;
        this.assetsLoading = false;
      },
      error: () => {
        this.assetsLoading = false;
        this.errorMessage = 'Biblioteca de imagini nu a putut fi încărcată.';
      },
    });
  }

  onImageFilePicked(event: Event, directBlockId: string | null = null): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      this.errorMessage = 'Imaginea depășește limita de 5 MB.';
      input.value = '';
      return;
    }

    this.assetUploading = true;
    this.clearMessages();
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const cleanName = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 120) || 'Banner campanie';
      this.templatesService
        .uploadAsset({
          name: cleanName,
          dataUrl,
          altText: cleanName,
        })
        .subscribe({
          next: (asset) => {
            this.assetUploading = false;
            this.assets = [asset, ...this.assets.filter((a) => a.id !== asset.id)];
            const applyToId = directBlockId || this.assetTargetBlockId;
            if (applyToId) {
              this.applyAssetToBlock(asset, applyToId);
            } else {
              this.message = 'Imagine încărcată și servită public prin HTTPS.';
            }
            input.value = '';
          },
          error: (err) => {
            this.assetUploading = false;
            this.errorMessage = this.apiError(err, 'Încărcarea imaginii a eșuat.');
            input.value = '';
          },
        });
    };
    reader.readAsDataURL(file);
  }

  createAsset(): void {
    if (!this.assetName.trim() || !this.assetUrl.trim() || this.assetCreating) return;
    this.assetCreating = true;
    this.templatesService
      .createAsset({
        name: this.assetName.trim(),
        url: this.assetUrl.trim(),
        altText: this.assetAltText.trim(),
      })
      .subscribe({
        next: (asset) => {
          this.assets = [asset, ...this.assets];
          this.assetName = '';
          this.assetUrl = '';
          this.assetAltText = '';
          this.assetCreating = false;
          if (this.assetTargetBlockId) {
            this.applyAssetToBlock(asset, this.assetTargetBlockId);
          }
        },
        error: (error) => {
          this.assetCreating = false;
          this.errorMessage = this.apiError(error, 'Imaginea nu a putut fi adăugată.');
        },
      });
  }

  selectAsset(asset: MarketingAsset): void {
    const targetId = this.assetTargetBlockId || this.selectedBlockId;
    if (targetId && this.studioDoc) {
      this.applyAssetToBlock(asset, targetId);
      this.closeAssets();
      return;
    }
    this.closeAssets();
  }

  private applyAssetToBlock(asset: MarketingAsset, blockId: string): void {
    if (!this.studioDoc) return;
    const block = this.studioDoc.blocks.find((b) => b.id === blockId);
    if (!block) return;
    if (block.type === 'hero') {
      block.imageUrl = asset.url;
      block.imageAlt = asset.altText || asset.name;
      this.markDirty();
    } else if (block.type === 'header') {
      block.logoUrl = asset.url;
      block.logoAlt = asset.altText || asset.name;
      this.markDirty();
    }
  }

  // Merge tags
  insertMergeTag(tokenOverride?: string): void {
    if (!this.template) return;
    const token =
      tokenOverride
      || this.mergeTags.find((item) => item.key === this.selectedMergeTag)?.token
      || '';
    if (!token) return;

    if (this.insertionTarget === 'subject') {
      this.template.subject = this.appendToken(this.template.subject, token);
      this.markDirty();
      return;
    }
    if (this.insertionTarget === 'preheader') {
      this.template.preheader = this.appendToken(this.template.preheader, token);
      this.markDirty();
      return;
    }

    const block = this.selectedBlock;
    if (block?.type === 'hero') {
      block.subheadline = this.appendToken(block.subheadline, token);
      this.markDirty();
    } else if (block?.type === 'text') {
      block.body = this.appendToken(block.body, token);
      this.markDirty();
    } else if (this.editorView === 'mjml') {
      this.rawMjmlDraft = this.appendToken(this.rawMjmlDraft, token);
      this.markDirty();
    } else {
      this.template.subject = this.appendToken(this.template.subject, token);
      this.markDirty();
    }
  }

  insertTokenIntoBlockField(
    block: { body?: string; subheadline?: string; heading?: string; headline?: string },
    field: 'body' | 'subheadline' | 'heading' | 'headline',
    token: string,
  ): void {
    block[field] = this.appendToken(String(block[field] || ''), token);
    this.markDirty();
  }

  // Save / Compile / Publish
  save(automatic = false): void {
    if (!this.template) return;
    if (this.saving) {
      this.autosaveQueued = true;
      return;
    }

    const mjmlSource = this.getMjmlSource();
    const savedSequence = this.changeSequence;
    this.saving = true;
    this.saveState = 'saving';
    if (!automatic) this.clearMessages();

    this.templatesService
      .update(this.template.id, {
        revision: this.template.revision,
        domainId: this.studioDoc?.domainId ?? this.template.domainId ?? 1,
        name: this.template.name,
        subject: this.template.subject,
        preheader: this.template.preheader,
        builderProject: this.studioDoc
          ? (this.studioDoc as unknown as Record<string, unknown>)
          : (this.template.builderProject || undefined),
        mjmlSource,
      })
      .subscribe({
        next: (updated) => {
          this.template = updated;
          if (updated.compiledHtml) {
            this.htmlBytes = new Blob([updated.compiledHtml]).size;
          }
          this.dirty = savedSequence !== this.changeSequence;
          this.saving = false;
          this.saveState = this.dirty ? 'unsaved' : 'saved';
          if (!automatic) this.message = 'Ciorna a fost salvată.';
          this.validateCurrent();
          if (this.autosaveQueued || this.dirty) {
            this.autosaveQueued = false;
            this.scheduleAutosave();
          }
        },
        error: (error) => {
          if (error?.status === 409) {
            this.saveState = 'conflict';
            this.errorMessage =
              'Template-ul a fost modificat în altă sesiune. Reîncarcă pagina.';
          } else {
            this.saveState = 'unsaved';
            this.errorMessage = this.apiError(error, 'Ciorna nu a putut fi salvată.');
          }
          this.saving = false;
        },
      });
  }

  compilePreviewHtml(): void {
    if (!this.template) return;
    if (this.compiling) {
      this.previewQueued = true;
      return;
    }
    this.compiling = true;
    this.clearMessages();
    const mjml = this.getMjmlSource();
    this.templatesService
      .compile(this.template.id, mjml, this.template.subject, this.template.preheader)
      .subscribe({
        next: (result) => {
          this.previewHtml = result.html;
          this.previewSubject = result.renderedSubject;
          this.previewPreheader = result.renderedPreheader;
          if (result.htmlBytes) this.htmlBytes = result.htmlBytes;
          if (result.gmailClippingStatus) this.gmailClippingStatus = result.gmailClippingStatus;
          this.validation = result.validation;
          this.editorView = 'preview';
          this.compiling = false;
          if (this.previewQueued) {
            this.previewQueued = false;
            this.compilePreviewHtml();
          }
        },
        error: (error) => {
          this.captureValidation(error);
          this.errorMessage = this.apiError(error, 'Compilarea MJML a eșuat.');
          this.compiling = false;
          this.previewQueued = false;
        },
      });
  }

  publish(): void {
    if (!this.template || this.publishing || this.dirty) return;
    if (this.stockCheck && !this.stockCheck.allInStock) {
      const skus = this.stockCheck.outOfStock.map((i) => i.sku).join(', ');
      this.errorMessage = `Stock Guard: elimină produsele cu stoc 0 înainte de publicare (${skus}).`;
      return;
    }

    this.publishing = true;
    this.clearMessages();
    this.templatesService.publish(this.template.id).subscribe({
      next: (version) => {
        if (this.template) {
          this.template.currentVersion = version.version;
          this.template.status = 'active';
        }
        this.publishing = false;
        this.message = `Versiunea v${version.version} a fost publicată și este disponibilă în Campanii.`;
      },
      error: (error) => {
        this.captureValidation(error);
        this.errorMessage = this.apiError(error, 'Publicarea a eșuat.');
        this.publishing = false;
      },
    });
  }

  // Clone modal
  openCloneModal(): void {
    if (!this.template) return;
    const currentId = this.currentBrandKit.domainId;
    const other = this.brandKits.find((k) => k.domainId !== currentId) || this.brandKits[0];
    this.cloneTargetDomainId = other.domainId;
    const baseName = this.template.name.split(' — ')[0].trim();
    this.cloneName = `${baseName} — ${other.shopName}`;
    const dialog = this.cloneDialogRef?.nativeElement;
    if (dialog && !dialog.open) {
      this.attachLightDismissFallback(dialog);
      dialog.showModal();
    }
  }

  onCloneTargetChange(): void {
    if (!this.template) return;
    const kit = this.brandKits.find((k) => k.domainId === Number(this.cloneTargetDomainId)) || this.brandKits[0];
    const baseName = this.template.name.split(' — ')[0].trim();
    this.cloneName = `${baseName} — ${kit.shopName}`;
  }

  closeCloneModal(): void {
    this.cloneDialogRef?.nativeElement?.close();
  }

  confirmClone(): void {
    if (!this.template || this.cloning) return;
    this.cloning = true;
    this.templatesService
      .cloneToStore(this.template.id, Number(this.cloneTargetDomainId), this.cloneName)
      .subscribe({
        next: (cloned) => {
          this.cloning = false;
          this.closeCloneModal();
          void this.router.navigate(['/marketing/templates', cloned.id, 'edit']);
        },
        error: (err) => {
          this.cloning = false;
          this.errorMessage = this.apiError(err, 'Clonarea pe magazinul selectat a eșuat.');
        },
      });
  }

  // Test send modal
  openTestSend(): void {
    if (!this.template) return;
    this.testRecipient = this.authService.getCurrentUser()?.email || '';
    this.testSendResult = null;
    const dialog = this.testSendDialogRef?.nativeElement;
    if (dialog && !dialog.open) {
      this.attachLightDismissFallback(dialog);
      dialog.showModal();
    }
    this.loadTestSendHistory();
  }

  closeTestSend(): void {
    this.testSendDialogRef?.nativeElement?.close();
  }

  runTestSend(deliverViaGmail = false): void {
    if (!this.template || !this.testRecipient.trim() || this.testSending) return;
    this.testSending = true;
    this.clearMessages();
    this.templatesService
      .testSend(this.template.id, this.testRecipient.trim(), deliverViaGmail)
      .subscribe({
        next: (result) => {
          this.testSendResult = result;
          this.testSendHistory = [result, ...this.testSendHistory]
            .filter((item, index, items) => items.findIndex((other) => other.id === item.id) === index)
            .slice(0, 25);
          this.testSending = false;
        },
        error: (error) => {
          this.captureValidation(error);
          this.errorMessage = this.apiError(error, 'Trimiterea de test a eșuat.');
          this.testSending = false;
          this.loadTestSendHistory();
        },
      });
  }

  markDirty(): void {
    if (this.studioDoc) {
      if (this.template && !this.studioDoc.utmCampaign) {
        this.studioDoc.utmCampaign = slugifyUtm(this.template.name);
      }
      this.syncMjmlFromStudio();
    }
    this.dirty = true;
    this.changeSequence += 1;
    this.saveState = 'unsaved';
    this.message = '';
    this.queueHistorySnapshot();
    this.scheduleAutosave();
    if (this.editorView === 'preview') {
      if (this.previewRefreshTimer) clearTimeout(this.previewRefreshTimer);
      this.previewRefreshTimer = setTimeout(() => {
        this.previewRefreshTimer = null;
        if (this.editorView === 'preview') this.compilePreviewHtml();
      }, 300);
    }
  }

  onRawMjmlChange(): void {
    this.studioDoc = null;
    this.dirty = true;
    this.changeSequence += 1;
    this.saveState = 'unsaved';
    this.scheduleAutosave();
  }

  private syncMjmlFromStudio(): void {
    if (!this.studioDoc) return;
    this.rawMjmlDraft = compileStudioDocumentToMjml(this.studioDoc, this.currentBrandKit, {
      title: this.template?.subject || this.template?.name || this.currentBrandKit.shopName,
      preheader: this.template?.preheader || this.currentBrandKit.announcementText,
    });
  }

  private getMjmlSource(): string {
    if (this.studioDoc && this.editorView !== 'mjml') {
      this.syncMjmlFromStudio();
    }
    return this.rawMjmlDraft.trim();
  }

  private estimateHtmlBytes(): number {
    // Compiled MJML table HTML is typically ~2.6x raw MJML byte size
    const mjmlBytes = new Blob([this.rawMjmlDraft || '']).size;
    return Math.round(mjmlBytes * 2.6);
  }

  private scheduleAutosave(): void {
    if (this.saveState === 'conflict') return;
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.autosaveTimer = null;
      if (this.dirty) this.save(true);
    }, 1100);
  }

  private validateCurrent(): void {
    if (!this.template) return;
    this.templatesService
      .validate(
        this.template.id,
        this.getMjmlSource(),
        this.template.subject,
        this.template.preheader,
      )
      .subscribe({
        next: (validation) => {
          this.validation = validation;
        },
        error: (error) => {
          this.captureValidation(error);
        },
      });
  }

  private loadTestSendHistory(): void {
    if (!this.template) return;
    this.templatesService.testSendHistory(this.template.id).subscribe({
      next: (history) => {
        this.testSendHistory = history;
      },
    });
  }

  private appendToken(value: string, token: string): string {
    const trimmed = (value || '').trimEnd();
    return trimmed ? `${trimmed} ${token}` : token;
  }

  private clearMessages(): void {
    this.message = '';
    this.errorMessage = '';
  }

  private apiError(error: any, fallback: string): string {
    const message = error?.error?.message;
    if (Array.isArray(message)) return message.join(' ');
    return typeof message === 'string' ? message : fallback;
  }

  private captureValidation(error: any): void {
    const validation = error?.error?.validation;
    if (validation?.issues) {
      this.validation = validation as TemplateContentValidation;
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
