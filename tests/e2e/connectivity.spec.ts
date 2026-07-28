import { test, expect } from '../fixtures';
import {
  OFFLINE_STATE,
  fakeOfflineEvent,
  networkReallyWorks,
  offlineModal,
  persistOfflineFlag,
  persistedPopupState,
} from '../../utils/connectivity';

/**
 * KNOWN DEFECT - "You are offline. Please check your internet connection."
 * blocks the whole app while the connection is working.
 *
 * The mechanism is in utils/connectivity.ts. In short: the app decides you are
 * offline from `navigator.onLine`, writes that verdict into `popupReducer`, and
 * `popupReducer` is inside redux-persist's `persist:root`. So:
 *
 *   1. `navigator.onLine` answers "is there a network interface", not "is the
 *      internet reachable". It goes false on Wi-Fi roams, VPN switches and
 *      sleep/wake while requests keep succeeding. One such blip is enough.
 *   2. The verdict is persisted to localStorage, and rehydrated on the next
 *      load. Nothing re-checks connectivity when the modal mounts.
 *   3. It only clears on an `online` event. If the machine never actually went
 *      offline, that event never fires, and the modal stays.
 *
 * The result is a blocking modal, on a healthy connection, that survives a
 * reload - and whose own Refresh button reloads straight back into it.
 *
 * ---------------------------------------------------------------------------
 * HOW TO READ A RUN
 *
 * Every test below asserts what the app SHOULD do, and is marked `test.fail()`
 * because it does not do it yet. So:
 *
 *   ✘ in the output  = the defect is still open. Expected. The suite exits 0.
 *   ✓ / "expected to fail, but passed" = SOMEONE FIXED IT. The suite goes red.
 *     Delete that test's `test.fail()` line; it is now a real regression test.
 *
 * Written this way round on purpose: the assertions describe the behaviour we
 * want, so they double as the spec for the fix, and nobody skimming a green
 * run can mistake these for "working".
 *
 * The catch, and why the two control tests below exist: `test.fail()` swallows
 * ANY error in the test body as "expected". A site that will not load, or a
 * `persistOfflineFlag` that has stopped reproducing, therefore looks exactly
 * like the defect still being open. Two guards close that off - the controls
 * are not fail-marked, so they go red on their own, and each group's
 * preconditions sit in `beforeEach`, where a failure is reported honestly
 * rather than being absorbed by the modifier.
 *
 * The fix has two halves, and the tests are split to match:
 *   - Confirm `navigator.onLine === false` with a real request before believing
 *     it, and re-check so the modal clears itself when traffic resumes.
 *   - Drop `popupReducer` from the redux-persist whitelist: transient UI state
 *     should not survive a reload.
 * ---------------------------------------------------------------------------
 */
