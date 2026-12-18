import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { LayoutComponent } from './layout/layout.component';
import { LoginComponent } from './auth/components/login/login.component';
import { AuthGuard } from './auth/guards/auth.guard';

const routes: Routes = [
  {
    path: 'login',
    component: LoginComponent
  },
  {
    path: 'unsubscribe/:token',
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
        loadComponent: () =>
          import('./pages/dashboard/dashboard.component').then(
            (module) => module.DashboardComponent,
          ),
      },
      {
        path: 'emails',
        loadComponent: () =>
          import('./pages/emails/emails.component').then((module) => module.EmailsComponent),
      },
      {
        path: 'customers',
        loadComponent: () =>
          import('./pages/customers/customers.component').then(
            (module) => module.CustomersComponent,
          ),
      },
      {
        path: 'import',
        loadComponent: () =>
          import('./pages/import/import.component').then((module) => module.ImportComponent),
      },
      {
        path: 'verification',
        loadComponent: () =>
          import('./pages/verification/verification.component').then(
            (module) => module.VerificationComponent,
          ),
      },
      {
        path: 'marketing/templates',
        loadComponent: () =>
          import('./pages/marketing/template-library/template-library.component').then(
            (module) => module.TemplateLibraryComponent,
          ),
      },
      {
        path: 'marketing/campaigns',
        loadComponent: () =>
          import('./pages/marketing/campaigns/campaigns.component').then(
            (module) => module.CampaignsComponent,
          ),
      },
      {
        path: 'marketing/events',
        loadComponent: () =>
          import('./pages/marketing/events/marketing-events.component').then(
            (module) => module.MarketingEventsComponent,
          ),
      },
      {
        path: 'marketing/consent',
        loadComponent: () =>
          import('./pages/marketing/consent/marketing-consent.component').then(
            (module) => module.MarketingConsentComponent,
          ),
      },
      {
        path: 'marketing/templates/:id/edit',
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
