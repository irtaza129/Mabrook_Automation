import type { Locator, Page } from '@playwright/test';

// The app uses SweetAlert2 for every notification - success, error, and the
// "OTP sent" toast that stacks on top of the OTP modal.

/** The SweetAlert2 dialog currently on screen, if any. */
export const swal = (page: Page): Locator => page.locator('.swal2-popup');

/**
 * Does this element turn up within `timeout`?
 *
 * locator.isVisible() answers immediately and ignores any timeout, so it says
 * "no" to anything that has not rendered *yet* - which is most of this app's
 * dialogs. Only waitFor() actually waits, so optional UI must be probed here.
 */
export async function appears(locator: Locator, timeout = 10_000): Promise<boolean> {
  try {
    await locator.waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}

/** Wait for a SweetAlert2 dialog and return its text. */
export async function waitForDialog(
  page: Page,
  { hasText, timeout = 30_000 }: { hasText?: string | RegExp; timeout?: number } = {},
): Promise<string> {
  const dialog = hasText ? page.locator('.swal2-popup', { hasText }) : swal(page);
  await dialog.waitFor({ state: 'visible', timeout });
  return (await dialog.innerText()).trim();
}

/** Click the dialog's confirm button (OK / Got it) and wait for it to close. */
export async function confirmDialog(page: Page, { timeout = 15_000 } = {}): Promise<void> {
  await page.locator('button.swal2-confirm').click();
  await swal(page).waitFor({ state: 'hidden', timeout });
}

/**
 * If a SweetAlert is up, prefer OK; otherwise try the close (X) button.
 * No-ops when nothing is visible — useful after Save / Next in the wizard.
 */
export async function dismissDialogIfPresent(page: Page): Promise<void> {
  if (!(await swal(page).isVisible().catch(() => false))) return;

  // Prefer DOM click — Playwright actionability can stall on the swal backdrop.
  const clicked = await page
    .evaluate(() => {
      const btn =
        (document.querySelector('.swal2-container button.swal2-confirm') as HTMLElement | null) ??
        ([...document.querySelectorAll('button')].find((b) => /^OK$/i.test(b.textContent?.trim() ?? '')) as
          | HTMLElement
          | undefined);
      if (!btn) return false;
      btn.click();
      return true;
    })
    .catch(() => false);

  if (!clicked) {
    const ok = page
      .locator('.swal2-container button.swal2-confirm')
      .or(page.getByRole('button', { name: /^OK$/i }));
    await ok.first().click({ force: true }).catch(() => {});
  }

  await swal(page).waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {});
}

/**
 * Dismiss any optional dashboard alert (Server Error, Warning, welcome toast).
 * No-op when nothing appears — safe even if the backend bug is fixed later.
 */
export async function dismissOptionalDashboardDialogs(
  page: Page,
  { settleMs = 3_000 }: { settleMs?: number } = {},
): Promise<void> {
  // Same operation as clearSuccessModals, with a shorter default settle: keep
  // clicking OK until nothing is left on screen. Kept as its own name because
  // the call sites read differently - this one is "whatever the dashboard threw
  // at us", that one is "the save dialog we are expecting".
  await clearSuccessModals(page, { settleMs });
}

/**
 * Success modals (e.g. "Project overview saved.") often appear *after* the
 * stepper already advanced. Keep clicking OK until the page stays clear.
 *
 * `settleMs` is a ceiling, not a duration: the loop returns as soon as nothing
 * has appeared for `quietMs`. It used to poll to the deadline unconditionally,
 * which meant every call cost its full budget even on a page that was already
 * clear - and the create-project wizard makes ~20 of these calls per run.
 */
export async function clearSuccessModals(
  page: Page,
  { settleMs = 6_000, quietMs = 1_200 }: { settleMs?: number; quietMs?: number } = {},
): Promise<void> {
  const deadline = Date.now() + settleMs;
  let quietSince = Date.now();

  while (Date.now() < deadline) {
    if (await swal(page).isVisible().catch(() => false)) {
      await dismissDialogIfPresent(page);
      // A dialog just went away; another may be queued behind it, so restart
      // the quiet window rather than leaving on the next pass.
      quietSince = Date.now();
      continue;
    }
    // Nothing on screen. Late arrivals are the whole reason this polls, so
    // hold the window open for them - but once it passes, stop waiting.
    if (Date.now() - quietSince >= quietMs) break;
    await page.waitForTimeout(150);
  }

  await dismissDialogIfPresent(page);
}

/**
 * After Save / Publish: wait for the success SweetAlert, click OK, then
 * keep clearing any delayed follow-up dialogs.
 */
export async function confirmSuccessDialog(
  page: Page,
  { timeout = 15_000 }: { timeout?: number } = {},
): Promise<void> {
  const appeared = await swal(page)
    .waitFor({ state: 'visible', timeout })
    .then(() => true)
    .catch(() => false);

  if (appeared) {
    await dismissDialogIfPresent(page);
  }

  // Overview/Team success can show late — keep clearing briefly.
  await clearSuccessModals(page, { settleMs: 3_000 });
}

/**
 * Block until no SweetAlert is covering the page.
 *
 * The question is "is something in the way right now", not "might something
 * turn up" - that is `clearSuccessModals`, and every call site here is already
 * preceded by one. So a clear page returns immediately instead of paying a
 * settle window it has no use for.
 */
export async function waitForNoDialog(page: Page, { timeout = 5_000 } = {}): Promise<void> {
  if (!(await swal(page).isVisible().catch(() => false))) return;

  await clearSuccessModals(page, { settleMs: Math.min(timeout, 3_000) });
  await swal(page).waitFor({ state: 'hidden', timeout }).catch(() => {});
  await dismissDialogIfPresent(page);
}
