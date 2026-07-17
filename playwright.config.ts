import { defineConfig } from '@playwright/test';
import { env } from './utils/env';
import { ISSUER_STATE } from './utils/session';

/**
 * The specs that drive the real login, and so must start signed out. Everything
 * else runs on the session the `setup` project parks (see tests/auth.setup.ts).
 */
const AUTH_SPECS = /e2e\/(login|signup|kyc)\.spec\.ts/;

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // Cloudflare starts serving interactive (un-automatable) Turnstile challenges
  // when it sees a burst of captcha-guarded submits from one IP, so a run of
  // these tests will occasionally lose a token. A retry a moment later passes.
  retries: 2,
  // Serial, for the same reason: parallel workers multiply the captcha rate.
  workers: 1,
  reporter: [['html', { open: 'never' }], ['list']],

  use: {
    baseURL: env.baseUrl,

    // Cloudflare Turnstile does not issue a token to a headless browser, which
    // leaves the submit button permanently disabled. Runs must be headed.
    headless: false,
    launchOptions: {
      args: ['--disable-blink-features=AutomationControlled'],
    },

    // The app gates itself behind a geolocation check.
    permissions: ['geolocation'],
    geolocation: { latitude: 43.6532, longitude: -79.3832 }, // Toronto

    // Do not set `locale` here, and do not spread a `devices[...]` preset: both
    // pin browser identity (Accept-Language, user-agent) to values that
    // disagree with the machine the run originates from. Turnstile reads the
    // mismatch as a bot signal, withholds its token, and the submit button
    // never enables.

    viewport: { width: 1366, height: 900 },
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    // Signs in once and parks the session for `app` to reuse.
    { name: 'setup', testMatch: /auth\.setup\.ts/ },

    // The captcha-guarded flows: these log in for real, so no stored session.
    { name: 'auth', testMatch: AUTH_SPECS },

    // Everything behind the login wall. A replayed session costs no Turnstile
    // challenge, so these are free to run as often as needed.
    {
      name: 'app',
      testMatch: /e2e\/.*\.spec\.ts/,
      testIgnore: AUTH_SPECS,
      dependencies: ['setup'],
      use: { storageState: ISSUER_STATE },
    },
  ],
});
