import { test, expect } from '../fixtures';
import { businessInfo } from '../../pages/KycPage';
import { onboardVerifiedUser } from '../../utils/onboard';

/**
 * KYC is single-use per account: once a user starts it the profile menu stops
 * offering "Start KYC". So each test registers, activates and logs in its own
 * fresh user before touching KYC. That makes these tests long - a full signup,
 * an email round-trip and a login each - hence the extended timeout.
 */
test.describe('KYC', () => {
  test.slow();
  // Each run costs three Turnstile challenges (signup OTP, login, login OTP).
  // Retrying multiplies that and provokes Cloudflare into serving interactive
  // challenges, which cannot be automated - so fail fast and re-run instead.
  test.describe.configure({ retries: 0 });

  test('issuer completes KYC through Business Information', async ({ page, mailPage, kycPage }) => {
    // KNOWN DEFECT - submitting Business Information answers:
    //   "kyc_ms error: Error 409: Level basic-kyb-level is read-only"
    // test.fail() expects that, so the suite stays green while the bug is open
    // and reports "expected to fail, but passed" the moment it is fixed. Delete
    // this line then.
    test.fail(true, 'kyc_ms 409: Level basic-kyb-level is read-only');

    await onboardVerifiedUser(page, mailPage);

    await kycPage.open();
    await kycPage.acceptIntro();
    await expect(page).toHaveURL(/\/pre_kyc/);

    await kycPage.chooseCategory('Issuer');
    const userType = await kycPage.chooseUserType();
    expect(userType).toContain('Issuer Type');

    await kycPage.openKycForm();
    await expect(page.getByText('Business Review')).toBeVisible();

    // Step 1 is pre-filled from the account; advancing raises a save dialog.
    const saved = await kycPage.submitPersonalInformation();
    expect(saved).toContain('Personal information save successfully');

    await kycPage.fillBusinessInformation(businessInfo());
    const result = await kycPage.submitBusinessInformation();
    await page.screenshot({ path: 'artifacts/kyc-issuer-business-info.png' });

    expect(result, `Business Information returned: ${result}`).not.toContain('kyc_ms error');
  });

  /**
   * The investor path diverges from the issuer one after the category step: it
   * loads a long personal KYC questionnaire (Basic Information ... Paperwork)
   * rather than the issuer's Business Review, so it never reaches the business
   * step that carries the kyc_ms 409. This covers reaching that form; filling
   * all nine of its sections is a separate piece of work.
   */
  test('investor KYC loads the investor questionnaire', async ({ page, mailPage, kycPage }) => {
    await onboardVerifiedUser(page, mailPage);

    await kycPage.open();
    await kycPage.acceptIntro();
    await expect(page).toHaveURL(/\/pre_kyc/);

    await kycPage.chooseCategory('Investor');
    const userType = await kycPage.chooseUserType();
    expect(userType).toBeTruthy();

    await kycPage.openKycForm();

    // The permissions step saves, then loads a form tailored to the user type.
    await expect(page.getByRole('button', { name: 'Saving...' })).toBeHidden({ timeout: 30_000 });
    await expect(page.getByText('Help us by filling out your KYC in a few steps!')).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText('Introduce Yourself')).toBeVisible();

    await page.screenshot({ path: 'artifacts/kyc-investor-form.png' });
  });
});
