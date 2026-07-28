import type { Locator, Page } from '@playwright/test';

/**
 * The app's offline modal ("You are offline"), and the state that drives it.
 *
 * How the app decides you are offline, from the bundle:
 *
 *   const check = () => navigator.onLine
 *     ? dispatch(popup({ modalType: '',                showModal: false }))
 *     : dispatch(popup({ modalType: 'INTERNETCHECKER', showModal: true  }));
 *   window.addEventListener('online',  check);
 *   window.addEventListener('offline', check);
 *
 * Two things follow, and both are why the modal turns up on a healthy
 * connection - see tests/e2e/connectivity.spec.ts:
 *
 * 1. The verdict is `navigator.onLine`, which reports whether the OS has a
 *    network interface, not whether the internet is reachable. It goes false
 *    during Wi-Fi roams, VPN switches and sleep/wake while requests still work.
 * 2. `popupReducer` is inside redux-persist's `persist:root`, so `showModal:
 *    true` is written to localStorage and rehydrated on the next load. Nothing
 *    re-checks connectivity on mount, and the modal only clears on an `online`
 *    event - which never arrives if you were online the whole time.
 */

/** The redux slice, inside persist:root, that decides whether the modal shows. */
export const POPUP_SLICE = 'popupReducer';

export const OFFLINE_STATE = JSON.stringify({
  modal: { modalType: 'INTERNETCHECKER', showModal: true },
});

/**
 * The modal itself. There are two of them on screen - the component is mounted
 * twice - so callers want `.first()`, and a count assertion documents the
 * duplicate rather than tripping strict mode on it.
 */
export const offlineModal = (page: Page): Locator =>
  page.locator('.modal.show').filter({ hasText: 'You are offline' });

/**
 * Leave a stale `showModal: true` in persist:root before the app boots, exactly
 * as a momentary `offline` event does, and let the app rehydrate it.
 *
 * This is the honest reproduction of the user-visible bug: the blip is over,
 * the machine is online, and the app still opens the modal on the next load.
 * Must be called before `goto`.
 */
export async function persistOfflineFlag(page: Page): Promise<void> {
  await page.addInitScript(
    `(() => {
      try {
        const raw = localStorage.getItem('persist:root');
        const root = raw ? JSON.parse(raw) : {};
        root[${JSON.stringify(POPUP_SLICE)}] = ${JSON.stringify(OFFLINE_STATE)};
        root._persist = root._persist || JSON.stringify({ version: -1, rehydrated: true });
        localStorage.setItem('persist:root', JSON.stringify(root));
      } catch {}
    })()`,
  );
}

/** Read the persisted popup slice back out of localStorage. */
export async function persistedPopupState(page: Page): Promise<string | null> {
  return page.evaluate(
    `(JSON.parse(localStorage.getItem('persist:root') || '{}')[${JSON.stringify(POPUP_SLICE)}]) ?? null`,
  ) as Promise<string | null>;
}

/**
 * Flip `navigator.onLine` to false and fire the `offline` event the browser
 * would fire - while the connection keeps working.
 */
export async function fakeOfflineEvent(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    window.dispatchEvent(new Event('offline'));
  })()`);
}

/** Can the browser still reach the site? Runs from the page's own origin. */
export async function networkReallyWorks(page: Page): Promise<boolean> {
  return page.evaluate(
    `fetch(location.origin + '/favicon.ico', { method: 'GET', cache: 'no-store' })
       .then(r => r.status > 0).catch(() => false)`,
  ) as Promise<boolean>;
}
