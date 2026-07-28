import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { Yopmail } from '../../pages/Yopmail';
import { registerAndActivate } from '../../utils/onboard';
import { waitForDialog, confirmDialog } from '../../utils/dialogs';
import { env } from '../../utils/env';

/**
 * The success dialog, as a locator that is allowed to match nothing.
 *
 * The negative tests below need "this dialog did not appear", and
 * `expect(swal(page)).not.toContainText(...)` cannot express that: it waits for
 * the popup to exist before reading its text, so the correct behaviour - no
 * dialog at all - fails on "element not found".
 */
const passwordChanged = (page: Page): Locator =>
  page.locator('.swal2-popup', { hasText: /Password Changed/i });

/**
 * Password recovery: request a link, follow it, set a new password.
 *
 * Every test here registers and activates its own throwaway account, and never
 * touches the shared issuer. That is deliberate and non-negotiable: a recovery
 * test necessarily changes the password it is testing, and doing that to
 * `env.issuerEmail` would invalidate the parked session in `.auth/` and leave
 * the credential in .env wrong for every other spec.
 *
 * It also keeps the failed-login attempts on a disposable account. The site
 * deactivates an account after too many - which is exactly how the shared
 * issuer was lost once already - and `the old password stops working` below
 * deliberately submits a password it expects to be rejected.
 *
 * The emailed token is a JWT that expires 15 minutes after it is issued, so
 * these tests follow through immediately rather than parking a link.
 */
test.describe('Password recovery', () => {
  // A full signup plus two email round-trips per test.
  test.slow();

  test('the login page offers a way in for someone who cannot get in', async ({
    page,
    loginPage,
    recoverPage,
  }) => {
    await loginPage.goto();
    await expect(loginPage.recoverPassword).toBeVisible();

    await loginPage.recoverPassword.click();

    await expect(page).toHaveURL(/\/recoverPassword/);
    await expect(recoverPage.email).toBeVisible();
    await expect(recoverPage.recover).toBeVisible();
  });

  test('a reset request emails a link to the account', async ({ page, mailPage, recoverPage }) => {
    const user = await registerAndActivate(page, mailPage);

    await recoverPage.goto();
    const message = await recoverPage.request(user.email);
    expect(message).toMatch(/reset link sent/i);
    await confirmDialog(page);

    const mailbox = new Yopmail(mailPage);
    await mailbox.open(Yopmail.inboxOf(user.email));
    const link = await mailbox.waitForPasswordResetLink();

    // The link has to point at this app's reset screen and carry a token -
    // a bare /changePassword with no token would be a link to nowhere.
    expect(link).toContain('/changePassword/');
    expect(link.split('/changePassword/')[1]?.length ?? 0).toBeGreaterThan(20);
  });

  /**
   * The whole point of the feature, asserted end to end.
   *
   * Both halves matter and they say different things: that the new password
   * works proves the reset applied, and that the old one does not proves it
   * *replaced* the credential rather than adding a second working one.
   */
  test('the new password works and the old one stops working', async ({
    page,
    mailPage,
    recoverPage,
    loginPage,
  }) => {
    const user = await registerAndActivate(page, mailPage);
    const newPassword = `Reset@${Date.now().toString().slice(-6)}`;

    await recoverPage.goto();
    await recoverPage.request(user.email);
    await confirmDialog(page);

    const mailbox = new Yopmail(mailPage);
    await mailbox.open(Yopmail.inboxOf(user.email));
    await recoverPage.openResetLink(await mailbox.waitForPasswordResetLink());

    await recoverPage.submitNewPassword(newPassword);
    const confirmation = await waitForDialog(page);
    expect(confirmation).toMatch(/Password Changed/i);
    await confirmDialog(page);

    // The old password is refused.
    //
    // Checked BEFORE signing in with the new one, deliberately. Doing it the
    // other way round means trying to tear down a live session first, and
    // clearing localStorage is not enough - the app restores the session and
    // redirects away from /login, so the test never gets a credentials form to
    // type into. Running this while no session has ever existed sidesteps that.
    await loginPage.goto();
    await loginPage.fillCredentials(user.email, user.password);
    await loginPage.submitCredentials();

    await expect(
      loginPage.otp.modal,
      'the password replaced by the reset was still accepted',
    ).toBeHidden({ timeout: 20_000 });
    expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeFalsy();

    // ...and the new one gets all the way in.
    await loginPage.goto();
    await loginPage.login(user.email, newPassword, env.testOtp);
    await expect(page).toHaveURL(/almabrook\.ca\/?$/, { timeout: 30_000 });
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('accessToken')), { timeout: 15_000 })
      .toBeTruthy();
  });

  test('a confirmation that does not match is not accepted', async ({
    page,
    mailPage,
    recoverPage,
  }) => {
    const user = await registerAndActivate(page, mailPage);

    await recoverPage.goto();
    await recoverPage.request(user.email);
    await confirmDialog(page);

    const mailbox = new Yopmail(mailPage);
    await mailbox.open(Yopmail.inboxOf(user.email));
    await recoverPage.openResetLink(await mailbox.waitForPasswordResetLink());

    await recoverPage.submitNewPassword('Mismatch@1234', 'Different@5678');

    // Give the app time to answer, then assert on what it did NOT say.
    //
    // Expressed as "no success dialog exists" rather than `not.toContainText`:
    // that matcher waits for the element first, so when the app correctly shows
    // no dialog at all it fails on "element not found" instead of passing.
    await page.waitForTimeout(8_000);
    await expect(
      passwordChanged(page),
      'the app reported a password change for a confirmation that did not match',
    ).toHaveCount(0);
  });

  /**
   * Recovery is an unauthenticated endpoint that takes an email address, so it
   * is an account-enumeration oracle if it answers differently for an address
   * it knows and one it does not.
   *
   * login.spec.ts documents the same care being taken on the login endpoint,
   * which answers "If the account is registered, you will receive an OTP
   * shortly" rather than confirming the address exists.
   */
  test('does not reveal whether an address is registered', async ({ page, recoverPage }) => {
    await recoverPage.goto();
    const message = await recoverPage.request(`no.such.user.${Date.now()}@yopmail.com`);

    expect(
      message,
      'the recovery form disclosed that this address has no account',
    ).not.toMatch(/not found|does not exist|no account|unregistered|invalid email/i);
  });

  /**
   * A reset token is the only thing standing between a stranger and someone
   * else's password, so a made-up one must not open a usable form.
   */
  test('refuses a reset token it did not issue', async ({ page, recoverPage }) => {
    await page.goto('/changePassword/not-a-real-token', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(6_000);

    const changed = await recoverPage.changePassword.isVisible().catch(() => false);
    if (!changed) return; // refused outright - nothing more to check

    // The form rendered anyway, so the refusal has to come on submit.
    await recoverPage.submitNewPassword('Stranger@1234');
    await page.waitForTimeout(8_000);

    await expect(
      passwordChanged(page),
      'a fabricated reset token was accepted and changed a password',
    ).toHaveCount(0);
  });
});
