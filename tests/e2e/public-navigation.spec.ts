import { test, expect } from '../fixtures';
import { FOOTER_SITEMAP, PUBLIC_ROUTES, PublicSitePage } from '../../pages/PublicSitePage';
import { swal } from '../../utils/dialogs';

/**
 * The signed-out marketing site.
 *
 * Deliberately the cheapest tests in the suite: no login and no parked session.
 * They are the only coverage that still runs when `setup` is failing, which is
 * exactly when you most want to know whether the site is up.
 */
test.describe('Public navigation', () => {
  let site: PublicSitePage;

  test.beforeEach(async ({ page }) => {
    site = new PublicSitePage(page);
  });

  /**
   * One test per route rather than a loop inside a single test: a loop stops at
   * the first broken page and reports one failure, which hides how much of the
   * site is down. Separate tests name every casualty.
   */
  for (const route of PUBLIC_ROUTES) {
    test(`${route.name} (${route.path}) renders for a signed-out visitor`, async ({ page }) => {
      await site.goto(route.path);

      // Its own content, not just the shared header - see PublicSitePage.
      await expect(page.getByText(route.proof).first()).toBeVisible({ timeout: 30_000 });

      // A public page must not bounce a visitor who has no account.
      await expect(page).not.toHaveURL(/\/(login|forbidden)\b/);

      // Nor greet them with an error dialog.
      await expect(swal(page)).toBeHidden();
    });
  }

  test('offers a signed-out visitor a way to sign in and to register', async ({ page }) => {
    await site.goto('/browseproject');

    await expect(site.login).toBeVisible();
    await expect(site.signup).toBeVisible();

    await site.login.click();
    await expect(page).toHaveURL(/\/login\b/);
    await expect(page.getByText('Log in to Mabrook')).toBeVisible();

    await page.goBack();
    await site.signup.click();
    await expect(page).toHaveURL(/\/register\b/);
  });

  test('the footer sitemap reaches every public page', async ({ page }) => {
    // The footer is the site's own index of itself; a dead entry there is a
    // dead end for anyone browsing without an account.
    for (const [label, path] of FOOTER_SITEMAP) {
      await site.goto('/');

      const link = site.footerLink(label).first();
      await expect(link, `the footer has no "${label}" link`).toBeVisible();

      await link.click();

      // The label and the destination disagree by design here ("Browse
      // offering" -> /browseproject), so assert where it actually lands.
      await expect(page, `the footer's "${label}" did not open ${path}`).toHaveURL(
        new RegExp(`${path}\\b`),
      );
      await expect(swal(page)).toBeHidden();
    }
  });

  test('the home page links to project details that open', async ({ page }) => {
    await site.goto('/');

    // The cards come from an API a few seconds after the page itself.
    await expect(
      site.projectCards.first(),
      'the home page listed no projects to open',
    ).toBeVisible({ timeout: 30_000 });

    // The first is enough: they render from one template, so a second adds
    // page-load time without adding coverage.
    const href = await site.projectCards.first().getAttribute('href');
    expect(href, 'the project card has no href to follow').toBeTruthy();

    await site.goto(href as string);
    await expect(page).not.toHaveURL(/\/(login|forbidden)\b/);
    await expect(page.locator('body')).not.toContainText(/Internal Server Error/i);
  });

  test('an unknown route does not strand the visitor on a blank page', async ({ page }) => {
    await site.goto('/this-route-does-not-exist');

    // Whatever the app decides - a 404 page or a redirect home - it has to put
    // something on screen. A blank body is the failure this guards.
    await expect(page.locator('body')).not.toBeEmpty();
    await expect
      .poll(async () => (await page.locator('body').innerText()).trim().length, { timeout: 20_000 })
      .toBeGreaterThan(50);
  });

  /**
   * A project detail page is where a visitor decides whether to invest, so
   * "it loaded" is too weak a bar - the page can render its whole frame with
   * every number missing and still pass that. These are the figures the
   * decision rests on.
   */
  test('a project detail page shows the offering, not just the frame', async ({ page }) => {
    await site.goto('/');

    await expect(site.projectCards.first()).toBeVisible({ timeout: 30_000 });
    const href = await site.projectCards.first().getAttribute('href');
    expect(href, 'the home page listed no project to open').toBeTruthy();

    await site.goto(href as string);

    // The money, the terms, and the way in.
    await expect(page.getByText(/Soft cap/i).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Hard cap/i).first()).toBeVisible();
    await expect(page.getByText(/^Raised:/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /INVEST NOW/i }).first()).toBeVisible();

    // The detail tabs the issuer filled in through the create-project wizard.
    for (const tab of ['Overview', 'Updates', 'Team', 'Milestone', 'FAQ', 'Documents']) {
      await expect(page.getByText(tab, { exact: true }).first(), `no "${tab}" tab`).toBeVisible();
    }

    // Placeholder arithmetic leaking into the page - see the invalid-id test.
    await expect(page.locator('body')).not.toContainText(/NaN|undefined|Infinity/);
  });

  /**
   * KNOWN DEFECT - an unresolvable project id renders a complete, and entirely
   * fictional, offering page.
   *
   * /propertydetails/undefined answers with "Fail to Fetch / Invalid project
   * ID" in a dialog, and then renders the offering frame anyway: "NaNs left",
   * an empty percentage, "Raised: 0", "Soft cap 0", "Hard cap 0", a supply of
   * 0 - and a live INVEST NOW button on a project that does not exist.
   *
   * This is reachable in practice. The cards on the public pages are briefly
   * clickable before their data arrives, and one captured mid-load pointed at
   * exactly this URL. That race is timing-dependent and is deliberately not
   * asserted here - a test for it would be flaky - but where it lands is not:
   * this page is deterministic, and it is the half worth holding.
   *
   * `test.fail()`, so ✘ means the defect is open. See connectivity.spec.ts for
   * how to read these.
   */
  test('an unresolvable project id does not render a fictional offering', async ({ page }) => {
    test.fail(true, 'the app renders the offering frame with NaN/0 placeholders');

    await site.goto('/propertydetails/undefined');
    await expect(swal(page)).toBeVisible({ timeout: 30_000 });
    await expect(swal(page)).toContainText(/Invalid project ID/i);

    // Having admitted it cannot resolve the project, the app should not go on
    // to draw one. Least of all with a working INVEST NOW on it.
    await expect(
      page.locator('body'),
      'placeholder arithmetic rendered as though it were offering data',
    ).not.toContainText(/NaN/);
    await expect(
      page.getByRole('button', { name: /INVEST NOW/i }),
      'INVEST NOW offered on a project that could not be loaded',
    ).toHaveCount(0);
  });

  /**
   * The site's own links, followed.
   *
   * The footer test above checks the sitemap a visitor is offered; this checks
   * everything else the pages link to, which is where rot actually accumulates.
   * Seeded from the busiest pages and de-duplicated, so the cost is one load
   * per distinct destination rather than per link.
   */
  test('every internal link the public site offers actually opens', async ({ page }) => {
    test.slow();

    const seeds = ['/', '/browseproject', '/about', '/faq'];
    const targets = new Set<string>();

    for (const seed of seeds) {
      await site.goto(seed);
      await expect(page.locator('footer')).toBeVisible({ timeout: 30_000 });
      for (const link of await site.internalLinks()) targets.add(link);
    }

    expect(targets.size, 'found no internal links to crawl - the site did not render').toBeGreaterThan(5);

    // The project pages all render from one template, so one of them covers the
    // route; the rest would only add load time. Everything else is followed.
    const details = [...targets].filter((t) => t.startsWith('/propertydetails/'));
    const crawl = [...targets].filter((t) => !t.startsWith('/propertydetails/'));
    if (details[0]) crawl.push(details[0]);

    const broken: string[] = [];
    for (const target of crawl.sort()) {
      await site.goto(target);

      // This app renders client-side, so `domcontentloaded` fires well before
      // there is anything on the page - reading innerText straight after the
      // goto measures 0 characters on a perfectly healthy route. Poll until it
      // paints, and only call it broken if it never does.
      const painted = await expect
        .poll(async () => (await page.locator('body').innerText()).trim().length, {
          timeout: 20_000,
        })
        .toBeGreaterThan(50)
        .then(() => true)
        .catch(() => false);

      if (!painted) {
        broken.push(`${target} (never rendered)`);
        continue;
      }

      if (/Internal Server Error/i.test(await page.locator('body').innerText())) {
        broken.push(`${target} (server error)`);
      }
    }

    expect(broken, `these links go nowhere useful:\n  ${broken.join('\n  ')}`).toEqual([]);
  });

  test('the header Raise Fund call to action sends a visitor somewhere', async ({ page }) => {
    await site.goto('/');
    await expect(site.raiseFund).toBeVisible({ timeout: 30_000 });

    await site.raiseFund.click();

    // Raising funds needs an account, so the only sensible destinations are the
    // login wall or a signup path. What matters is that it does something -
    // a dead CTA in the header is the site's most expensive broken control.
    await expect
      .poll(() => page.url(), { timeout: 20_000 })
      .not.toMatch(/almabrook\.ca\/?$/);
  });

  /**
   * The footer newsletter form. Its validation message renders in a sibling
   * span rather than on the field, so there is no native tooltip to rely on.
   */
  test('the newsletter form refuses an address that is not one', async ({ page }) => {
    await site.goto('/');
    await expect(site.subscribeEmail).toBeVisible({ timeout: 30_000 });

    await site.subscribeEmail.fill('not-an-email');
    await site.subscribe.click();

    await expect(site.subscribeError).not.toBeEmpty({ timeout: 15_000 });
    // Rejected in the browser: nothing was sent, and the field keeps its value
    // so the visitor can correct it rather than retype it.
    await expect(site.subscribeEmail).toHaveValue('not-an-email');
  });
});
