import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import {
  MarketingConsentCurrentState,
  MarketingConsentDetail,
  MarketingConsentEvent,
  MarketingConsentService,
  MarketingConsentState,
  MarketingConsentSummary,
  MarketingCustomerRecovery,
  MarketingCustomerRecoverySummary,
  MarketingRecoveryAttribution,
} from '../../../services/marketing-consent.service';

type WorkspaceView = 'consent' | 'recoveries';

@Component({
  selector: 'app-marketing-consent',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './marketing-consent.component.html',
  styleUrl: './marketing-consent.component.scss',
})
export class MarketingConsentComponent implements OnInit {
  activeView: WorkspaceView = 'consent';
  consentSummary: MarketingConsentSummary = {
    totalEmails: 0,
    marked: 0,
    unmarked: 0,
    byState: {},
    bySource: {},
    byShop: {},
    byPolicyVersion: {},
  };
  recoverySummary: MarketingCustomerRecoverySummary = {
    total: 0,
    last30Days: 0,
    byShop: {},
    byAttribution: {},
  };

  consentRows: MarketingConsentCurrentState[] = [];
  consentTotal = 0;
  consentPage = 1;
  consentLimit = 25;
  consentSearch = '';
  consentState: MarketingConsentState | '' = '';
  consentShop = '';

  recoveryRows: MarketingCustomerRecovery[] = [];
  recoveryTotal = 0;
  recoveryPage = 1;
  recoveryLimit = 25;
  recoverySearch = '';
  recoveryShop = '';
  recoveryAttribution: MarketingRecoveryAttribution | '' = '';

  selectedConsent: MarketingConsentDetail | null = null;
  selectedHistory: MarketingConsentEvent[] = [];
  summaryLoading = true;
  tableLoading = true;
  detailLoading = false;
  errorMessage = '';

  readonly consentStates: Array<{ value: MarketingConsentState; label: string }> = [
    { value: 'consented', label: 'Consented' },
    { value: 'existing_customer_basis', label: 'Customer basis' },
    { value: 'not_consented', label: 'Not consented' },
    { value: 'objected', label: 'Objected' },
    { value: 'unsubscribed', label: 'Unsubscribed' },
    { value: 'legacy_unverified', label: 'Legacy unverified' },
    { value: 'unknown', label: 'Unknown marker' },
  ];

  constructor(private readonly consentService: MarketingConsentService) {}

  ngOnInit(): void {
    this.refreshAll();
  }

  refreshAll(): void {
    this.summaryLoading = true;
    this.errorMessage = '';
    forkJoin({
      consent: this.consentService.summary(),
      recovery: this.consentService.recoverySummary(),
    }).subscribe({
      next: ({ consent, recovery }) => {
        this.consentSummary = consent;
        this.recoverySummary = recovery;
        this.summaryLoading = false;
        this.loadActiveView();
      },
      error: () => this.handleError('Marketing consent analytics could not be loaded.'),
    });
  }

  selectView(view: WorkspaceView): void {
    if (this.activeView === view) return;
    this.activeView = view;
    this.closeDetail();
    this.loadActiveView();
  }

  applyConsentFilters(): void {
    this.consentPage = 1;
    this.loadConsent();
  }

  clearConsentFilters(): void {
    this.consentSearch = '';
    this.consentState = '';
    this.consentShop = '';
    this.consentPage = 1;
    this.loadConsent();
  }

  applyRecoveryFilters(): void {
    this.recoveryPage = 1;
    this.loadRecoveries();
  }

  clearRecoveryFilters(): void {
    this.recoverySearch = '';
    this.recoveryShop = '';
    this.recoveryAttribution = '';
    this.recoveryPage = 1;
    this.loadRecoveries();
  }

