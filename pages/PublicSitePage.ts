import type { Locator, Page } from '@playwright/test';

/**
 * The signed-out marketing site: everything reachable from the header and the
 * footer sitemap without an account.
 *
 * These pages cost nothing to test: they are outside the login wall, so they
 * need no parked session - which also means they still run when `setup` is
 * failing.
 */

/** A public route, and something on it that proves the page actually rendered. */
export interface PublicRoute {
  readonly path: string;
  readonly name: string;
  /** Text that only appears once the route's own content is on screen. */
  readonly proof: string | RegExp;
}

/**
 * Every route the signed-out header and footer link to.
 *
 * `proof` is deliberately page-specific: the header, footer and "Raise Fund"
 * button render on all of them, so asserting on those would pass even if the
 * route rendered nothing of its own.
 */
export const PUBLIC_ROUTES: readonly PublicRoute[] = [
  { path: '/', name: 'Home', proof: 'Secure your Future with Blockchain' },
  { path: '/browseproject', name: 'Browse Project', proof: 'Browse Project' },
  { path: '/how_to_invest', name: 'How to Invest', proof: 'How-to Videos' },
  { path: '/about', name: 'About', proof: 'Meet Team Mabrook' },
  { path: '/contact', name: 'Contact', proof: 'Ask questions or ask for help' },
  { path: '/faq', name: 'FAQ', proof: 'What can we help you find' },
  { path: '/blog', name: 'Blog', proof: 'Found more info on our Blog Page' },
  { path: '/whitePapers', name: 'Whitepapers', proof: 'Mabrook Whitepapers & Publications' },
  { path: '/shariahcompliance', name: 'Shariah Compliance', proof: "Mabrook's Shariah Compliance" },
  { path: '/privacyPolicy', name: 'Privacy Policy', proof: 'Privacy and Policy' },
  { path: '/termsCondition', name: 'Terms & Conditions', proof: 'Rules and Regulations' },
] as const;

/**
 * The footer sitemap, as the footer actually labels it.
 *
 * The labels are not the page titles - "Browse offering" opens Browse Project,
 * "How to Start" opens How to Invest - so this maps what a visitor clicks to
 * where it has to land.
 */
/**
 * Routes that require an account.
 *
 * All of them bounce a signed-out visitor to /login (verified against the dev
 * environment) - `/forbidden` is reserved for a session that has tokens but no
 * readable role, which is a signed-IN failure and cannot be reached from here.
 * See tests/auth.setup.ts for that second case.
 */
export const PROTECTED_ROUTES: readonly string[] = [
  '/settings',
  '/dashboard',
  '/project_management',
  '/investor/dashboard',
  '/pre_kyc',
] as const;

export const FOOTER_SITEMAP: ReadonlyArray<readonly [label: string, path: string]> = [
  ['Browse offering', '/browseproject'],
  ['How to Start', '/how_to_invest'],
  ['About us', '/about'],
  ['Contact us', '/contact'],
  ['Whitepapers', '/whitePapers'],
  ['Blog', '/blog'],
  ['FAQ', '/faq'],
  ['Privacy and Policy', '/privacyPolicy'],
  ['Terms and Conditions', '/termsCondition'],
] as const;

export class PublicSitePage {
  readonly login: Locator;
  readonly signup: Locator;
  readonly raiseFund: Locator;
  readonly subscribe: Locator;
  readonly subscribeEmail: Locator;
  readonly subscribeError: Locator;

  constructor(private readonly page: Page) {
    this.login = page.getByRole('link', { name: 'Log in', exact: true });
    this.signup = page.getByRole('link', { name: 'Sign up', exact: true });

    // Two "Raise Fund" buttons render on the home page - one in the header, one
    // in the body - so this must be narrowed or it trips strict mode.
    this.raiseFund = page.getByRole('button', { name: 'Raise Fund', exact: true }).first();

    // The footer newsletter form: an email input and a submit button, with the
    // validation message in a sibling span rather than on the field.
    this.subscribe = page.getByRole('button', { name: 'Subscribe', exact: true });
    this.subscribeEmail = page.locator('#id_subs');
    this.subscribeError = page.locator('.emailValidatin .text-danger');
  }

  async goto(path: string): Promise<void> {
    await this.page.goto(path, { waitUntil: 'domcontentloaded' });
  }

  /** A footer sitemap link, e.g. 'FAQ'. Scoped to avoid the header's copies. */
  footerLink(name: string): Locator {
    return this.page.locator('footer').getByRole('link', { name, exact: true });
  }

  /** Every in-app path the current page links to. */
  async internalLinks(): Promise<string[]> {
    return this.page.evaluate(`[...new Set(
      [...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href'))
    )]`) as Promise<string[]>;
  }

  /**
   * The project cards, which arrive from an API several seconds after the rest
   * of the page. Waiting on the links themselves rather than a fixed pause.
   */
  get projectCards(): Locator {
    return this.page.locator('a[href^="/propertydetails/"]');
  }
}
