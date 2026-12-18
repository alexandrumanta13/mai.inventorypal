import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  MarketingTemplate,
  MarketingTemplatesService,
} from '../../../services/marketing-templates.service';

@Component({
  selector: 'app-template-library',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './template-library.component.html',
  styleUrl: './template-library.component.scss',
})
export class TemplateLibraryComponent implements OnInit {
  templates: MarketingTemplate[] = [];
  loading = true;
  creating = false;
  createOpen = false;
  newTemplateName = '';
  errorMessage = '';

  constructor(
    private readonly templatesService: MarketingTemplatesService,
    private readonly router: Router,
  ) {}

  ngOnInit(): void {
    this.loadTemplates();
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
        this.errorMessage = 'Template library could not be loaded.';
        this.loading = false;
      },
    });
  }

  createTemplate(): void {
    const name = this.newTemplateName.trim();
    if (!name || this.creating) return;

    this.creating = true;
    this.templatesService.create(name).subscribe({
      next: (template) => {
        this.creating = false;
        this.createOpen = false;
        this.newTemplateName = '';
        void this.router.navigate(['/marketing/templates', template.id, 'edit']);
      },
      error: () => {
        this.errorMessage = 'Template could not be created.';
        this.creating = false;
      },
    });
  }

  statusLabel(template: MarketingTemplate): string {
    if (template.status === 'active') return `Published v${template.currentVersion}`;
    if (template.status === 'archived') return 'Archived';
    return 'Draft';
  }
}
