import type { Locator, Page } from '@playwright/test';
import { waitForDialog, confirmDialog } from '../utils/dialogs';
import { waitForTurnstile } from '../utils/turnstile';
import { OtpModal } from './OtpModal';

export class LoginPage {
  readonly otp: OtpModal;
  readonly email: Locator;
  readonly password: Locator;
  readonly submit: Locator;
  readonly recoverPassword: Locator;
  readonly createAccount: Locator;

  constructor(private readonly page: Page) {
    this.otp = new OtpModal(page);
    this.email = page.locator('#login-email');
    this.password = page.locator('#login-password');
    this.submit = page.locator('button.submitBtn', { hasText: 'Log In' });
    this.recoverPassword = page.getByRole('link', { name: 'Recover password' });
    this.createAccount = page.getByRole('link', { name: 'Create Account' });
  }

  async goto(): Promise<void> {
    await this.page.goto('/login', { waitUntil: 'domcontentloaded' });
    await this.email.waitFor({ state: 'visible' });
  }

  async fillCredentials(email: string, password: string): Promise<void> {
    await this.email.fill(email);
    await this.password.fill(password);
  }

  /** Submit stays disabled until the form's Turnstile issues a token. */
  async submitCredentials(): Promise<void> {
    await waitForTurnstile(this.page);
    await this.submit.click();
  }

  /**
   * Submitting sends an OTP and stacks two dialogs: an "OTP Sent" toast on top
   * of the OTP modal. The toast has to be cleared to reach the modal.
   */
  async dismissOtpSentToast(): Promise<string> {
    const text = await waitForDialog(this.page, { hasText: 'OTP' });
    await confirmDialog(this.page);
    return text;
  }

  /** Full happy path: credentials -> OTP -> verified. */
  async login(email: string, password: string, otpCode: string): Promise<void> {
    await this.fillCredentials(email, password);
    await this.submitCredentials();
    await this.dismissOtpSentToast();
    await this.otp.verifyWith(otpCode);
  }
}
