import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import {
  MarketingAudienceFilter,
  MarketingAudiencePreview,
  MarketingCampaign,
  MarketingCampaignRecipient,
  MarketingCampaignsService,
  MarketingDryRunResult,
} from '../../../services/marketing-campaigns.service';
import {
  MarketingTemplate,
  MarketingTemplatesService,
} from '../../../services/marketing-templates.service';

@Component({
  selector: 'app-campaigns',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './campaigns.component.html',
  styleUrl: './campaigns.component.scss',
})
export class CampaignsComponent implements OnInit {
  campaigns: MarketingCampaign[] = [];
  templates: MarketingTemplate[] = [];
  recipients: MarketingCampaignRecipient[] = [];
  selectedCampaign: MarketingCampaign | null = null;
  preview: MarketingAudiencePreview | null = null;
  dryRunResult: MarketingDryRunResult | null = null;

  filter: MarketingAudienceFilter = this.defaultFilter();
  loading = true;
  actionLoading = false;
  createOpen = false;
  newCampaignName = '';
  newCampaignTemplateId: number | null = null;
  errorMessage = '';
  successMessage = '';

  constructor(
    private readonly campaignsService: MarketingCampaignsService,
    private readonly templatesService: MarketingTemplatesService,
  ) {}

  ngOnInit(): void {
    this.loadWorkspace();
  }

  loadWorkspace(preferredCampaignId?: number): void {
    this.loading = true;
    this.clearMessages();
    forkJoin({
      campaigns: this.campaignsService.list(),
      templates: this.templatesService.list(),
    }).subscribe({
      next: ({ campaigns, templates }) => {
        this.campaigns = campaigns;
        this.templates = templates.filter(
          (template) => template.status === 'active' && template.currentVersion > 0,
        );
        const selectedId = preferredCampaignId || this.selectedCampaign?.id || campaigns[0]?.id;
        const selected = campaigns.find((campaign) => campaign.id === selectedId) || null;
        this.selectCampaign(selected);
        if (!this.newCampaignTemplateId && this.templates.length) {
          this.newCampaignTemplateId = this.templates[0].id;
        }
        this.loading = false;
      },
      error: () => {
        this.errorMessage = 'Campaign workspace could not be loaded.';
        this.loading = false;
      },
    });
  }

  selectCampaign(campaign: MarketingCampaign | null): void {
    this.selectedCampaign = campaign;
    this.preview = null;
    this.dryRunResult = null;
    this.recipients = [];
    this.filter = campaign?.audienceFilter
      ? { ...campaign.audienceFilter }
      : this.defaultFilter();
    if (campaign?.snapshotAt) this.loadRecipients();
  }

  createCampaign(): void {
    const name = this.newCampaignName.trim();
    if (!name || !this.newCampaignTemplateId || this.actionLoading) return;
    this.actionLoading = true;
    this.clearMessages();
    this.campaignsService.create(name, this.newCampaignTemplateId).subscribe({
      next: (campaign) => {
        this.actionLoading = false;
        this.createOpen = false;
        this.newCampaignName = '';
        this.successMessage = 'Campaign draft created.';
        this.loadWorkspace(campaign.id);
      },
      error: (error) => this.handleError(error, 'Campaign could not be created.'),
    });
  }

  previewAudience(): void {
    if (!this.selectedCampaign || this.actionLoading) return;
    this.actionLoading = true;
    this.clearMessages();
    this.campaignsService.preview(this.selectedCampaign.id, this.cleanFilter()).subscribe({
      next: (preview) => {
        this.preview = preview;
        this.actionLoading = false;
      },
      error: (error) => this.handleError(error, 'Audience preview failed.'),
    });
  }

  createSnapshot(): void {
    if (!this.selectedCampaign || !this.preview || this.actionLoading) return;
    this.actionLoading = true;
    this.clearMessages();
    this.campaignsService.snapshot(this.selectedCampaign.id, this.cleanFilter()).subscribe({
      next: (result) => {
        this.selectedCampaign = result.campaign;
        this.replaceCampaign(result.campaign);
        this.preview = result.preview;
        this.successMessage = `${result.snapshotCount.toLocaleString()} recipients frozen in the audience snapshot.`;
        this.actionLoading = false;
        this.loadRecipients();
      },
      error: (error) => this.handleError(error, 'Audience snapshot could not be created.'),
    });
  }

  runDryRun(): void {
    if (!this.selectedCampaign?.snapshotAt || this.actionLoading) return;
    this.actionLoading = true;
    this.clearMessages();
    this.campaignsService.dryRun(this.selectedCampaign.id).subscribe({
      next: (result) => {
        this.dryRunResult = result;
        this.successMessage = `Dry-run complete: ${result.simulated.toLocaleString()} simulated, ${result.suppressed.toLocaleString()} suppressed, 0 delivered.`;
        this.actionLoading = false;
        this.refreshSelectedCampaign();
      },
      error: (error) => this.handleError(error, 'Dry-run failed.'),
    });
  }

  loadRecipients(): void {
    if (!this.selectedCampaign) return;
    this.campaignsService.recipients(this.selectedCampaign.id, 1, 50).subscribe({
      next: (result) => (this.recipients = result.rows),
      error: () => (this.errorMessage = 'Recipient audit could not be loaded.'),
    });
  }

  statusLabel(status: string): string {
    return status.replace(/_/g, ' ');
  }

  snapshotLocked(): boolean {
    return Boolean(this.selectedCampaign?.snapshotAt);
  }

  private refreshSelectedCampaign(): void {
    if (!this.selectedCampaign) return;
    this.campaignsService.get(this.selectedCampaign.id).subscribe({
      next: (campaign) => {
        this.selectedCampaign = campaign;
        this.replaceCampaign(campaign);
        this.loadRecipients();
      },
      error: () => (this.errorMessage = 'Campaign state could not be refreshed.'),
    });
  }

  private replaceCampaign(campaign: MarketingCampaign): void {
    this.campaigns = this.campaigns.map((item) =>
      item.id === campaign.id ? campaign : item,
    );
  }

  private cleanFilter(): MarketingAudienceFilter {
    return {
      emailDomain: this.filter.emailDomain?.trim() || undefined,
      acquisitionSource: this.filter.acquisitionSource?.trim() || undefined,
      minQualityScore: Number(this.filter.minQualityScore || 0),
      customerOnly: Boolean(this.filter.customerOnly),
      marketingPermission: this.filter.marketingPermission || undefined,
      limit: Math.min(10000, Math.max(1, Number(this.filter.limit || 1000))),
    };
  }

  private defaultFilter(): MarketingAudienceFilter {
    return {
      emailDomain: '',
      acquisitionSource: '',
      minQualityScore: 60,
      customerOnly: true,
      marketingPermission: '',
      limit: 1000,
    };
  }

  private clearMessages(): void {
    this.errorMessage = '';
    this.successMessage = '';
  }

  private handleError(error: any, fallback: string): void {
    this.errorMessage = error?.error?.message || fallback;
    this.actionLoading = false;
  }
}
