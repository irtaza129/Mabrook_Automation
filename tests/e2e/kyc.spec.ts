import { test, expect } from '../fixtures';
import { businessInfo, investorBasicInfo } from '../../pages/KycPage';
import { onboardVerifiedUser } from '../../utils/onboard';

/**
 * KYC is single-use per account: once a user starts it the profile menu stops
 * offering "Start KYC". So each test registers, activates and logs in its own
 * fresh user before touching KYC. That makes these tests long - a full signup,
 * an email round-trip and a login each - hence the extended timeout.
 */
test.describe('KYC', () => {
  // Still slow: each test registers an account, waits on an email round-trip and
  // logs in before it can touch KYC. That was never the captcha's doing.
  test.slow();

  /**
   * The issuer path, which ends at the kyc_ms 409.
   *
   * Everything up to the Business Information submit lives in `beforeEach`, and
   * that split is load-bearing rather than cosmetic. The test is `test.fail()`
   * marked, and `test.fail()` swallows *anything* thrown in the test body as
   * "expected" - so with the setup inline, a Turnstile timeout during signup, a
   * Yopmail hiccup, or a broken pre-KYC screen all reported the same green tick
   * as the defect being reproduced. A hook failure is not swallowed: it is
   * reported as a genuine failure. So the hook now covers everything that is
   * merely a precondition, and the body holds only the one call whose result is
   * actually under test.
   */
  test.describe('issuer', () => {
    test.beforeEach(async ({ page, mailPage, kycPage }) => {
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
    });

    test('completes KYC through Business Information', async ({ page, kycPage }) => {
      // KNOWN DEFECT - submitting Business Information answers:
      //   "kyc_ms error: Error 409: Level basic-kyb-level is read-only"
      // test.fail() expects that, so the suite stays green while the bug is open
      // and reports "expected to fail, but passed" the moment it is fixed. Delete
      // this line then.
      test.fail(true, 'kyc_ms 409: Level basic-kyb-level is read-only');

      const result = await kycPage.submitBusinessInformation();
      await page.screenshot({ path: 'artifacts/kyc-issuer-business-info.png' });

      expect(result, `Business Information returned: ${result}`).not.toContain('kyc_ms error');
    });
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

  /**
   * The investor questionnaire, step 1 of 7 (see INVESTOR_STEPS in KycPage).
   *
   * Success is asserted twice over, because the two say different things: the
   * dialog is what the user is told, and the stepper unlocking "Marital Status"
   * is the server confirming `progress.stepCompleted` actually advanced. A save
   * that only produced the toast would leave the next step disabled.
   */
  test('investor KYC accepts Basic Information', async ({ page, mailPage, kycPage }) => {
    await onboardVerifiedUser(page, mailPage);

    await kycPage.open();
    await kycPage.acceptIntro();
    await kycPage.chooseCategory('Investor');
    await kycPage.chooseUserType();
    await kycPage.openKycForm();

    await expect(page.getByText('Help us by filling out your KYC in a few steps!')).toBeVisible({
      timeout: 30_000,
    });

    // Only the first step is open on a fresh account; the rest unlock in turn.
    await expect(kycPage.investorStep('Marital Status')).toBeDisabled();

    await kycPage.fillInvestorBasicInformation(investorBasicInfo());
    const result = await kycPage.submitInvestorStep();
    expect(result).toContain('Submission Successful');

    await expect(
      kycPage.investorStep('Marital Status'),
      'Basic Information reported success but the next step is still locked',
    ).toBeEnabled();

    await page.screenshot({ path: 'artifacts/kyc-investor-basic-information.png' });
  });

  /**
   * NOT YET AUTOMATED - steps 2 to 7.
   *
   * Step 2 (Marital Status) is mapped: `#personalDependants`, the
   * `marital-married-yes|no` radios, and the `#isJointInvestment` checkbox.
   * Filling all three and pressing Next is not enough - the form neither
   * advances, raises a dialog, nor shows a validation error. That silence is
   * its own defect and needs pinning down before the step can be driven; until
   * then the steps beyond it cannot be reached to be mapped at all, because the
   * stepper gates them on server-side progress.
   *
   * Each attempt also costs a fresh account (KYC is single-use per user), and
   * with it a full signup plus email round-trip - so this is deliberately built
   * one verified step at a time rather than guessed at in bulk.
   */
  test.fixme('investor KYC completes the full questionnaire', async () => {});
 
});