  openConsent(row: MarketingConsentCurrentState): void {
    this.detailLoading = true;
    this.selectedConsent = null;
    this.selectedHistory = [];
    forkJoin({
      detail: this.consentService.detail(row.emailId, row.shopDomain || undefined),
      history: this.consentService.history(row.emailId, row.shopDomain || undefined),
    }).subscribe({
      next: ({ detail, history }) => {
        this.selectedConsent = detail;
        this.selectedHistory = history;
        this.detailLoading = false;
      },
      error: () => {
        this.detailLoading = false;
        this.errorMessage = 'Consent evidence could not be loaded.';
      },
    });
  }

  closeDetail(): void {
    this.selectedConsent = null;
    this.selectedHistory = [];
    this.detailLoading = false;
  }

  previousConsentPage(): void {
    if (this.consentPage <= 1 || this.tableLoading) return;
    this.consentPage -= 1;
    this.loadConsent();
  }

  nextConsentPage(): void {
    if (this.consentPage * this.consentLimit >= this.consentTotal || this.tableLoading) return;
    this.consentPage += 1;
    this.loadConsent();
  }

  previousRecoveryPage(): void {
    if (this.recoveryPage <= 1 || this.tableLoading) return;
    this.recoveryPage -= 1;
    this.loadRecoveries();
  }

  nextRecoveryPage(): void {
    if (this.recoveryPage * this.recoveryLimit >= this.recoveryTotal || this.tableLoading) return;
    this.recoveryPage += 1;
    this.loadRecoveries();
  }

  stateCount(state: MarketingConsentState): number {
    return this.consentSummary.byState[state] || 0;
  }

  label(value: string | null | undefined): string {
    if (!value) return 'Not recorded';
    return value.replace(/_/g, ' ');
  }

  consentShops(): string[] {
    return Object.keys(this.consentSummary.byShop).filter((shop) => shop !== 'unknown').sort();
  }

  recoveryShops(): string[] {
    return Object.keys(this.recoverySummary.byShop).filter((shop) => shop !== 'unknown').sort();
  }

  consentRangeStart(): number {
    return this.consentRows.length ? (this.consentPage - 1) * this.consentLimit + 1 : 0;
  }

  consentRangeEnd(): number {
    return (this.consentPage - 1) * this.consentLimit + this.consentRows.length;
  }

  recoveryRangeStart(): number {
    return this.recoveryRows.length ? (this.recoveryPage - 1) * this.recoveryLimit + 1 : 0;
  }

  recoveryRangeEnd(): number {
    return (this.recoveryPage - 1) * this.recoveryLimit + this.recoveryRows.length;
  }

  private loadActiveView(): void {
    if (this.activeView === 'consent') this.loadConsent();
    else this.loadRecoveries();
  }

  private loadConsent(): void {
    this.tableLoading = true;
    this.errorMessage = '';
    this.consentService.list({
      search: this.consentSearch,
      state: this.consentState,
      shopDomain: this.consentShop,
      page: this.consentPage,
      limit: this.consentLimit,
    }).subscribe({
      next: (result) => {
        this.consentRows = result.rows;
        this.consentTotal = result.total;
        this.consentPage = result.page;
        this.consentLimit = result.limit;
        this.tableLoading = false;
      },
      error: () => this.handleError('Consent ledger could not be loaded.'),
    });
  }

  private loadRecoveries(): void {
    this.tableLoading = true;
    this.errorMessage = '';
    this.consentService.recoveries({
      search: this.recoverySearch,
      shopDomain: this.recoveryShop,
      attributionStatus: this.recoveryAttribution,
      page: this.recoveryPage,
      limit: this.recoveryLimit,
    }).subscribe({
      next: (result) => {
        this.recoveryRows = result.rows;
        this.recoveryTotal = result.total;
        this.recoveryPage = result.page;
        this.recoveryLimit = result.limit;
        this.tableLoading = false;
      },
      error: () => this.handleError('Recovered customer history could not be loaded.'),
    });
  }

  private handleError(message: string): void {
    this.errorMessage = message;
    this.summaryLoading = false;
    this.tableLoading = false;
  }
}
