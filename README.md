# Mabrook Automation

End-to-end tests for the [Mabrook](https://development.almabrook.ca) platform, written with
Playwright. The suite covers the authentication flows (login and signup, both ending in an
OTP challenge), KYC, and the issuer's Settings page.

## Setup

```bash
npm install
npx playwright install chromium
```

Then create a `.env` file in the project root (it is git-ignored):

```ini
BASE_URL=https://development.almabrook.ca   # optional, this is the default
ISSUER_EMAIL=someone@yopmail.com            # an existing, verified account
ISSUER_PASSWORD=...
TEST_OTP=123456                             # the fixed OTP the dev env accepts
```

`ISSUER_EMAIL` / `ISSUER_PASSWORD` are the credentials the login tests sign in with.
`TEST_OTP` is the static six-digit code the development environment accepts for every OTP
challenge — the tests do not read real email or SMS.

## Running the tests



```bash
npm test                 # the whole suite
npm run test:public      # the signed-out site (no login, no session)
npm run test:app         # everything behind the login wall (fast, on the parked session)
npm run test:settings    # the Settings page only
npm run test:login       # login flow only
npm run test:signup      # signup flow only
npm run test:debug       # step through with the Playwright inspector
npm run report           # open the HTML report from the last run
```

To run a single test by name:

```bash
npx playwright test -g "logs in with valid credentials"
```

## Four projects, and why

| Project | What it runs | Signed in? |
| --- | --- | --- |
| `public` | `public-navigation` / `connectivity` specs — the marketing site | no, and never needs to be |
| `setup` | `tests/auth.setup.ts` — logs in once, parks the session in `.auth/jawad.json` | becomes signed in |
| `auth` | `login` / `signup` / `kyc` specs — these *are* the login flow | no, by design |
| `app` | everything else (Settings, investor dashboard, …) | reuses the parked session |

`public` has **no `dependencies`**, so it does not wait on `setup` and is not skipped when
`setup` fails. That is the point: when a login problem takes out the rest of the suite,
`public` still reports whether the site itself is up.

Turnstile guards **login and OTP** only. The session behind it is a plain `accessToken` in
localStorage, so `storageState` carries it: a replayed session reaches the app without
driving a login at all. That is why `app` specs never sign in — `setup` does it once, they
reuse it, and a full `app` run takes about a minute.

`setup` re-checks the parked session before spending a login, so back-to-back runs while
iterating on a spec cost nothing. Delete `.auth/` to force a fresh login.

`.auth/` is git-ignored: it holds a live access token.

`workers: 1` / `fullyParallel: false` are pinned because the suite shares **one issuer
account** and some specs write to it (`settings.spec.ts` edits a personal detail,
`create-project.spec.ts` publishes real projects). Parallel workers would race on that
single account's state. This used to be pinned for the captcha rate as well; it no longer
needs to be.

### Headless: fine on dev

The dev environment serves Cloudflare Turnstile's **always-passes test sitekey**. The widget
resolves to the literal token `XXXX.DUMMY.TOKEN.XXX` in about 130ms, identically headless
and headed, and cannot fall back to an interactive challenge. So the suite runs headless,
needs no virtual display, and does not have to pace itself between runs.

This was not always true. Under the real sitekey Turnstile never issued a token to a
headless browser, so `headless: false` was pinned and a burst of submits from one IP made
Cloudflare escalate to an un-automatable challenge. **If you point `BASE_URL` at staging or
production, all of that comes back**: re-pin `headless: false`, expect intermittent token
timeouts, and do not set `locale` or spread a `devices[...]` preset (a browser identity that
disagrees with the run's IP reads as a bot signal and the token is silently withheld).

## How the tests handle the captcha

There is no solver and no bypass — the tests wait for the widget to resolve itself, and it
signals this by writing a token into a hidden `input[name="cf-turnstile-response"]`. The app
keeps the submit button disabled until that token exists, so the wait is still required even
with the test key: the token arrives asynchronously and clicking without waiting races it.

**The widget must not be stubbed.** The login endpoint would accept a forged token, but the
OTP-verify endpoint validates server-side and answers "Captcha verification failed" — so
even the dummy token has to come from the real widget.

`waitForTurnstile()` in [`utils/turnstile.ts`](utils/turnstile.ts) polls for exactly that: it
waits until the hidden input is non-empty, up to 45 seconds. It matches on the input's `name`
attribute because Turnstile randomises the element id on every render.

Two widgets are in play and they must not be confused:

| Where | Waited on by |
| --- | --- |
| The login form | `LoginPage.submitCredentials()` |
| The OTP modal (its own, separate widget) | `OtpModal.waitUntilReady()`, scoped to `.modal.show` |

The scope on the second one matters. Without it the check would match the login form's
already-solved widget sitting behind the modal, pass instantly, and then click a Verify
button that is still disabled.

On dev, a `waitForTurnstile()` timeout no longer means "Cloudflare escalated" — the test
sitekey resolves in ~130ms and cannot escalate. It means the run is pointed somewhere other
than dev, or the test sitekey has been removed. Check `BASE_URL` first.

## Other things the app does that the tests work around

**Geolocation.** Every page runs a geolocation check on load and on submit, and shows a
blocking "Enable location access" dialog when it fails — the dialog's backdrop swallows
clicks, so nothing else can proceed. Playwright's context `geolocation` alone was not enough
(`getCurrentPosition` still timed out), so `stubGeolocation()` in
[`utils/geolocation.js`](utils/geolocation.js) overrides the browser API directly. It is
applied to the context by the `test` fixture, so every test gets it for free.

**Stacked dialogs.** Submitting the login or signup form sends an OTP and shows *two* dialogs
at once: a SweetAlert2 "OTP sent successfully" toast on top of the OTP modal. The toast has
to be dismissed before the modal underneath is usable — that is what `dismissOtpSentToast()`
is for.

**OTP boxes need real keystrokes.** The six OTP boxes auto-advance on keypress. Using
`locator.fill()` sets the values without driving that, which leaves Verify disabled, so
`OtpModal.enterCode()` types with `page.keyboard` instead.

**Settings renders read-only.** Every field on Personal Details is `disabled` until you click
its own pencil button; filling one without unlocking it first fails on a disabled element.
`SettingsPage.editField()` / `setField()` do the unlocking. The free-text areas (goals,
achievement, bio) are the exception and start editable.

**The Settings tabs are not buttons.** They are react-bootstrap `<Tabs>`, which render
`<button role="tab">`. Their accessible role is `tab`, so `getByRole('button')` never matches
and a click on one just times out — with no hint that the locator is the problem. Use
`getByRole('tab')`, which is what `SettingsPage.openTab()` does.

## Known defects the tests pin

Two conventions are in use here, and they read in opposite directions.

**`test.fail()` — assert the fix, expect it to fail** (`connectivity.spec.ts`, `kyc.spec.ts`).
The assertions describe what the app *should* do and are marked `test.fail()`, so:

| In the output | Means |
| --- | --- |
| `✘` | the defect is still open — expected, and **the suite still exits 0** |
| `✓`, or "expected to fail, but passed" | **someone fixed it** — the suite goes red. Delete the `test.fail()` line; the test is now a real regression test. |

Preferred for anything new. The defect is visible in every run, nobody skimming a green run
mistakes it for "working", the assertion doubles as the spec for the fix, and CI is still
usable as a merge gate.

**Assert the defect, paired with a `test.fixme`** (`investor-dashboard.spec.ts`,
`settings.spec.ts`). The older style: the test asserts the *broken* behaviour and passes
while the bug is open, with a `test.fixme` alongside describing the fix. When it starts
failing, the bug was fixed — delete it and enable its `fixme`. The catch is that a `✓` next
to a known defect reads as "fine" at a glance.

Whichever style, keep one genuine assertion nearby as a control — `a healthy connection
shows no offline modal` is there so that a site outage surfaces as a real failure instead of
hiding inside an expected `✘`.

| Where | What happens |
| --- | --- |
| `/investor/dashboard` as an issuer | `/v2/users/investors/dashboard` and `/v2/users/investment-history/dashboard` answer **500** `{"message":"Internal Server Error"}`; the UI shows "Unable to load / Internal Server Error". Refusing an issuer is right; a 500 is not — this is a 403/404 with a reason. |
| Saving Personal Details | `PUT /v2/users/{id}` **persists the change and then answers 500** with `kyc_ms error: Error 409: Level basic-kyb-level is read-only`. The user is told their save failed when it succeeded; the only way to learn otherwise is to reload. |
| "You are offline" on a working connection | See below — a blocking modal that outlives the blip that caused it. |

### The offline modal

The one users hit most, and the reason `connectivity.spec.ts` exists. From the bundle:

```js
const check = () => navigator.onLine
  ? dispatch(popup({ modalType: '',                showModal: false }))
  : dispatch(popup({ modalType: 'INTERNETCHECKER', showModal: true  }));
window.addEventListener('online',  check);
window.addEventListener('offline', check);
```

Three things go wrong together:

1. **`navigator.onLine` is the whole verdict.** It reports whether the OS has a network
   interface, not whether the internet is reachable — it goes false during Wi-Fi roams, VPN
   switches and sleep/wake while requests keep succeeding.
2. **The verdict is persisted.** `popupReducer` sits inside redux-persist's `persist:root`,
   so `showModal: true` is written to localStorage and *rehydrated on the next load*.
   Nothing re-checks connectivity when the modal mounts.
3. **It only clears on an `online` event** — which never fires if the machine never actually
   went offline.

So one momentary blip leaves a modal that: appears on a healthy connection, blocks the whole
page (`backdrop="static"`, `keyboard={false}`), survives a reload, and whose own **Refresh
button reloads straight back into it**. It is also mounted twice, so there are two stacked
copies. The tests reproduce this without touching the network — they plant the same
localStorage flag a blip leaves behind, then assert a live request from that page still
succeeds while the modal claims otherwise.

The fix has two halves: confirm `navigator.onLine === false` with a real request before
believing it (and re-check so it self-clears), and drop `popupReducer` from the persist
whitelist — transient UI state should not survive a reload.

## Layout

```
pages/           Page objects
  LoginPage.ts
  SignupPage.ts
  SettingsPage.ts  Tabs are role="tab"; fields unlock via a per-field pencil
  KycPage.ts
  Yopmail.ts
  OtpModal.ts    Shared by login and signup — the same modal follows either submit
  PublicSitePage.ts  The signed-out site: route list, header CTAs, footer sitemap
tests/
  fixtures.ts    Extends Playwright's `test` with the geolocation stub and page objects
  auth.setup.ts  Logs in once and parks the session for the `app` project
  e2e/
    login.spec.ts
    signup.spec.ts
    kyc.spec.ts
    settings.spec.ts
    investor-dashboard.spec.ts
    public-navigation.spec.ts  The signed-out site — needs no account
    connectivity.spec.ts       The "You are offline" modal
utils/
  dialogs.ts     SweetAlert2 helpers
  connectivity.ts  The offline modal, and how to reproduce it without a real outage
  turnstile.ts   Waits for the captcha to issue its token
  geolocation.ts
  session.ts     Where the parked session lives
  onboard.ts     Registers + activates + logs in a throwaway user (for KYC)
```

Failures retain a trace, a screenshot and a video (see `test-results/`); open the last run's
report with `npm run report`.
