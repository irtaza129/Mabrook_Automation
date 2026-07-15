import type { Locator, Page } from '@playwright/test';
import { waitForTurnstile } from '../utils/turnstile';

/**
 * The 6-box OTP dialog, shown after login submit and after signup submit.
 * It is a Bootstrap modal (.modal.show) that sits *behind* the "OTP sent"
 * SweetAlert2 toast, so that toast must be dismissed before this is usable.
 */
export class OtpModal {
  readonly modal: Locator;
  readonly firstBox: Locator;
  readonly verify: Locator;
  readonly resend: Locator;
  readonly tryAnotherWay: Locator;

  constructor(private readonly page: Page) {
    this.modal = page.locator('.modal.show');
    this.firstBox = page.locator('#num1');
    this.verify = this.modal.getByRole('button', { name: 'Verify', exact: true });
    this.resend = this.modal.getByRole('button', { name: /^Resend/ });
    this.tryAnotherWay = this.modal.getByRole('button', { name: 'Try another way' });
  }

  async waitUntilReady(): Promise<void> {
    await this.modal.waitFor({ state: 'visible' });
    await this.firstBox.waitFor({ state: 'visible' });
    // This dialog carries its own Turnstile widget, separate from the page's.
    if (await this.modal.locator('input[name="cf-turnstile-response"]').count()) {
      await waitForTurnstile(this.page, { scope: '.modal.show' });
    }
  }

  /**
   * The boxes auto-advance on keypress; locator.fill() sets the value without
   * driving that, which leaves Verify disabled. Real keystrokes are required.
   */
  async enterCode(code: string): Promise<void> {
    await this.firstBox.click();
    await this.page.keyboard.type(code, { delay: 100 });
  }

  async currentCode(): Promise<string> {
    return this.page.evaluate(() =>
      [1, 2, 3, 4, 5, 6]
        .map((i) => document.querySelector<HTMLInputElement>(`#num${i}`)?.value ?? '')
        .join(''),
    );
  }

  async submit(): Promise<void> {
    await this.verify.click();
  }

  async verifyWith(code: string): Promise<void> {
    await this.waitUntilReady();
    await this.enterCode(code);
    await this.submit();
  }
}
