import type { Locator, Page } from '@playwright/test';
import { waitForDialog } from '../utils/dialogs';

/**
 * Password recovery, which is two separate screens.
 *
 * 1. `/recoverPassword` - one email field and a "Recover Password" button.
 *    Reached from the login page's "Recover password" link. Submitting it
 *    raises "Password reset link sent to your email" and drops the visitor back
 *    on the home page.
 * 2. `/changePassword/<jwt>` - the New Password / Confirm Password pair, opened
 *    from the emailed link. On success the app answers "Password Changed / All
 *    sessions removed and user logged out successfully".
 *
 * Neither screen carries a Turnstile widget - unlike login, signup and the OTP
 * dialog - so nothing here has to wait for a token.
 *
 * The emailed token is a JWT with a 15 minute expiry, so a test that requests a
 * reset should follow through promptly rather than parking the link.
 */
export class RecoverPasswordPage {
  /** /recoverPassword */
  readonly email: Locator;
  readonly recover: Locator;
  readonly back: Locator;

  /** /changePassword/<jwt> */
  readonly newPassword: Locator;
  readonly confirmPassword: Locator;
  readonly changePassword: Locator;

  constructor(private readonly page: Page) {
    this.email = page.locator('#email');
    this.recover = page.getByRole('button', { name: 'Recover Password', exact: true });
    this.back = page.getByRole('button', { name: 'Back', exact: true });

    // These two carry no id - only a name and a placeholder.
    this.newPassword = page.locator('input[name="newPassword"]');
    this.confirmPassword = page.locator('input[name="confirmPassword"]');
    this.changePassword = page.getByRole('button', { name: 'Change Password', exact: true });
  }

  async goto(): Promise<void> {
    await this.page.goto('/recoverPassword', { waitUntil: 'domcontentloaded' });
    await this.email.waitFor({ state: 'visible' });
  }

  /** Ask for a reset link, and return whatever the app said back. */
  async request(email: string): Promise<string> {
    await this.email.fill(email);
    await this.recover.click();
    return waitForDialog(this.page);
  }

  /** Open a reset link from the inbox and wait for the form to be usable. */
  async openResetLink(link: string): Promise<void> {
    await this.page.goto(link, { waitUntil: 'domcontentloaded' });
    await this.newPassword.waitFor({ state: 'visible', timeout: 30_000 });
  }

  /**
   * Fill the pair and submit. `confirmation` defaults to `password`; pass a
   * different value to exercise the mismatch case.
   */
  async submitNewPassword(password: string, confirmation: string = password): Promise<void> {
    await this.newPassword.fill(password);
    await this.confirmPassword.fill(confirmation);
    await this.changePassword.click();
  }
}
