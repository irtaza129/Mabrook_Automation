import { test, expect } from '../fixtures';
import { swal, waitForDialog } from '../../utils/dialogs';
import { env } from '../../utils/env';
import { newUser } from '../../pages/SignupPage';
import { Yopmail } from '../../pages/Yopmail';

test.beforeEach(async ({ signupPage }) => {
  await signupPage.goto();
});

test('registers a new account and verifies the OTP', async ({ page, signupPage }) => {
  await signupPage.fillForm(newUser());
  await signupPage.submitForm();

  await expect(swal(page)).toContainText('OTP sent successfully');
  await signupPage.dismissOtpSentToast();

  await signupPage.otp.waitUntilReady();
  await signupPage.otp.enterCode(env.testOtp);
  await expect(signupPage.otp.verify).toBeEnabled();
  await signupPage.otp.submit();

  // The "OTP verified successfully" toast is the first of two stacked dialogs
  // and is transient - it can be replaced by the second before it is read. The
  // "Account Created" dialog behind it is the durable outcome, and it is the
  // one that actually proves the OTP was accepted: it is only shown once the
  // account exists. waitForDialog filters by text, so stacking order does not
  // matter here.
  const created = await waitForDialog(page, { hasText: 'Account Created' });
  expect(created).toContain('Account Created');

  await page.screenshot({ path: 'artifacts/registered.png' });
});

test('activates the account via the email verification link', async ({ page, signupPage, mailbox }) => {
  const user = newUser();
  await signupPage.register(user, env.testOtp);

  const prompt = await signupPage.confirmAccountCreated();
  expect(prompt).toContain('verify your address');

  // Recover the activation link from the inbox and visit it in the app tab.
  await mailbox.open(Yopmail.inboxOf(user.email));
  const link = await mailbox.waitForActivationLink();
  await page.goto(link, { waitUntil: 'domcontentloaded' });

  // The API link redirects to the app's confirmation page.
  await expect(page).toHaveURL(/mailverification\?isValid=true/);
  await expect(page.getByText(/thank you for verifying your email/i)).toBeVisible();

  await page.screenshot({ path: 'artifacts/email-verified.png' });
});

test('reports validation errors instead of submitting an empty form', async ({ page, signupPage }) => {
  await signupPage.submit.click();

  await expect(signupPage.fieldErrors.filter({ hasText: 'Email is required' })).toBeVisible();
  await expect(signupPage.fieldErrors.filter({ hasText: 'First name is required' })).toBeVisible();
  await expect(signupPage.fieldErrors.filter({ hasText: 'Contact number is required' })).toBeVisible();

  // Nothing was sent: no OTP dialog, still on the form.
  await expect(swal(page)).toBeHidden();
  await expect(page).toHaveURL(/\/register$/);
});

test('rejects an email that is already registered', async ({ page, signupPage }) => {
  await signupPage.fillForm(newUser({ email: env.issuerEmail }));
  await signupPage.submitForm();

  const message = await waitForDialog(page);
  expect(message).not.toContain('OTP sent successfully');
});

test('rejects an incorrect OTP', async ({ page, signupPage }) => {
  await signupPage.fillForm(newUser());
  await signupPage.submitForm();
  await signupPage.dismissOtpSentToast();

  await signupPage.otp.waitUntilReady();
  await signupPage.otp.enterCode('000000');
  await signupPage.otp.submit();

  const message = await waitForDialog(page);
  expect(message).not.toContain('verified successfully');
});