test.describe('Offline detection', () => {
  /**
   * The control, and the only test here that is expected to pass.
   *
   * It is what makes the rest meaningful: every other test proves the modal is
   * present when it should not be, which proves nothing if the modal were
   * simply always on screen. This also catches the boring failures - site down,
   * page not loading - that would otherwise hide inside an expected ✘.
   */
  test('a healthy connection shows no offline modal', async ({ page }) => {
    await page.goto('/browseproject', { waitUntil: 'domcontentloaded' });

    await expect(offlineModal(page)).toHaveCount(0);
    expect(await page.evaluate('navigator.onLine')).toBe(true);
  });

  /**
   * The second control, and the tripwire for this whole file.
   *
   * Every fail-marked test below depends on `persistOfflineFlag` still being
   * able to provoke the modal. That harness reaches into redux-persist by slice
   * name, and one half of the proposed fix is to drop `popupReducer` from the
   * persist whitelist - which would stop it reproducing. Because `test.fail()`
   * treats a missing modal as the expected failure, that change would leave all
   * six tests quietly reporting "defect still open" while asserting nothing.
   *
   * This test is deliberately NOT fail-marked, so it goes red instead. Red here
   * means one of: the site is down, or the defect is fixed. Either way, stop and
   * re-read the group below rather than trusting its ✘s.
   */
  test('the offline modal still reproduces', async ({ page }) => {
    await persistOfflineFlag(page);
    await page.goto('/browseproject', { waitUntil: 'domcontentloaded' });

    await expect(
      offlineModal(page).first(),
      'persistOfflineFlag no longer provokes the modal - the tests below are asserting nothing',
    ).toBeVisible({ timeout: 30_000 });
  });

  test.describe('a live blip', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/browseproject', { waitUntil: 'domcontentloaded' });

      // The listener is registered by a React effect, so the blip has to land
      // after the app has mounted - firing it at domcontentloaded hits nothing.
      // In the hook rather than the test: `test.fail()` would otherwise report
      // "the app never rendered" as though it were the defect.
      await expect(page.getByText('Browse Project').first()).toBeVisible({ timeout: 30_000 });
    });

    test('a momentary blip is not written to disk', async ({ page }) => {
      test.fail(true, 'the offline verdict is persisted into persist:root');

      await fakeOfflineEvent(page);
      await page.waitForTimeout(5_000);

      // Connectivity is re-observable on every boot and never worth restoring
      // from disk. Persisting it is what lets a two-second blip outlive itself.
      expect(
        await persistedPopupState(page),
        'the offline verdict was written to localStorage, where the next load will rehydrate it',
      ).not.toBe(OFFLINE_STATE);
    });
  });

  /**
   * Boot with the flag a blip would have left behind. Nothing else is wrong:
   * the machine is online and the site is reachable.
   */
  test.describe('a flag left over from a blip', () => {
    test.beforeEach(async ({ page }) => {
      await persistOfflineFlag(page);
      await page.goto('/browseproject', { waitUntil: 'domcontentloaded' });

      // "The app rendered at all" - the one precondition these tests share, and
      // the one that must not be confused with the defect. The header renders
      // behind the modal, so this holds whether or not the modal is up; whether
      // it IS up is what the bodies are here to argue about.
      await expect(
        page.getByRole('link', { name: 'Log in', exact: true }).first(),
        'the app never rendered - this is a broken site, not the offline defect',
      ).toBeVisible({ timeout: 30_000 });
    });

    test('a stale offline flag does not resurface on the next load', async ({ page }) => {
      test.fail(true, 'the persisted flag is rehydrated and shown without re-checking');

      await page.waitForTimeout(10_000);

      // Nothing re-checks connectivity when the modal mounts, so a verdict from
      // a previous session is shown as though it were current.
      await expect(
        offlineModal(page),
        'the app restored a stale "offline" verdict instead of re-checking',
      ).toHaveCount(0);
    });

    test('the app does not claim to be offline while its own requests succeed', async ({ page }) => {
      test.fail(true, 'navigator.onLine is trusted without confirming it');

      await expect(offlineModal(page).first()).toBeVisible({ timeout: 30_000 });

      // The evidence the app never gathers: the browser says it is online, and a
      // request from this very page succeeds. `navigator.onLine === false` is a
      // hint worth confirming, not a verdict worth blocking the app over.
      expect(await page.evaluate('navigator.onLine'), 'the browser reports itself online').toBe(true);
      expect(await networkReallyWorks(page), 'a live request from this page succeeded').toBe(true);

      await page.screenshot({ path: 'artifacts/offline-modal-while-online.png' });

      await expect(
        offlineModal(page),
        'the app says there is no internet connection, but the network demonstrably works',
      ).toHaveCount(0);
    });

    test('the offline modal is mounted once', async ({ page }) => {
      test.fail(true, 'the component is mounted twice, stacking two modals');

      await expect(offlineModal(page).first()).toBeVisible({ timeout: 30_000 });

      // Tracked apart from the trigger bug: fixing the `navigator.onLine` logic
      // would stop the modal appearing without fixing the duplicate mount, and
      // the second copy's backdrop is what intercepts clicks meant for the first.
      await expect(offlineModal(page)).toHaveCount(1);
    });

    test('Refresh clears the modal when the connection is fine', async ({ page }) => {
      test.fail(true, 'Refresh reloads into the same persisted modal');

      const modal = offlineModal(page);
      await expect(modal.first()).toBeVisible({ timeout: 30_000 });

      // The only remedy the modal offers. Because the verdict lives in
      // localStorage and nothing re-checks it on boot, reloading restores the
      // modal instead of clearing it - the user is left with no way out except
      // clearing site data.
      //
      // `.last()`, because the duplicate mount stacks a second modal (and its
      // backdrop) on top of the first, which intercepts clicks aimed at it.
      await modal.last().getByRole('button', { name: /Refresh/i }).click();
      await page.waitForTimeout(10_000);

      await expect(offlineModal(page)).toHaveCount(0);
    });

    /**
     * The other half of the damage: while it is up, nothing else can be used.
     *
     * `backdrop="static"` and `keyboard={false}` mean Escape and a backdrop click
     * are both refused, and the backdrop swallows every click on the site
     * beneath. A wrong verdict would be a nuisance on its own; combined with this
     * it locks the user out of a working site.
     */
    test('the page underneath stays usable', async ({ page }) => {
      test.fail(true, 'the modal backdrop blocks the whole page');

      await expect(offlineModal(page).first()).toBeVisible({ timeout: 30_000 });

      await page.getByRole('link', { name: 'Log in', exact: true }).first().click({ timeout: 10_000 });
      await expect(page).toHaveURL(/\/login\b/);
    });
  });
});
