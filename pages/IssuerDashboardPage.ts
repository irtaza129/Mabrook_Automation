import type { Locator, Page } from '@playwright/test';
import { dismissDialogIfPresent, dismissOptionalDashboardDialogs } from '../utils/dialogs';

/**
 * Post-login issuer shell: public header profile menu, then the issuer
 * sidebar once Dashboard is opened.
 */
export class IssuerDashboardPage {
  readonly profileMenu: Locator;
  readonly dashboardOption: Locator;
  readonly sidebar: Locator;
  readonly projectManagement: Locator;
  readonly createNewProject: Locator;

  constructor(private readonly page: Page) {
    this.profileMenu = page
      .getByRole('button', { name: /Jawad Issuer/i })
      .or(page.locator('header, nav, .navbar, .topbar').getByRole('button').filter({ hasText: /Issuer/i }))
      .first();

    this.dashboardOption = page.getByRole('link', { name: /^Dashboard$/i });

    this.sidebar = page.locator('aside, .sidebar, .side-menu, #sidebar, .left-menu, section').filter({
      hasText: /My KYC|Project Management|Approved User/i,
    }).first();

    this.projectManagement = page.getByRole('link', { name: /Project Management/i });
    this.createNewProject = page.getByRole('button', { name: /\+?\s*Create New Project/i });
  }

  async openProfileMenu(): Promise<void> {
    await dismissOptionalDashboardDialogs(this.page);
    await this.profileMenu.click();
    await this.dashboardOption.waitFor({ state: 'visible', timeout: 15_000 });
  }

  async goToDashboard(): Promise<void> {
    await this.dashboardOption.click();
    await this.page.waitForURL(/project_management|dashboard|issuer/i, { timeout: 30_000 }).catch(() => {});
    await dismissOptionalDashboardDialogs(this.page);
  }

  async ensureSidebarExpanded(): Promise<void> {
    await dismissDialogIfPresent(this.page);
    if (await this.projectManagement.isVisible().catch(() => false)) return;

    const toggle = this.sidebar.getByRole('button').first()
      .or(this.page.locator('section').filter({ hasText: /Approved UserHomeMy KYC/i }).getByRole('button').first());

    if (await toggle.isVisible().catch(() => false)) {
      await toggle.click();
    }
  }

  async openProjectManagement(): Promise<void> {
    await dismissOptionalDashboardDialogs(this.page);
    await this.ensureSidebarExpanded();
    await this.projectManagement.click();
    await this.page.waitForURL(/project_management/i, { timeout: 30_000 });
    await dismissOptionalDashboardDialogs(this.page);
    await this.createNewProject.waitFor({ state: 'visible', timeout: 15_000 });
  }

  /** Profile → Dashboard → Project Management. */
  async navigateToProjectManagement(): Promise<void> {
    await this.openProfileMenu();
    await this.goToDashboard();
    await dismissOptionalDashboardDialogs(this.page);

    if (await this.createNewProject.isVisible().catch(() => false)) return;

    await this.openProjectManagement();
  }
}
