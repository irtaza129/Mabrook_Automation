import fs from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { test as setup, expect } from './fixtures';
import { stubGeolocation, TORONTO } from '../utils/geolocation';
import { ISSUER_STATE } from '../utils/session';
import { env } from '../utils/env';

/**
 * Sign in once, and let every non-auth spec reuse the session.
 *
 * This originally existed to ration Cloudflare Turnstile, which guarded login
 * and OTP and escalated to an un-automatable interactive challenge under a burst
 * of submits. The dev environment now serves the always-passes test sitekey, so
 * that pressure is gone - see utils/turnstile.ts.
 *
 * Parking the session is still worth doing, just for a smaller reason: it is
 * only an accessToken in localStorage, storageState carries it, and replaying it
 * saves every `app` spec a login plus an OTP round-trip. Only
 * login.spec/signup.spec/kyc.spec still drive the real login.
 */

/**
 * Can this page reach a signed-in page?
 *
 * The honest test of a session, and stricter than "is there a token". A session
 * carrying tokens but no user profile is served /forbidden, not /login - see
 * `waitForProfile` for how that happens.
 *
 * Watches for the refusal as well as the success, rather than waiting out one
 * timeout: a false "no" here costs a needless login. A refused session redirects
 * within moments,
 * so this answers quickly either way and only spends the full wait when the app
 * is genuinely slow.
 */
async function reachesSettings(page: Page): Promise<boolean> {
  await page.goto(`${env.baseUrl}/settings`, { waitUntil: 'domcontentloaded' }).catch(() => {});

  const tab = page.getByRole('tab', { name: 'Personal Details', exact: true });
  const deadline = Date.now() + 45_000;

  while (Date.now() < deadline) {
    // The app bounces a session it will not serve: to /login when it has no
    // token, to /forbidden when it has one but cannot see a role.
    if (/\/(login|forbidden)\b/.test(page.url())) return false;
    if (await tab.isVisible().catch(() => false)) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

/** Is the parked session still good? Cheap to ask, and saves a login round-trip. */
async function stateIsUsable(browser: Browser): Promise<boolean> {
  if (!fs.existsSync(ISSUER_STATE)) return false;

  // A hand-rolled context: browser.newContext() inherits nothing from the
  // config's `use`, so the geolocation gate has to be set up again here.
  const context = await browser.newContext({
    storageState: ISSUER_STATE,
    permissions: ['geolocation'],
    geolocation: TORONTO,
  });
  await stubGeolocation(context);

  try {
    return await reachesSettings(await context.newPage());
  } finally {
    await context.close();
  }
}

/**
 * Wait for the signed-in user to reach localStorage.
 *
 * The token and the user profile land separately: the OTP response writes
 * `accessToken` immediately, while redux-persist flushes the profile into
 * `persist:root` a moment later. Saving in between yields a session that has
 * every token and no user - the route guards read the profile, find no role,
 * and serve /forbidden on every signed-in page. The tokens look perfect in the
 * file, which makes it a thoroughly confusing way to fail.
 *
 * MUST be called on a page that actually fetches the profile. Login lands on
 * `/`, and `/` never requests `GET /v2/users/{id}` - only signed-in pages like
 * /settings do. Polling on the landing page therefore waits for something that
 * was never asked for: `authUser` sits at the empty 43-character shell until
 * the timeout, every time, however healthy the login was. Open a signed-in page
 * first (see `reachesSettings`), then call this.
 */
async function waitForProfile(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const root = localStorage.getItem('persist:root');
          if (!root) return 0;
          // Each slice of persist:root is itself a JSON string; an unpopulated
          // authUser is the empty-ish `"{}"`, a real one is far larger.
          return (JSON.parse(root) as Record<string, string>).authUser?.length ?? 0;
        }),
      { timeout: 30_000, message: 'the user profile never reached persist:root' },
    )
    .toBeGreaterThan(1_000);
}

setup('authenticate as the issuer', async ({ page, context, browser, loginPage }) => {
  setup.slow(); // a real login: two Turnstile waits plus an OTP round-trip

  if (await stateIsUsable(browser)) {
    setup.info().annotations.push({ type: 'session', description: 'reused the parked session' });
    return;
  }

  await loginPage.goto();
  await loginPage.login(env.issuerEmail, env.issuerPassword, env.testOtp);

  await expect(page).toHaveURL(/almabrook\.ca\/?$/, { timeout: 30_000 });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('accessToken')), { timeout: 15_000 })
    .toBeTruthy();

  // Open a signed-in page before asking for the profile, and for two reasons.
  //
  // It is what triggers the profile fetch at all - login leaves us on `/`,
  // which never requests it (see waitForProfile). And it is the honest test of
  // the session: a session that cannot open Settings would fail every `app`
  // spec at once, and the next run would spend another login rebuilding an
  // equally broken one. So park it only once it demonstrably works.
  expect(
    await reachesSettings(page),
    'signed in, but the session cannot reach /settings - it is not worth parking',
  ).toBe(true);

  // Now the profile has been requested, redux-persist can flush it - and only
  // then does storageState capture a session with a user in it.
  await waitForProfile(page);

  await context.storageState({ path: ISSUER_STATE });
});
