import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  MarketingTemplate,
  MarketingTemplatesService,
  StoreBrandKit,
} from '../../../services/marketing-templates.service';
import { DEFAULT_BRAND_KITS } from '../template-editor/studio-compiler.model';

@Component({
  selector: 'app-template-library',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './template-library.component.html',
  styleUrl: './template-library.component.scss',
})
export class TemplateLibraryComponent implements OnInit {
  @ViewChild('createDialog') createDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('cloneDialog') cloneDialogRef?: ElementRef<HTMLDialogElement>;

  templates: MarketingTemplate[] = [];
  brandKits: StoreBrandKit[] = [...DEFAULT_BRAND_KITS];
  selectedStoreFilter = 0; // 0 = all stores
  loading = true;
  creating = false;
  cloning = false;

  newTemplateName = '';
  newTemplateDomainId = 1;

  cloneSource: MarketingTemplate | null = null;
  cloneTargetDomainId = 2;
  cloneName = '';

  errorMessage = '';

  constructor(
    private readonly templatesService: MarketingTemplatesService,
    private readonly router: Router,
  ) {}

  ngOnInit(): void {
    this.templatesService.listBrandKits().subscribe({
      next: (kits) => {
        if (kits?.length) this.brandKits = kits;
      },
    });
    this.loadTemplates();
  }

  get filteredTemplates(): MarketingTemplate[] {
    if (!this.selectedStoreFilter) return this.templates;
    return this.templates.filter(
      (tpl) => Number(tpl.domainId || 1) === Number(this.selectedStoreFilter),
    );
  }

  brandKitFor(domainId?: number | null): StoreBrandKit {
    const id = Number(domainId || 1);
    return this.brandKits.find((kit) => kit.domainId === id) || this.brandKits[0];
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
        this.errorMessage = 'Biblioteca de template-uri nu a putut fi încărcată.';
        this.loading = false;
      },
    });
  }

  openCreateModal(): void {
    this.newTemplateName = '';
    this.newTemplateDomainId = this.selectedStoreFilter || this.brandKits[0]?.domainId || 1;
    const dialog = this.createDialogRef?.nativeElement;
    if (dialog && !dialog.open) {
      this.attachLightDismissFallback(dialog);
      dialog.showModal();
    }
  }

  closeCreateModal(): void {
    this.createDialogRef?.nativeElement?.close();
  }

  createTemplate(): void {
    const name = this.newTemplateName.trim();
    if (!name || this.creating) return;

    this.creating = true;
    this.templatesService.create(name, Number(this.newTemplateDomainId || 1)).subscribe({
      next: (template) => {
        this.creating = false;
        this.closeCreateModal();
        this.newTemplateName = '';
        void this.router.navigate(['/marketing/templates', template.id, 'edit']);
      },
      error: () => {
        this.errorMessage = 'Template-ul nu a putut fi creat.';
        this.creating = false;
      },
    });
  }

  openCloneModal(template: MarketingTemplate): void {
    this.cloneSource = template;
    const sourceDomain = Number(template.domainId || 1);
    const otherKit =
      this.brandKits.find((kit) => kit.domainId !== sourceDomain) || this.brandKits[0];
    this.cloneTargetDomainId = otherKit.domainId;
    this.cloneName = `${template.name} — ${otherKit.shopName}`;
    const dialog = this.cloneDialogRef?.nativeElement;
    if (dialog && !dialog.open) {
      this.attachLightDismissFallback(dialog);
      dialog.showModal();
    }
  }

  onCloneStoreChange(): void {
    if (!this.cloneSource) return;
    const kit = this.brandKitFor(this.cloneTargetDomainId);
    const baseName = this.cloneSource.name.split(' — ')[0].trim();
    this.cloneName = `${baseName} — ${kit.shopName}`;
  }

  closeCloneModal(): void {
    this.cloneDialogRef?.nativeElement?.close();
  }

  confirmClone(): void {
    if (!this.cloneSource || this.cloning) return;
    this.cloning = true;
    this.templatesService
      .cloneToStore(this.cloneSource.id, Number(this.cloneTargetDomainId), this.cloneName)
      .subscribe({
        next: (cloned) => {
          this.cloning = false;
          this.closeCloneModal();
          void this.router.navigate(['/marketing/templates', cloned.id, 'edit']);
        },
        error: () => {
          this.cloning = false;
          this.errorMessage = 'Clonarea pe magazinul selectat a eșuat.';
        },
      });
  }

  statusLabel(template: MarketingTemplate): string {
    if (template.status === 'active') return `Publicat v${template.currentVersion}`;
    if (template.status === 'archived') return 'Arhivat';
    return 'Ciornă';
  }

  isStudioTemplate(template: MarketingTemplate): boolean {
    return Boolean(
      template.builderProject && (template.builderProject as any).studioVersion === 1,
    );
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
