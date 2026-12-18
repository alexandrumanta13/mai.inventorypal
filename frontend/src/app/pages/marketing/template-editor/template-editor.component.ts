import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import grapesjs, { Editor } from 'grapesjs';
import grapesJSMJML from 'grapesjs-mjml';
import {
  MarketingAsset,
  MarketingTestSend,
  MergeTagDefinition,
  MarketingTemplate,
  MarketingTemplatesService,
  TemplateContentValidation,
} from '../../../services/marketing-templates.service';
import { AuthService } from '../../../auth/services/auth.service';

@Component({
  selector: 'app-template-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './template-editor.component.html',
  styleUrl: './template-editor.component.scss',
})
export class TemplateEditorComponent implements AfterViewInit, OnDestroy {
  @ViewChild('editorHost', { static: true }) editorHost!: ElementRef<HTMLDivElement>;

  template: MarketingTemplate | null = null;
  editor: Editor | null = null;
  loading = true;
  saving = false;
  compiling = false;
  publishing = false;
  dirty = false;
  previewOpen = false;
  previewHtml = '';
  previewSubject = '';
  previewPreheader = '';
  message = '';
  errorMessage = '';
  mergeTags: MergeTagDefinition[] = [];
  selectedMergeTag = 'first_name';
  insertionTarget: 'subject' | 'preheader' | 'content' = 'content';
  validation: TemplateContentValidation | null = null;
  saveState: 'saved' | 'saving' | 'unsaved' | 'conflict' = 'saved';
  lastSavedAt: Date | null = null;
  assetDrawerOpen = false;
  assets: MarketingAsset[] = [];
  assetsLoading = false;
  assetCreating = false;
  assetName = '';
  assetUrl = '';
  assetAltText = '';
  testSendOpen = false;
  testRecipient = '';
  testSending = false;
  testSendHistory: MarketingTestSend[] = [];
  testSendResult: MarketingTestSend | null = null;

  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  private changeSequence = 0;
  private autosaveQueued = false;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly templatesService: MarketingTemplatesService,
    private readonly authService: AuthService,
  ) {}

  ngAfterViewInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!Number.isFinite(id) || id < 1) {
      this.errorMessage = 'Invalid template ID.';
      this.loading = false;
      return;
    }

    this.templatesService.mergeTags().subscribe({
      next: (tags) => {
        this.mergeTags = tags;
        if (!tags.some((tag) => tag.key === this.selectedMergeTag)) {
          this.selectedMergeTag = tags[0]?.key || '';
        }
      },
      error: () => {
        this.errorMessage = 'Merge tags could not be loaded.';
      },
    });

    this.templatesService.get(id).subscribe({
      next: (template) => {
        this.template = template;
        this.initializeEditor(template);
        this.loading = false;
        this.validateCurrent();
      },
      error: () => {
        this.errorMessage = 'Template could not be loaded.';
        this.loading = false;
      },
    });
  }

  ngOnDestroy(): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.editor?.destroy();
    this.editor = null;
  }

  save(automatic = false): void {
    if (!this.template || !this.editor) return;
    if (this.saving) {
      this.autosaveQueued = true;
      return;
    }

    const mjmlSource = this.getMjmlSource();
    const savedSequence = this.changeSequence;
    this.saving = true;
    this.saveState = 'saving';
    if (!automatic) this.clearMessages();
    this.templatesService.update(this.template.id, {
      revision: this.template.revision,
      name: this.template.name,
      subject: this.template.subject,
      preheader: this.template.preheader,
      builderProject: this.editor.getProjectData() as Record<string, unknown>,
      mjmlSource,
    }).subscribe({
      next: (template) => {
        this.template = template;
        this.dirty = savedSequence !== this.changeSequence;
        this.saving = false;
        this.lastSavedAt = new Date();
        this.saveState = this.dirty ? 'unsaved' : 'saved';
        if (!automatic) this.message = 'Draft saved.';
        this.validateCurrent();
        if (this.autosaveQueued || this.dirty) {
          this.autosaveQueued = false;
          this.scheduleAutosave();
        }
      },
      error: (error) => {
        if (error?.status === 409) {
          this.saveState = 'conflict';
          this.errorMessage = 'This template changed in another session. Reload before editing further.';
        } else {
          this.saveState = 'unsaved';
          this.errorMessage = this.apiError(error, 'Draft could not be saved.');
        }
        this.saving = false;
      },
    });
  }

  preview(): void {
    if (!this.template || !this.editor || this.compiling) return;

    this.compiling = true;
    this.clearMessages();
    this.templatesService.compile(
      this.template.id,
      this.getMjmlSource(),
      this.template.subject,
      this.template.preheader,
    ).subscribe({
      next: (result) => {
        this.previewHtml = result.html;
        this.previewSubject = result.renderedSubject;
        this.previewPreheader = result.renderedPreheader;
        this.validation = result.validation;
        this.previewOpen = true;
        this.compiling = false;
      },
      error: (error) => {
        this.captureValidation(error);
        this.errorMessage = this.apiError(error, 'Template could not be compiled.');
        this.compiling = false;
      },
    });
  }

  publish(): void {
    if (!this.template || this.publishing || this.dirty) return;

    this.publishing = true;
    this.clearMessages();
    this.templatesService.publish(this.template.id).subscribe({
      next: (version) => {
        if (this.template) {
          this.template.currentVersion = version.version;
          this.template.status = 'active';
        }
        this.publishing = false;
        this.message = `Version ${version.version} published.`;
      },
      error: (error) => {
        this.captureValidation(error);
        this.errorMessage = this.apiError(error, 'Template could not be published.');
        this.publishing = false;
      },
    });
  }

  insertMergeTag(): void {
    if (!this.template || !this.editor) return;
    const tag = this.mergeTags.find((item) => item.key === this.selectedMergeTag);
    if (!tag) return;

    this.clearMessages();
    if (this.insertionTarget === 'subject') {
      this.template.subject = this.appendToken(this.template.subject, tag.token);
    } else if (this.insertionTarget === 'preheader') {
      this.template.preheader = this.appendToken(this.template.preheader, tag.token);
    } else {
      let component = this.editor.getSelected();
      while (
        component
        && !['mj-text', 'mj-button'].includes(String(component.get('type')))
      ) {
        component = component.parent();
      }

      if (!component) {
        this.errorMessage = 'Select a text or button block before inserting a content tag.';
        return;
      }
      component.append(` ${tag.token}`);
    }

    this.markDirty();
  }

  markDirty(): void {
    this.dirty = true;
    this.validation = null;
    this.changeSequence += 1;
    this.saveState = 'unsaved';
    this.message = '';
    this.scheduleAutosave();
  }

  openAssets(): void {
    this.assetDrawerOpen = true;
    this.loadAssets();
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
        this.errorMessage = 'Asset library could not be loaded.';
      },
    });
  }

  createAsset(): void {
    if (!this.assetName.trim() || !this.assetUrl.trim() || this.assetCreating) return;
    this.assetCreating = true;
    this.templatesService.createAsset({
      name: this.assetName.trim(),
      url: this.assetUrl.trim(),
      altText: this.assetAltText.trim(),
    }).subscribe({
      next: (asset) => {
        this.assets = [asset, ...this.assets];
        this.assetName = '';
        this.assetUrl = '';
        this.assetAltText = '';
        this.assetCreating = false;
      },
      error: (error) => {
        this.assetCreating = false;
        this.errorMessage = this.apiError(error, 'Image could not be added.');
      },
    });
  }

  insertAsset(asset: MarketingAsset): void {
    if (!this.editor) return;
    let component = this.editor.getSelected();

    while (
      component
      && !['mj-image', 'mj-column'].includes(String(component.get('type')))
    ) {
      component = component.parent();
    }

    if (!component) {
      this.errorMessage = 'Select an image or column before inserting an asset.';
      this.assetDrawerOpen = false;
      return;
    }

    if (String(component.get('type')) === 'mj-image') {
      component.addAttributes({ src: asset.url, alt: asset.altText });
    } else {
      component.append({
        type: 'mj-image',
        attributes: { src: asset.url, alt: asset.altText },
      });
    }

    this.assetDrawerOpen = false;
    this.markDirty();
  }

  openTestSend(): void {
    if (!this.template) return;
    this.testRecipient = this.authService.getCurrentUser()?.email || '';
    this.testSendResult = null;
    this.testSendOpen = true;
    this.loadTestSendHistory();
  }

  runTestSend(): void {
    if (!this.template || !this.testRecipient.trim() || this.testSending) return;
    this.testSending = true;
    this.clearMessages();
    this.templatesService.testSend(this.template.id, this.testRecipient.trim()).subscribe({
      next: (result) => {
        this.testSendResult = result;
        this.testSendHistory = [result, ...this.testSendHistory]
          .filter((item, index, items) => items.findIndex((other) => other.id === item.id) === index)
          .slice(0, 25);
        this.testSending = false;
      },
      error: (error) => {
        this.captureValidation(error);
        this.errorMessage = this.apiError(error, 'Test-send simulation failed.');
        this.testSending = false;
        this.loadTestSendHistory();
      },
    });
  }

  private loadTestSendHistory(): void {
    if (!this.template) return;
    this.templatesService.testSendHistory(this.template.id).subscribe({
      next: (history) => {
        this.testSendHistory = history;
      },
      error: () => {
        this.errorMessage = 'Test-send history could not be loaded.';
      },
    });
  }

  private initializeEditor(template: MarketingTemplate): void {
    this.editor = grapesjs.init({
      container: this.editorHost.nativeElement,
      height: '100%',
      width: 'auto',
      storageManager: false,
      fromElement: false,
      plugins: [grapesJSMJML],
      pluginsOpts: {
        [grapesJSMJML as unknown as string]: {
          resetDevices: true,
          resetStyleManager: true,
          overwriteExport: false,
          useCustomTheme: false,
        },
      },
    });

    if (template.builderProject) {
      this.editor.loadProjectData(template.builderProject);
    } else {
      this.editor.setComponents(template.mjmlSource);
    }

    this.editor.on('update', () => {
      this.markDirty();
    });
  }

  private scheduleAutosave(): void {
    if (this.saveState === 'conflict') return;
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.autosaveTimer = null;
      if (this.dirty) this.save(true);
    }, 1200);
  }

  private getMjmlSource(): string {
    return String(this.editor?.runCommand('mjml-code') || '').trim();
  }

  private validateCurrent(): void {
    if (!this.template || !this.editor) return;
    this.templatesService.validate(
      this.template.id,
      this.getMjmlSource(),
      this.template.subject,
      this.template.preheader,
    ).subscribe({
      next: (validation) => {
        this.validation = validation;
      },
      error: (error) => {
        this.captureValidation(error);
      },
    });
  }

  private appendToken(value: string, token: string): string {
    const trimmed = value.trimEnd();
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
}
