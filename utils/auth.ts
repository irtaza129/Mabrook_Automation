import { expect, type Page } from '@playwright/test';
import type { LoginPage } from '../pages/LoginPage';
import { appears, dismissDialogIfPresent, swal } from './dialogs';
import { env } from './env';

/**
 * Log in as the shared issuer account and wait until the session is real.
 *
 * Success is defined by URL + accessToken, not the "OTP verified" toast —
 * that SweetAlert often flashes or never renders before navigation.
 */
export async function loginAsIssuer(page: Page, loginPage: LoginPage): Promise<void> {
  await loginPage.goto();
  await loginPage.login(env.issuerEmail, env.issuerPassword, env.testOtp);

  await expect(page).toHaveURL(/almabrook\.ca\/?$/, { timeout: 30_000 });
  await expect
    .poll(async () => page.evaluate(() => localStorage.getItem('accessToken')), { timeout: 15_000 })
    .toBeTruthy();

  // Optional post-login toast — dismiss if it appears, ignore if not.
  if (await appears(swal(page), 3_000)) {
    await dismissDialogIfPresent(page);
  }
}
