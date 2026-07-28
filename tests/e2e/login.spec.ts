import { test, expect } from '../fixtures';
import { swal, waitForDialog, confirmDialog } from '../../utils/dialogs';
import { env } from '../../utils/env';

test.beforeEach(async ({ loginPage }) => {
  await loginPage.goto();
});

test('logs in with valid credentials and OTP', async ({ page, loginPage }) => {
  await loginPage.fillCredentials(env.issuerEmail, env.issuerPassword);
  await loginPage.submitCredentials();

  await expect(swal(page)).toContainText('OTP sent successfully');
  await confirmDialog(page);

  await loginPage.otp.waitUntilReady();
  await loginPage.otp.enterCode(env.testOtp);
  await expect(loginPage.otp.verify).toBeEnabled();
  await loginPage.otp.submit();

  // Deliberately not asserting the "OTP verified successfully" toast: it races
  // the navigation that follows it, so it often flashes past or never paints -
  // see utils/auth.ts, which defines success the same way this test does. The
  // URL and the token below are the durable evidence, and they say more.

  // Lands on the authenticated home page with a session token.
  await expect(page).toHaveURL(/almabrook\.ca\/?$/, { timeout: 30_000 });
  const token = await page.evaluate(() => localStorage.getItem('accessToken'));
  expect(token).toBeTruthy();

  await page.screenshot({ path: 'artifacts/logged-in.png' });
});

test('keeps submit disabled until credentials are entered', async ({ loginPage }) => {
  await expect(loginPage.submit).toBeDisabled();
});

/**
 * Deliberately not the issuer account: the site enforces a password attempt
 * policy, and repeated bad passwords would lock the shared test credentials.
 *
 * The API does not disclose whether the address exists - it answers "If the
 * account is registered, you will receive an OTP shortly" with nextStep 0 - so
 * the only observable outcome is that the flow does not advance. There is no
 * error dialog to assert on.
 */
test('does not advance past login for an unregistered account', async ({ page, loginPage }) => {
  await loginPage.fillCredentials(`no.such.user.${Date.now()}@yopmail.com`, 'WrongPassword@123');
  await loginPage.submitCredentials();

  await expect(loginPage.otp.modal).toBeHidden();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeFalsy();
});

test('rejects an incorrect OTP', async ({ page, loginPage }) => {
  await loginPage.fillCredentials(env.issuerEmail, env.issuerPassword);
  await loginPage.submitCredentials();
  await loginPage.dismissOtpSentToast();

  await loginPage.otp.waitUntilReady();
  await loginPage.otp.enterCode('000000');
  await loginPage.otp.submit();

  const message = await waitForDialog(page);
  expect(message).not.toContain('verified successfully');
  await expect(page).not.toHaveURL(/almabrook\.ca\/?$/);
});
