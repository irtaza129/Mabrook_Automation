import { test as base, expect } from '@playwright/test';
import { stubGeolocation } from '../utils/geolocation';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';
import { Yopmail } from '../pages/Yopmail';
import { KycPage } from '../pages/KycPage';
import { IssuerDashboardPage } from '../pages/IssuerDashboardPage';
import { CreateProjectPage } from '../pages/CreateProjectPage';
import { SettingsPage } from '../pages/SettingsPage';
import { RecoverPasswordPage } from '../pages/RecoverPasswordPage';

interface Fixtures {
  loginPage: LoginPage;
  signupPage: SignupPage;
  recoverPage: RecoverPasswordPage;
  mailbox: Yopmail;
  kycPage: KycPage;
  settingsPage: SettingsPage;
  /** A second tab for reading Yopmail (different origin from the app). */
  mailPage: import('@playwright/test').Page;
  issuerDashboard: IssuerDashboardPage;
  createProject: CreateProjectPage;
}

export const test = base.extend<Fixtures>({
  context: async ({ context }, use) => {
    // Every page runs a geolocation check on load and on submit; a failing one
    // raises a modal whose backdrop swallows clicks on the form beneath it.
    await stubGeolocation(context);
    await use(context);
  },

  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },

  signupPage: async ({ page }, use) => {
    await use(new SignupPage(page));
  },

  recoverPage: async ({ page }, use) => {
    await use(new RecoverPasswordPage(page));
  },

  // A separate tab for Yopmail, so the app page keeps its session.
  mailPage: async ({ context }, use) => {
    const page = await context.newPage();
    await use(page);
    await page.close();
  },

  mailbox: async ({ mailPage }, use) => {
    await use(new Yopmail(mailPage));
  },

  kycPage: async ({ page }, use) => {
    await use(new KycPage(page));
  },

  issuerDashboard: async ({ page }, use) => {
    await use(new IssuerDashboardPage(page));
  },

  createProject: async ({ page }, use) => {
    await use(new CreateProjectPage(page));
  },

  settingsPage: async ({ page }, use) => {
    await use(new SettingsPage(page));
  },
});

export { expect };
