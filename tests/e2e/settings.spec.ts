import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import type { SettingsPage } from '../../pages/SettingsPage';
import { swal, confirmDialog, appears } from '../../utils/dialogs';
import { env } from '../../utils/env';

/**
 * /settings for the issuer account.
 *
 * These run on the session parked by the `setup` project, so nothing here has
 * to drive a login - see tests/auth.setup.ts.
 */
test.describe('Settings', () => {
  test.beforeEach(async ({ settingsPage }) => {
    await settingsPage.goto();
  });

  test('shows the signed-in issuer account', async ({ page, settingsPage }) => {
    await expect(settingsPage.heading).toBeVisible();
    await expect(settingsPage.memberId).toBeVisible();

    // The page is rendered from the session, so it must be jawad's.
    await expect(settingsPage.field('emailInput')).toHaveValue(env.issuerEmail);
    await expect(page.getByText('Active')).toBeVisible();
  });

  test('opens each tab', async ({ settingsPage }) => {
    // react-bootstrap tabs: role="tab", not role="button".
    await settingsPage.openTab('Business Details');
    await expect(settingsPage.activePane).toContainText('Company Name');

    await settingsPage.openTab('Password and Security');
    await expect(settingsPage.currentPassword).toBeVisible();
    await expect(settingsPage.changePassword).toBeVisible();

    await settingsPage.openTab('Manage Notification');
    await expect(settingsPage.activePane).toContainText('In App');

    await settingsPage.openTab('Personal Details');
    await expect(settingsPage.field('firstNameInput')).toBeVisible();
  });

  test('renders personal details read-only until a field is unlocked', async ({ settingsPage }) => {
    // Every text field starts disabled; the free-text ones do not.
    await expect(settingsPage.field('streetNumberInput')).toBeDisabled();
    await expect(settingsPage.field('postalCodeInput')).toBeDisabled();
    await expect(settingsPage.field('bioInput')).toBeEnabled();

    await settingsPage.editField('streetNumberInput');

    await expect(settingsPage.field('streetNumberInput')).toBeEnabled();
    // Unlocking one field must not unlock its neighbours.
    await expect(settingsPage.field('postalCodeInput')).toBeDisabled();
  });

  test('identity fields are not editable', async ({ settingsPage }) => {
    // Name and email have no pencil: they are fixed by KYC, and email changes
    // go through the separate verify-by-email button instead.
    await expect(settingsPage.field('firstNameInput')).toBeDisabled();
    await expect(settingsPage.field('lastNameInput')).toBeDisabled();
    await expect(settingsPage.field('emailInput')).toBeDisabled();
  });

  /**
   * KNOWN DEFECT - saving Personal Details reports a failure for a write that
   * succeeded.
   *
   * PUT /v2/users/{id} persists the change and *then* answers 500 with
   *   {"message":"kyc_ms error: Error 409: Level basic-kyb-level is read-only"}
   * because it also pushes the profile at the KYC microservice, which refuses
   * to re-write an approved KYB level. The UI prints that string verbatim.
   *
   * Three separate problems, worst first:
   *   1. The write lands but the user is told it failed, so the only way to
   *      learn the truth is to reload. A save is either applied or not.
   *   2. An upstream 409 is re-thrown as a 500 - a conflict the server knows
   *      about, reported as a server fault.
   *   3. "kyc_ms error: Error 409: Level basic-kyb-level is read-only" names an
   *      internal service and its levels to whoever is reading the screen.
   *
   * Same shape as the /investor/dashboard defect: a known, expressible outcome
   * escaping as a raw 500. Pinned here so it cannot regress silently; delete
   * this and enable `the fix` once PUT /v2/users/{id} behaves.
   */
  test('documents the 500 returned for a personal detail that did save', async ({
    page,
    settingsPage,
  }) => {
    const save = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && /\/v2\/users\/[a-f0-9]{24}$/.test(response.url()),
      { timeout: 30_000 },
    );

    const original = await settingsPage.valueOf('streetNumberInput');
    const updated = String(Date.now()).slice(-5);

    try {
      await settingsPage.setField('streetNumberInput', updated);
      await settingsPage.submit();

      const response = await save;
      expect(
        response.status(),
        'PUT /v2/users/{id} no longer answers 500 - if this is the fix, delete this test ' +
          'and enable "the fix" below.',
      ).toBe(500);
      expect(await response.text()).toContain('kyc_ms error: Error 409');

      // The raw upstream message, straight through to the user.
      await expect(swal(page)).toContainText('kyc_ms error');
      await expect(swal(page)).toContainText('basic-kyb-level is read-only');
      await confirmDialog(page);

      // ...and yet the value is committed. This is the damaging half: the report
      // and the database disagree.
      await settingsPage.goto();
      await expect(
        settingsPage.field('streetNumberInput'),
        'the write was reported as a failure but persisted anyway',
      ).toHaveValue(updated);
    } finally {
      // Put the shared account back the way we found it.
      //
      // In `finally` because this test writes to the only issuer account the
      // suite has, and `app` retries twice. Restoring on the success path alone
      // meant any failure above left the field holding a timestamp - which the
      // next run would read as `original` and then faithfully restore to, so the
      // account drifted a little further every time this test broke.
      await restore(page, settingsPage, original);
    }
  });

  /**
   * Undo the write above, reporting softly.
   *
   * Soft, because this runs in a `finally`: a throw here would replace whatever
   * actually failed in the test body with a confusing cleanup error. A soft
   * failure still turns the test red, but keeps the original cause visible.
   */
  async function restore(page: Page, settingsPage: SettingsPage, original: string): Promise<void> {
    try {
      await settingsPage.setField('streetNumberInput', original);
      await settingsPage.submit();
      if (await appears(swal(page), 10_000)) await confirmDialog(page);
      await settingsPage.goto();
      await expect.soft(settingsPage.field('streetNumberInput')).toHaveValue(original);
    } catch (error) {
      expect
        .soft(
          error,
          `could not restore streetNumberInput to "${original}" - the shared issuer ` +
            'account is now dirty and the next run will read the wrong original.',
        )
        .toBeUndefined();
    }
  }

  test.fixme('the fix: confirms a personal detail that saved', async ({ page, settingsPage }) => {
    const original = await settingsPage.valueOf('streetNumberInput');
    const updated = String(Date.now()).slice(-5);

    await settingsPage.setField('streetNumberInput', updated);
    await settingsPage.submit();

    // A save that lands should say so, in words that mean something here.
    await expect(swal(page)).toBeVisible();
    await expect(swal(page)).not.toContainText(/kyc_ms|Internal Server Error/i);
    await confirmDialog(page);

    await settingsPage.goto();
    await expect(settingsPage.field('streetNumberInput')).toHaveValue(updated);

    await settingsPage.setField('streetNumberInput', original);
    await settingsPage.submit();
  });

  test('will not submit a password change that does not confirm', async ({ settingsPage }) => {
    await settingsPage.openTab('Password and Security');

    // Never a real current password: a wrong one, repeated, would trip the
    // lockout policy on the shared issuer account. The mismatch is what is
    // under test, and it is caught before anything is sent.
    await settingsPage.currentPassword.fill('SomePassword@123');
    await settingsPage.newPassword.fill('NewPassword@123');
    await settingsPage.confirmPassword.fill('DifferentPassword@456');

    await expect(settingsPage.activePane).toContainText('Password and Confirm Password should be same');
    await expect(settingsPage.changePassword).toBeDisabled();
  });

  test('enables the password change once the confirmation matches', async ({ settingsPage }) => {
    await settingsPage.openTab('Password and Security');
    await expect(settingsPage.changePassword).toBeDisabled();

    await settingsPage.currentPassword.fill('SomePassword@123');
    await settingsPage.newPassword.fill('NewPassword@123');
    await settingsPage.confirmPassword.fill('NewPassword@123');

    // Enabled, but deliberately not clicked: submitting would either change the
    // shared account's password or spend a failed-attempt against its lockout.
    await expect(settingsPage.changePassword).toBeEnabled();
  });
});
