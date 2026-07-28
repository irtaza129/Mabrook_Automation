import type { Page } from '@playwright/test';

/**
 * Cloudflare Turnstile guards the login form and the OTP dialog: the submit
 * button stays disabled until the widget writes a token into its hidden input.
 *
 * The dev environment now serves Turnstile's always-passes TEST sitekey. The
 * widget resolves to the literal `XXXX.DUMMY.TOKEN.XXX` in ~130ms, identically
 * headless and headed, and cannot escalate to an interactive challenge. So this
 * wait is fast and reliable, and the suite no longer has to run headed or pace
 * itself to avoid burning a captcha budget.
 *
 * Two things are still true and worth keeping:
 *
 * 1. **Do not stub the widget.** The login endpoint would accept a fake token,
 *    but the OTP verify endpoint validates server-side and answers "Captcha
 *    verification failed". Even a dummy token has to come from the real widget.
 * 2. **This wait still has to happen.** The token arrives asynchronously, so the
 *    guarded button is briefly disabled even with the test key. Clicking without
 *    waiting races it.
 *
 * If this suite is ever pointed at staging or production, the real sitekey
 * applies again: headed becomes mandatory, tokens take seconds rather than
 * milliseconds, and a burst of submits from one IP provokes an interactive
 * challenge sealed in a closed shadow root that nothing can click.
 */
const TOKEN_INPUT = 'input[name="cf-turnstile-response"]';

const tokenSelector = (scope: string): string => `${scope} ${TOKEN_INPUT}`.trim();

/**
 * Wait for Turnstile to issue its token, so the guarded button becomes enabled.
 *
 * @param scope CSS scope, e.g. '.modal.show' for the OTP dialog's own widget,
 *   so we do not match the one on the page behind it.
 */
export async function waitForTurnstile(
  page: Page,
  { scope = '', timeout = 45_000 }: { scope?: string; timeout?: number } = {},
): Promise<void> {
  try {
    await page.waitForFunction(
      (selector: string) => {
        const inputs = [...document.querySelectorAll<HTMLInputElement>(selector)];
        return inputs.length > 0 && inputs.some((el) => el.value.length > 0);
      },
      tokenSelector(scope),
      { timeout },
    );
  } catch (cause) {
    throw new Error(
      `Turnstile issued no token within ${timeout}ms${scope ? ` (scope: ${scope})` : ''}. ` +
        'The dev environment serves the always-passes test sitekey, which resolves in ' +
        'about 130ms, so this is not the old "Cloudflare escalated to an interactive ' +
        'challenge" failure. Check that the run is still pointed at the dev environment ' +
        '(BASE_URL) and that the test sitekey is still configured there.',
      { cause },
    );
  }
}
