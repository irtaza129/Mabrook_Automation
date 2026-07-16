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
