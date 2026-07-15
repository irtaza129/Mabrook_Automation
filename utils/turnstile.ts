import type { Page } from '@playwright/test';

/**
 * Cloudflare Turnstile guards the login form and the OTP dialog: the submit
 * button stays disabled until the widget writes a token into its hidden input.
 *
 * We use the real widget rather than stubbing it. A stub is not an option:
 * while the login endpoint accepts a fake token, the OTP verify endpoint
 * validates it server-side and answers "Captcha verification failed", so a
 * mocked token cannot complete the flow.
 *
 * The real widget passes silently in a headed browser, which is why the suite
 * runs headed - Turnstile never issues a token to a headless one. If Cloudflare
 * decides a client looks automated it falls back to an interactive checkbox
 * sealed inside a closed shadow root, which nothing can click.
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
        'Cloudflare is most likely serving an interactive challenge, which cannot be ' +
        'automated. Re-run; if it persists, the dev environment needs a Turnstile ' +
        'test sitekey/secret so the widget always passes.',
      { cause },
    );
  }
}
