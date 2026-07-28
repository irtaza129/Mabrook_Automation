import type { FrameLocator, Locator, Page } from '@playwright/test';

/**
 * Reads a Yopmail inbox for the links Mabrook emails out: the activation link
 * after signup, and the reset link after a password recovery request. Yopmail is
 * a public throwaway service with no API, so it is driven through its web UI on
 * a separate tab.
 *
 * Layout: the inbox toolbar lives on the main page (`#login`, `#refresh`); the
 * message list is inside iframe `#ifinbox` (rows are `button.lm`); the open
 * message body is inside iframe `#ifmail`.
 *
 * Being a free public service, it rate-limits: see `failIfCaptchaGated` for the
 * gate that makes every email-dependent spec in this suite fail at once, and why
 * it is worth detecting rather than timing out on.
 */
interface WaitOptions {
  timeout?: number;
  interval?: number;
}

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

    // The gate can take a moment to paint over the inbox; give it one before
    // deciding the mailbox is readable.
    await this.page.waitForTimeout(1_500);
    await this.failIfCaptchaGated();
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
   * Yopmail's anti-bot gate: "Complete the CAPTCHA to continue".
   *
   * Yopmail is a free public service, and under volume it drops a reCAPTCHA over
   * the mailbox - in practice alongside "This site is exceeding reCAPTCHA
   * Enterprise free quota", i.e. its quota, not ours. The message list then
   * never loads at all; the counter reads "-1 mail".
   *
   * This is checked explicitly because of how badly it misreports otherwise. A
   * gated inbox makes `waitForLink` poll an empty list until it times out and
   * announces that no Mabrook email arrived - pointing squarely at the app, when
   * the email was almost certainly delivered and it is the mailbox that cannot
   * be read. That misdiagnosis is expensive; naming it is cheap.
   *
   * There is nothing to click through. reCAPTCHA is precisely what automation
   * cannot pass, so the only useful response is to stop and say why.
   */
  private get captchaGate(): Locator {
    // `filter({ visible: true })` rather than `.first()`, and that distinction is
    // the whole check. Yopmail ships the gate's markup on every page and merely
    // hides it until it decides to throttle - a clean inbox already matches this
    // text twice. Taking `.first()` therefore pins a permanently-hidden element,
    // and the detector reports "no captcha" no matter what is on screen.
    return this.page
      .getByText(/Complete the CAPTCHA/i)
      .or(this.page.locator('iframe[src*="recaptcha"]'))
      .filter({ visible: true });
  }

  private async failIfCaptchaGated(): Promise<void> {
    if ((await this.captchaGate.count().catch(() => 0)) === 0) return;

    throw new Error(
      'Yopmail is showing a CAPTCHA, so the inbox cannot be read. This is a Yopmail ' +
        'rate limit, NOT a Mabrook failure - the email was most likely delivered fine. ' +
        'reCAPTCHA cannot be automated, so there is no way through it: wait for the ' +
        'quota to reset before re-running anything that reads email (signup, KYC, ' +
        'password recovery). The durable fix is to stop depending on Yopmail - a mail ' +
        'provider with an API, or a dev-environment endpoint that exposes the ' +
        'activation/reset token directly.',
    );
  }

  /**
   * Wait for the Mabrook activation email and return its link
   * (`.../v2/users/email/verify/<token>`).
   */
  async waitForActivationLink(options: WaitOptions = {}): Promise<string> {
    return this.waitForLink('a[href*="/email/verify/"]', 'activation', options);
  }

  /**
   * Wait for the "Password Reset Request" email and return its link
   * (`.../changePassword/<jwt>`).
   *
   * The token is a JWT that expires 15 minutes after it is issued, so a test
   * that pulls one must use it promptly rather than parking it.
   */
  async waitForPasswordResetLink(options: WaitOptions = {}): Promise<string> {
    return this.waitForLink('a[href*="/changePassword/"]', 'password reset', options);
  }

  /**
   * Poll the inbox for a message containing a link that matches `selector`.
   *
   * Every message is opened, not just the newest. By the time a password reset
   * is requested the inbox already holds the activation email from signup, and
   * which of the two Yopmail puts at the top is not worth depending on.
   *
   * Delivery lags a few seconds, so the inbox is refreshed between sweeps.
   */
  private async waitForLink(
    selector: string,
    what: string,
    { timeout = 60_000, interval = 3_000 }: WaitOptions = {},
  ): Promise<string> {
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      // Re-checked every sweep, not just on open: the gate appears under
      // sustained use, so a run can start with a readable inbox and lose it
      // partway through - which is exactly what happened the first time these
      // password-recovery tests ran.
      await this.failIfCaptchaGated();

      const messages = this.inboxFrame.locator('button.lm');
      const count = await messages.count().catch(() => 0);

      for (let i = 0; i < count; i++) {
        await messages.nth(i).click().catch(() => {});

        const link = this.mailFrame.locator(selector).first();
        if (await link.isVisible({ timeout: interval }).catch(() => false)) {
          const href = await link.getAttribute('href');
          if (href) return href;
        }
      }

      await this.page.locator('#refresh').click().catch(() => {});
      await this.page.waitForTimeout(interval);
    }

    throw new Error(
      `No Mabrook ${what} email arrived within ${timeout}ms. The inbox was readable ` +
        '(no Yopmail CAPTCHA), so this looks like a genuine delivery failure.',
    );
  }
}
