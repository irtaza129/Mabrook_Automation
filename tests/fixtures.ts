import { test as base, expect } from '@playwright/test';
import { stubGeolocation } from '../utils/geolocation';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';

interface Fixtures {
  loginPage: LoginPage;
  signupPage: SignupPage;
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
});

export { expect };
