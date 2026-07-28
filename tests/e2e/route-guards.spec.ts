import { test, expect } from '../fixtures';
import { PROTECTED_ROUTES } from '../../pages/PublicSitePage';

/**
 * The login wall, tested from the outside.
 *
 * Every other signed-out spec checks that public pages stay public. This checks
 * the opposite half - that the private ones stay private - which nothing
 * covered before. The app's redirect behaviour was only ever encoded as
 * plumbing inside tests/auth.setup.ts (`reachesSettings` treats a bounce to
 * /login as "this session is dead"), so the suite depended on it without ever
 * asserting it.
 *
 * Signed out and session-less: this runs in `public`, and is still meaningful
 * when `setup` is broken.
 */
test.describe('Route guards', () => {
  /**
   * One test per route, for the same reason public-navigation.spec.ts splits
   * its routes: a loop stops at the first hole in the wall and reports one
   * failure, which is exactly the case where you want to see all of them.
   */
  for (const path of PROTECTED_ROUTES) {
    test(`${path} is not reachable without an account`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'domcontentloaded' });

      await expect(page, `${path} served a signed-out visitor instead of bouncing them`).toHaveURL(
        /\/login\b/,
        { timeout: 30_000 },
      );
      await expect(page.getByText('Log in to Mabrook')).toBeVisible({ timeout: 30_000 });
    });
  }

  /**
   * The redirect is only half of it: a guard that sends you to /login while
   * leaving a token in localStorage has not actually refused anything, because
   * the next page load picks that token straight back up.
   */
  test('bouncing a visitor leaves no token behind', async ({ page }) => {
    for (const path of PROTECTED_ROUTES) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(/\/login\b/, { timeout: 30_000 });

      expect(
        await page.evaluate(() => localStorage.getItem('accessToken')),
        `${path} left an accessToken behind after refusing the visit`,
      ).toBeFalsy();
    }
  });
});
