import type { Locator, Page } from '@playwright/test';
import { waitForDialog, confirmDialog } from '../utils/dialogs';
import { waitForTurnstile } from '../utils/turnstile';
import { OtpModal } from './OtpModal';

export interface NewUser {
  email: string;
  mobile: string;
  password: string;
  firstName: string;
  lastName: string;
  country: string;
}

/**
 * Registration data for one run. The app rejects a repeat of *either* the email
 * or the mobile number ("User with Phone No: ... already exists"), so both have
 * to be fresh every time.
 */
export const newUser = (overrides: Partial<NewUser> = {}): NewUser => ({
  email: `qa.mabrook.${Date.now()}@yopmail.com`,
  mobile: `416${String(Date.now()).slice(-7)}`,
  password: 'TestPass@1234',
  firstName: 'QA',
  lastName: 'Tester',
  country: 'Canada',
  ...overrides,
});

export class SignupPage {
  readonly otp: OtpModal;
  readonly email: Locator;
  readonly password: Locator;
  readonly confirmPassword: Locator;
  readonly firstName: Locator;
  readonly lastName: Locator;
  readonly countryCode: Locator;
  readonly mobile: Locator;
  readonly terms: Locator;
  readonly submit: Locator;
  readonly fieldErrors: Locator;

  constructor(private readonly page: Page) {
    this.otp = new OtpModal(page);
    this.email = page.locator('#signup-email');
    this.password = page.locator('#signup-password');
    this.confirmPassword = page.locator('#signup-confirmpassword');
    this.firstName = page.locator('#signup-firstname');
    this.lastName = page.locator('#signup-lastname');
    this.countryCode = page.locator('#signup-countrycode');
    this.mobile = page.locator('#signup-mobile');
    this.terms = page.locator('#isChecked');
    this.submit = page.getByRole('button', { name: 'Continue', exact: true });
    // Unlike the login form, Continue stays enabled: the form validates on
    // submit and reports per-field errors inline.
    this.fieldErrors = page.locator('span.text-danger');
  }

  async goto(): Promise<void> {
    await this.page.goto('/register', { waitUntil: 'domcontentloaded' });
    await this.email.waitFor({ state: 'visible' });
  }

  /** Country code is a react-select: type to filter, then click the first option. */
  async selectCountry(country: string): Promise<void> {
    await this.countryCode.click();
    await this.countryCode.fill(country);
    const option = this.page.locator('.countryCode__option').first();
    await option.waitFor({ state: 'visible' });
    await option.click();
  }

  async fillForm(user: NewUser): Promise<void> {
    await this.email.fill(user.email);
    await this.password.fill(user.password);
    await this.confirmPassword.fill(user.password);
    await this.firstName.fill(user.firstName);
    await this.lastName.fill(user.lastName);
    await this.selectCountry(user.country);
    await this.mobile.fill(user.mobile);
    await this.terms.check();
  }

  /**
   * The register form itself carries no Turnstile widget - only its OTP dialog
   * does - so only wait for a token when a widget is actually present.
   */
  async submitForm(): Promise<void> {
    const hasTurnstile = await this.page.locator('input[name="cf-turnstile-response"]').count();
    if (hasTurnstile) await waitForTurnstile(this.page);
    await this.submit.click();
  }

  /** Submitting sends an OTP and stacks the "OTP sent" toast over the OTP modal. */
  async dismissOtpSentToast(): Promise<string> {
    const text = await waitForDialog(this.page, { hasText: 'OTP' });
    await confirmDialog(this.page);
    return text;
  }

  /**
   * Once the phone OTP is verified, signup shows two stacked SweetAlert2
   * dialogs: "OTP verified successfully", then "Account Created Successfully"
   * telling the user to check their email to activate the account. Dismiss the
   * first, return the second's text, and dismiss it (which lands on /login).
   */
  async confirmAccountCreated(): Promise<string> {
    await confirmDialog(this.page); // "OTP verified successfully"
    const text = await waitForDialog(this.page, { hasText: 'Account Created' });
    await confirmDialog(this.page);
    return text;
  }

  /** Full happy path: form -> OTP -> verified. */
  async register(user: NewUser, otpCode: string): Promise<void> {
    await this.fillForm(user);
    await this.submitForm();
    await this.dismissOtpSentToast();
    await this.otp.verifyWith(otpCode);
  }
}
