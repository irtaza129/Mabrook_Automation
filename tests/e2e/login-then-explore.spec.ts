import { test, expect } from '../fixtures';
import { swal, confirmDialog } from '../../utils/dialogs';
import { env } from '../../utils/env';

/**
 * Logs in with the normal issuer flow, then opens Playwright Inspector and
 * stays on the first authenticated screen so you can click through (e.g.
 * Create Project) by hand while the agent tracks the steps.
 *
 *   npm run explore:login
 *
 * In the Inspector: use Record if you want selectors generated; click Resume
 * when you are done exploring (that ends the run).
 */
test('login then explore manually', async ({ page, loginPage }) => {
  // Stay open while you explore; Inspector Resume ends the run.
  test.setTimeout(0);

  await loginPage.goto();

  await loginPage.fillCredentials(env.issuerEmail, env.issuerPassword);
  await loginPage.submitCredentials();

  await expect(swal(page)).toContainText('OTP sent successfully');
  await confirmDialog(page);

  await loginPage.otp.waitUntilReady();
  await loginPage.otp.enterCode(env.testOtp);
  await expect(loginPage.otp.verify).toBeEnabled();
  await loginPage.otp.submit();

  await expect(swal(page)).toContainText('OTP verified successfully');

  await expect(page).toHaveURL(/almabrook\.ca\/?$/, { timeout: 30_000 });
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeTruthy();

  // Clear any leftover success toast so the dashboard is clickable.
  if (await swal(page).isVisible().catch(() => false)) {
    await confirmDialog(page).catch(() => {});
  }

  // First screen after login — Inspector stays open; you drive from here.
  await page.pause();
});
