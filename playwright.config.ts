import { defineConfig } from '@playwright/test';
import { env } from './utils/env';
import { ISSUER_STATE } from './utils/session';

/**
 * The specs that drive the real login, and so must start signed out. Everything
 * else runs on the session the `setup` project parks (see tests/auth.setup.ts).
 */
const AUTH_SPECS = /e2e\/(login|signup|kyc|forgot-password)\.spec\.ts/;

/**
 * The specs that need no account at all - the marketing site, the offline modal
 * and the login wall seen from outside. No parked session means these are the
 * only coverage that still runs when `setup` cannot sign in.
 */
const PUBLIC_SPECS = /e2e\/(public-navigation|connectivity|route-guards)\.spec\.ts/;

/**
 * A manual tool rather than a test: it drives the real login and then blocks on
 * `page.pause()` for a human.
 *
 * It needs its own project because it must start signed OUT. Left in `app` it
 * inherited `storageState`, which put it on the authenticated site and then sent
 * it to /login - a page a signed-in session is redirected away from - so the one
 * flow it exists to exercise by hand was the one flow it could not reach.
 */
const EXPLORE_SPEC = /e2e\/login-then-explore\.spec\.ts/;

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // The dev environment is slow and the app has genuine races (see the ~14s
  // expired-session sequence in session-expiry.spec.ts), so a retry still earns
  // its keep. It no longer costs anything: retrying used to mean more captcha
  // submits, which is what made Cloudflare escalate. See `use.headless` below.
  retries: 2,
  // Serial - but for a reason that has nothing to do with captchas. The suite
  // shares ONE issuer account, and some specs write to it (settings.spec.ts
  // edits a personal detail; create-project publishes real projects). Parallel
  // workers would race on that single account's state.
  workers: 1,
  reporter: [['html', { open: 'never' }], ['list']],

  use: {
    baseURL: env.baseUrl,

    // `headless` is deliberately NOT set here - Playwright's default (headless)
    // is what we want.
    //
    // This suite used to pin `headless: false`, because Cloudflare Turnstile
    // would not issue a token to a headless browser and every guarded submit
    // button stayed disabled. The dev environment now serves Turnstile's
    // always-passes test sitekey: the widget answers `XXXX.DUMMY.TOKEN.XXX` in
    // ~130ms, identically headless and headed, with no interactive challenge to
    // fall back to. Verified headless: the whole `public` project, and
    // signup.spec.ts, which drives Turnstile on both the register form and the
    // OTP modal's separate widget.
    //
    // If this is ever pointed at staging or production the real sitekey applies
    // again, and `headless: false` has to come back with it - along with the
    // anti-burst pacing this config used to carry. See utils/turnstile.ts.

    // Left in place: it costs nothing, and it is one less way for an automated
    // browser to look like one if this is repointed at a real sitekey.
    launchOptions: {
      args: ['--disable-blink-features=AutomationControlled'],
    },

    // The app gates itself behind a geolocation check.
    permissions: ['geolocation'],
    geolocation: { latitude: 43.6532, longitude: -79.3832 }, // Toronto

    viewport: { width: 1366, height: 900 },
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    // Signed out, no dependencies: runs even when `setup` cannot log in.
    { name: 'public', testMatch: PUBLIC_SPECS },

    // Signed out and session-less, so the manual login tool can drive the real
    // login. `npm test` still collects it, but the spec's own EXPLORE guard
    // skips it - only `npm run explore:login` asks for it.
    { name: 'explore', testMatch: EXPLORE_SPEC, retries: 0 },

    // Signs in once and parks the session for `app` to reuse.
    //
    // This used to carry `retries: 0`, because a retried login meant two more
    // Turnstile challenges and it ran ahead of every `auth` spec - the exact
    // burst that made Cloudflare escalate. With the test sitekey in place a
    // retry costs nothing but time, and a transient failure here takes the whole
    // `app` project down with it, so it is now allowed to retry.
    { name: 'setup', testMatch: /auth\.setup\.ts/ },

    // The flows that sign in for real, so no stored session.
    { name: 'auth', testMatch: AUTH_SPECS },

    // Everything behind the login wall, on the parked session. Reusing it is
    // now purely a speed decision - a replayed session skips a login round-trip
    // - rather than the captcha-budget necessity it originally was.
    {
      name: 'app',
      testMatch: /e2e\/.*\.spec\.ts/,
      testIgnore: [AUTH_SPECS, PUBLIC_SPECS, EXPLORE_SPEC],
      dependencies: ['setup'],
      use: { storageState: ISSUER_STATE },
    },
  ],
});
