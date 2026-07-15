import type { FrameLocator, Page } from '@playwright/test';

/**
 * Reads a Yopmail inbox to recover the account-activation link the app emails
 * after signup. Yopmail is a public throwaway service with no API, so it is
 * driven through its web UI on a separate tab.
 *
 * Layout: the inbox toolbar lives on the main page (`#login`, `#refresh`); the
 * message list is inside iframe `#ifinbox` (rows are `button.lm`); the open
 * message body is inside iframe `#ifmail`.
 */
export class Yopmail {
  private readonly inboxFrame: FrameLocator;
  private readonly mailFrame: FrameLocator;

  constructor(private readonly page: Page) {
    this.inboxFrame = page.frameLocator('#ifinbox');
    this.mailFrame = page.frameLocator('#ifmail');
  }

  /** The inbox id is the local part of an @yopmail.com address. */
  static inboxOf(email: string): string {
    return email.split('@')[0]!;
  }

  async open(inbox: string): Promise<void> {
    await this.page.goto('https://yopmail.com/en/', { waitUntil: 'domcontentloaded' });
    await this.dismissConsent();
    await this.page.locator('#login').fill(inbox);
    await this.page.locator('#login').press('Enter');
    await this.inboxFrame.locator('body').waitFor({ state: 'attached' });
  }

  /** Yopmail sometimes shows a GDPR/cookie consent gate before the inbox. */
  private async dismissConsent(): Promise<void> {
    for (const selector of ['.fc-cta-consent', 'button:has-text("Accept")', 'button:has-text("Agree")']) {
      const button = this.page.locator(selector).first();
      if (await button.isVisible().catch(() => false)) {
        await button.click().catch(() => {});
        return;
      }
    }
  }

  /**
   * Wait for the Mabrook activation email to arrive, open it, and return the
   * activation link (`.../v2/users/email/verify/<token>`). Email delivery lags a
   * few seconds, so poll, refreshing the inbox between attempts.
   */
  async waitForActivationLink({ timeout = 60_000, interval = 3_000 } = {}): Promise<string> {
    const link = this.mailFrame.locator('a[href*="/email/verify/"]');
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      const message = this.inboxFrame.locator('button.lm').first();
      if (await message.isVisible().catch(() => false)) {
        await message.click();
        if (await link.isVisible({ timeout: interval }).catch(() => false)) {
          const href = await link.getAttribute('href');
          if (href) return href;
        }
      }
      await this.page.locator('#refresh').click().catch(() => {});
      await this.page.waitForTimeout(interval);
    }

    throw new Error(`No Mabrook activation email arrived within ${timeout}ms`);
  }
}
