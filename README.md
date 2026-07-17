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
npm run test:app         # everything behind the login wall (fast, no captcha)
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

## Three projects, and why

| Project | What it runs | Signed in? |
| --- | --- | --- |
| `setup` | `tests/auth.setup.ts` — logs in once, parks the session in `.auth/jawad.json` | becomes signed in |
| `auth` | `login` / `signup` / `kyc` specs — these *are* the login flow | no, by design |
| `app` | everything else (Settings, investor dashboard, …) | reuses the parked session |

The suite's scarce resource is Cloudflare Turnstile (see below), and it only ever guards
**login and OTP**. The session behind it is a plain `accessToken` in localStorage, so
`storageState` carries it: a replayed session reaches the app with **no challenge at all**.
That is why `app` specs never log in — `setup` does it once, they reuse it, and a full `app`
run costs zero captchas and takes about a minute.

`setup` re-checks the parked session before spending a login, so back-to-back runs while
iterating on a spec cost nothing. Delete `.auth/` to force a fresh login.

`.auth/` is git-ignored: it holds a live access token.

`workers: 1` / `fullyParallel: false` are still pinned for the captcha rate, which only
`auth` is subject to; `app` specs could be parallelised if they ever get slow enough to
care.

### The suite runs headed, on purpose

The auth forms are guarded by Cloudflare Turnstile, and **Turnstile never issues a token to
a headless browser** — which leaves the submit button permanently disabled and every auth
test timing out. So `headless: false` is pinned in `playwright.config.js`, along with
`--disable-blink-features=AutomationControlled`. There is no `npm run test:headless`, and
adding one will not work.

On a headless CI box you therefore need a virtual display:

```bash
xvfb-run -a npm test
```

`workers: 1` and `fullyParallel: false` are also deliberate: the tests share one account and
one OTP, so they must not race each other.

## How the tests handle the captcha

There is no solver and no bypass — the tests wait for Turnstile to solve itself. In its
managed mode Turnstile clears a real browser without any user interaction, and signals this
by writing a token into a hidden `input[name="cf-turnstile-response"]`. The app keeps the
submit button disabled until that token exists.

`waitForTurnstile()` in [`utils/dialogs.js`](utils/dialogs.js) polls for exactly that: it
waits until the hidden input is non-empty, up to 60 seconds. It matches on the input's `name`
attribute because Turnstile randomises the element id on every render.

Two widgets are in play and they must not be confused:

| Where | Waited on by |
| --- | --- |
| The login form | `LoginPage.submitCredentials()` |
| The OTP modal (its own, separate widget) | `OtpModal.waitUntilReady()`, scoped to `.modal.show` |

The scope on the second one matters. Without it the check would match the login form's
already-solved widget sitting behind the modal, pass instantly, and then click a Verify
button that is still disabled.

If Cloudflare ever escalates to an *interactive* challenge, no token is issued, the wait
times out after 60s, and the auth tests fail with a timeout that does not obviously point at
the captcha. If that starts happening, the fix is to have the dev environment use
Cloudflare's always-passes test sitekey (`1x00000000000000000000AA`), which would also let
the suite go headless.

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

Both are the same shape: an outcome the server can name, escaping as a raw 500 with an
internal error string the UI prints verbatim. Each is pinned by a test asserting **the
defect**, paired with a `test.fixme` describing the fix. When a pinning test starts failing,
the bug was fixed: delete it and enable its `fixme`.

| Where | What happens |
| --- | --- |
| `/investor/dashboard` as an issuer | `/v2/users/investors/dashboard` and `/v2/users/investment-history/dashboard` answer **500** `{"message":"Internal Server Error"}`; the UI shows "Unable to load / Internal Server Error". Refusing an issuer is right; a 500 is not — this is a 403/404 with a reason. |
| Saving Personal Details | `PUT /v2/users/{id}` **persists the change and then answers 500** with `kyc_ms error: Error 409: Level basic-kyb-level is read-only`. The user is told their save failed when it succeeded; the only way to learn otherwise is to reload. |

## Layout

```
pages/           Page objects
  LoginPage.ts
  SignupPage.ts
  SettingsPage.ts  Tabs are role="tab"; fields unlock via a per-field pencil
  KycPage.ts
  Yopmail.ts
  OtpModal.ts    Shared by login and signup — the same modal follows either submit
tests/
  fixtures.ts    Extends Playwright's `test` with the geolocation stub and page objects
  auth.setup.ts  Logs in once and parks the session for the `app` project
  e2e/
    login.spec.ts
    signup.spec.ts
    kyc.spec.ts
    settings.spec.ts
    investor-dashboard.spec.ts
utils/
  dialogs.ts     SweetAlert2 helpers
  turnstile.ts   Waits for the captcha to issue its token
  geolocation.ts
  session.ts     Where the parked session lives
  onboard.ts     Registers + activates + logs in a throwaway user (for KYC)
```

Failures retain a trace, a screenshot and a video (see `test-results/`); open the last run's
report with `npm run report`.
