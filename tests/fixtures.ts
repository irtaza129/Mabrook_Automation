import { test as base, expect } from '@playwright/test';
import { stubGeolocation } from '../utils/geolocation';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';
import { Yopmail } from '../pages/Yopmail';
import { KycPage } from '../pages/KycPage';

interface Fixtures {
  loginPage: LoginPage;
  signupPage: SignupPage;
  mailbox: Yopmail;
  kycPage: KycPage;
  /** A second tab for reading Yopmail (different origin from the app). */
  mailPage: import('@playwright/test').Page;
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
});

export { expect }; // export for test cases
