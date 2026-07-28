import { test, expect } from '../fixtures';

/**
 * What the app does when a parked session has gone stale.
 *
 * Unlike the other specs in `app`, this one pins behaviour that is *correct*
 * and worth keeping correct. The sequence, measured against a genuinely expired
 * session:
 *
 *   +3.3s  the route guard admits the visit and renders the signed-in shell -
 *          it reads the profile rehydrated from redux-persist, not the token
 *   +7.5s  the page's API calls answer 401
 *   +7.5s  the app posts /v2/users/refresh to trade the refresh token in
 *   +14.2s the refresh is refused, the token is cleared, and the app lands
 *          on /login
 *
 * That refresh attempt is deliberately not asserted below. It shows up against
 * a naturally expired session but not when every call is stubbed 401 - the app
 * gives up sooner - so pinning it here would only pin the stub's timing.
 *
 * Two things follow for anyone testing this app:
 *
 * 1. **An expired session takes ~14s to resolve, and looks broken for ~7s of
 *    it.** Between the 401s and the redirect the page is an empty shell: the
 *    header renders from the persisted profile and nothing else renders at
 *    all. Sampling the page before then reads as "the app hung on a blank
 *    page" when it is really mid-refresh. Anything that decides whether a
 *    session is usable has to wait out the whole sequence - which is why
 *    `reachesSettings` in tests/auth.setup.ts polls for 45s and watches for
 *    the /login redirect rather than waiting on a single locator.
 *
 * 2. **The redirect is the only signal.** Nothing shows the user a dialog, and
 *    the 401s are swallowed, so "am I still signed in" can only be answered by
 *    where the app puts you.
 *
 * The session is forced stale here by answering every API call 401, rather than
 * by waiting for the parked token to age out. That keeps the test deterministic
 * and leaves the parked session valid - the app just cannot use it.
 */
test.describe('Session expiry', () => {
  /** Every backend call, across the user / notification / document subdomains. */
  const API = '**/v2/**';

  const UNAUTHORIZED = {
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ message: 'Unauthorized', status: false }),
  };

  test('clears the session and lands on login', async ({ page }) => {
    // Includes /v2/users/refresh, so the refresh attempt fails too - the app
    // has no way back and must give up on the session.
    await page.route(API, (route) => route.fulfill(UNAUTHORIZED));

    await page.goto('/settings', { waitUntil: 'domcontentloaded' });

    // Generous: the refresh round-trip has to time out before the app decides.
    await expect(page, 'a session the server refuses must not stay signed in').toHaveURL(
      /\/login\b/,
      { timeout: 45_000 },
    );

    // ...and the dead token must not be left behind for the next page load to
    // retry with.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('accessToken')), { timeout: 15_000 })
      .toBeFalsy();
  });

  /**
   * The ~7s of empty page between the 401s and the redirect.
   *
   * Not asserted as a duration - that would be flaky, and the delay is mostly
   * the refresh round-trip rather than anything the app controls. What is worth
   * holding is the end state: the user ends up somewhere with something on it,
   * rather than parked on the blank shell indefinitely.
   */
  test('does not strand the user on the empty shell', async ({ page }) => {
    await page.route(API, (route) => route.fulfill(UNAUTHORIZED));
    await page.goto('/settings', { waitUntil: 'domcontentloaded' });

    await expect(page).toHaveURL(/\/login\b/, { timeout: 45_000 });
    await expect(page.getByText('Log in to Mabrook')).toBeVisible({ timeout: 30_000 });
  });
});
