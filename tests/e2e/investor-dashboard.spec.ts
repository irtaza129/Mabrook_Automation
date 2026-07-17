import { test, expect } from '../fixtures';

/**
 * /investor/dashboard, opened by an issuer account.
 *
 * KNOWN DEFECT - the app has no way to say "this account is not an investor".
 * Both of the page's APIs answer 500 with a bare
 *   {"message":"Internal Server Error","status":false}
 * and the UI renders that string straight through to the user:
 *   "Unable to load / Internal Server Error".
 *
 * Refusing an issuer here is correct; expressing it as a 500 is not. A role the
 * server can see from the token is a policy decision, not a server fault, so it
 * belongs in the 4xx family (403, or 404 to avoid confirming the route) with a
 * domain-specific message the UI can show. As written, a real outage and a
 * perfectly healthy "wrong account type" are indistinguishable - to the user,
 * to the tests, and to whoever is watching the error rate.
 *
 * These tests pin the defect rather than assert it is fine: `documents the 500`
 * is expected to FAIL once the API is corrected, which is the signal to delete
 * it and enable `the fix` below.
 */
const INVESTOR_APIS = [/\/v2\/users\/investors\/dashboard/, /\/v2\/users\/investment-history\/dashboard/];

test.describe('Investor dashboard, as an issuer', () => {
  test('documents the 500 the app returns instead of a role refusal', async ({ page }) => {
    const failures: { url: string; status: number; body: string }[] = [];

    page.on('response', async (response) => {
      if (!INVESTOR_APIS.some((api) => api.test(response.url()))) return;
      failures.push({
        url: new URL(response.url()).pathname,
        status: response.status(),
        body: await response.text().catch(() => ''),
      });
    });

    await page.goto('/investor/dashboard', { waitUntil: 'domcontentloaded' });

    await expect.poll(() => failures.length, { timeout: 30_000 }).toBeGreaterThan(0);

    for (const failure of failures) {
      expect(
        failure.status,
        `${failure.url} answered ${failure.status}. An issuer asking for investor data is a ` +
          'refusable request, not a server fault - this should be 403/404 with a message ' +
          'naming the reason. If this assertion fails, the API was fixed: delete this test ' +
          'and enable "the fix" below.',
      ).toBe(500);
      expect(failure.body).toContain('Internal Server Error');
    }
  });

  test('leaks the raw server error into the UI', async ({ page }) => {
    await page.goto('/investor/dashboard', { waitUntil: 'domcontentloaded' });

    const dialog = page.locator('.swal2-popup');
    await expect(dialog).toBeVisible({ timeout: 30_000 });

    // "Internal Server Error" is transport-layer wording with nothing in it for
    // the person reading it: no reason, and nothing they could do about it.
    await expect(dialog).toContainText('Internal Server Error');
    await expect(dialog).toContainText('Unable to load');

    // What the user should be told instead - none of it is present today.
    await expect(dialog).not.toContainText(/investor account|not an investor|issuer account/i);

    await page.screenshot({ path: 'artifacts/investor-dashboard-500.png' });
  });

  test.fixme('the fix: refuses the issuer with a 403 and an explanation', async ({ page }) => {
    const statuses: number[] = [];
    page.on('response', (response) => {
      if (INVESTOR_APIS.some((api) => api.test(response.url()))) statuses.push(response.status());
    });

    await page.goto('/investor/dashboard', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => statuses.length).toBeGreaterThan(0);

    // A refusal, not a fault.
    for (const status of statuses) expect(status).toBeGreaterThanOrEqual(400);
    for (const status of statuses) expect(status).toBeLessThan(500);

    // And said in terms of the account, not the transport.
    await expect(page.locator('.swal2-popup, body')).toContainText(
      /investor account|not an investor|issuer account/i,
    );
  });
});
