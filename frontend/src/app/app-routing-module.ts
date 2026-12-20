import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { LayoutComponent } from './layout/layout.component';
import { LoginComponent } from './auth/components/login/login.component';
import { AuthGuard } from './auth/guards/auth.guard';

const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in · MailPal',
    component: LoginComponent
  },
  {
    path: 'unsubscribe/:token',
    title: 'Dezabonare',
    loadComponent: () =>
      import('./pages/marketing/unsubscribe/unsubscribe.component').then(
        (module) => module.UnsubscribeComponent,
      ),
  },
  {
    path: '',
    component: LayoutComponent,
    canActivate: [AuthGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        title: 'Dashboard · MailPal',
        loadComponent: () =>
          import('./pages/dashboard/dashboard.component').then(
            (module) => module.DashboardComponent,
          ),
      },
      {
        path: 'emails',
        title: 'Emails · MailPal',
        loadComponent: () =>
          import('./pages/emails/emails.component').then((module) => module.EmailsComponent),
      },
      {
        path: 'customers',
        title: 'Customers · MailPal',
        loadComponent: () =>
          import('./pages/customers/customers.component').then(
            (module) => module.CustomersComponent,
          ),
      },
      {
        path: 'import',
        title: 'Import · MailPal',
        loadComponent: () =>
          import('./pages/import/import.component').then((module) => module.ImportComponent),
      },
      {
        path: 'verification',
        title: 'Validation · MailPal',
        loadComponent: () =>
          import('./pages/verification/verification.component').then(
            (module) => module.VerificationComponent,
          ),
      },
      {
        path: 'marketing/templates',
        title: 'Templates · MailPal',
        loadComponent: () =>
          import('./pages/marketing/template-library/template-library.component').then(
            (module) => module.TemplateLibraryComponent,
          ),
      },
      {
        path: 'marketing/campaigns',
        title: 'Campaigns · MailPal',
        loadComponent: () =>
          import('./pages/marketing/campaigns/campaigns.component').then(
            (module) => module.CampaignsComponent,
          ),
      },
      {
        path: 'marketing/events',
        title: 'Delivery events · MailPal',
        loadComponent: () =>
          import('./pages/marketing/events/marketing-events.component').then(
            (module) => module.MarketingEventsComponent,
          ),
      },
      {
        path: 'marketing/consent',
        title: 'Consent & recovery · MailPal',
        loadComponent: () =>
          import('./pages/marketing/consent/marketing-consent.component').then(
            (module) => module.MarketingConsentComponent,
          ),
      },
      {
        path: 'marketing/templates/:id/edit',
        title: 'Edit template · MailPal',
        canDeactivate: [(page: { canLeave(): Promise<boolean> }) => page.canLeave()],
        loadComponent: () =>
          import('./pages/marketing/template-editor/template-editor.component').then(
            (module) => module.TemplateEditorComponent,
          ),
      },
    ]
  },
  { path: '**', redirectTo: 'login' }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
