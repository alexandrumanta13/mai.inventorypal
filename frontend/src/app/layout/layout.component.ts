import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../auth/services/auth.service';

@Component({
  selector: 'app-layout',
  standalone: false,
  templateUrl: './layout.component.html',
  styleUrls: ['./layout.component.scss']
})
export class LayoutComponent {
  /** Only matters on small screens; the sidebar is always visible on desktop. */
  sidebarOpen = false;

  // Grouped in the order an address travels: collected, cleaned, sent.
  readonly navigation = [
    {
      label: '',
      items: [
        { path: '/dashboard', label: 'Dashboard', icon: 'M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z' },
      ],
    },
    {
      label: 'Contacts',
      items: [
        { path: '/emails', label: 'Emails', icon: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3.5 6.5 12 13l8.500-6.500' },
        { path: '/customers', label: 'Customers', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20a7.500 7.500 0 0 1 15 0' },
      ],
    },
    {
      label: 'List quality',
      items: [
        { path: '/import', label: 'Import', icon: 'M12 4v11M7.500 10.500 12 15l4.500-4.500M4 19.500h16' },
        { path: '/verification', label: 'Validation', icon: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM8.500 12.300l2.400 2.400 4.800-5' },
      ],
    },
    {
      label: 'Marketing',
      items: [
        { path: '/marketing/campaigns', label: 'Campaigns', icon: 'M21 3 10.500 13.500M21 3l-6.500 18-4-7.500L3 9.500z' },
        { path: '/marketing/templates', label: 'Templates', icon: 'M4 4h16v16H4zM4 9h16M10 9v11' },
        { path: '/marketing/events', label: 'Delivery events', icon: 'M3 12h4l3-7 4 14 3-7h4' },
        { path: '/marketing/consent', label: 'Consent & recovery', icon: 'M12 21s7.500-3 7.500-9.500V6L12 3 4.500 6v5.500C4.500 18 12 21 12 21zM9 11.500l2.200 2.200 4-4.200' },
      ],
    },
  ];

  constructor(
    public authService: AuthService,
    private readonly router: Router,
  ) {}

  /** The template editor needs the whole screen; its own back link leads out. */
  get fullscreen(): boolean {
    return /^\/marketing\/templates\/\d+\/edit/.test(this.router.url);
  }

  logout(): void {
    this.authService.logout();
  }

  /** Returns nothing on purpose: a `false` from the template would cancel Escape for open dialogs. */
  closeSidebar(): void {
    this.sidebarOpen = false;
  }
}
