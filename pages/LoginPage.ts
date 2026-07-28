import type { Locator, Page } from '@playwright/test';
import { waitForDialog, confirmDialog, appears } from '../utils/dialogs';
import { waitForTurnstile } from '../utils/turnstile';
import { OtpModal } from './OtpModal';

export class LoginPage {
  readonly otp: OtpModal;
  readonly email: Locator;
  readonly password: Locator;
  readonly submit: Locator;
  readonly recoverPassword: Locator;
  readonly createAccount: Locator;
  readonly smsChannel: Locator;

  constructor(private readonly page: Page) {
    this.otp = new OtpModal(page);
    this.email = page.locator('#login-email');
    this.password = page.locator('#login-password');
    this.submit = page.locator('button.submitBtn', { hasText: 'Log In' });
    this.recoverPassword = page.getByRole('link', { name: 'Recover password' });
    this.createAccount = page.getByRole('link', { name: 'Create Account' });
    this.smsChannel = page.locator('button.option-item', { hasText: 'Send code by SMS' });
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
   * A brand-new account has no delivery channel set (the login API reports
   * `otp_channel: ""`), so the app asks how to send the code before it sends
   * one. Established accounts already have a channel and skip this entirely.
   */
  async chooseOtpChannelIfAsked(): Promise<boolean> {
    if (!(await appears(this.smsChannel, 15_000))) return false;
    await this.smsChannel.click();
    await this.page.locator('.modal.show button', { hasText: 'Confirm' }).click();
    return true;
  }

  /**
   * Submitting sends an OTP and stacks two dialogs: an "OTP Sent" toast on top
   * of the OTP modal. The toast has to be cleared to reach the modal.
   */
  async dismissOtpSentToast(): Promise<string> {
    // Wait for whatever dialog the submit raised, not only the happy one.
    // Filtering for 'OTP' makes a failed login invisible: the app puts "Login
    // failed. Try again / Failed to fetch" on screen immediately, and this
    // would ignore it, time out 30s later, and report that the OTP dialog
    // never appeared - naming the symptom and hiding the cause that was
    // sitting right there.
    const text = await waitForDialog(this.page);

    if (!/OTP/i.test(text)) {
      throw new Error(`login did not send an OTP. The app said: ${text.replace(/\n/g, ' | ')}`);
    }

    await confirmDialog(this.page);
    return text;
  }

  /** Full happy path: credentials -> (channel) -> OTP -> verified. */
  async login(email: string, password: string, otpCode: string): Promise<void> {
    await this.fillCredentials(email, password);
    await this.submitCredentials();
    await this.chooseOtpChannelIfAsked();
    await this.dismissOtpSentToast();
    await this.otp.verifyWith(otpCode);
  }
}
