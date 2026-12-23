# API and integration preservation

Source: main `ba74431`. Purpose: a list of what front-end, design and motion work must leave alone. Server paths: `server/index.js` is `S`, front end `src/main.jsx` is `M`.

## 1. The `api()` helper (`M:111-134`)

| Behaviour | Line | Do not change |
|---|---|---|
| Base path `const API = "/api/v1"` | `M:110` | Every route is under `/api/v1`. Nginx and CSP `connect-src 'self'` assume same origin. |
| `PREVIEW_MODE` (`VITE_SITE_PREVIEW`) sends calls to `src/preview-api.js` (browser-local emulation) | `M:108`, `M:112` | `npm run build` builds this mode; `build:ec2` builds the real API (`package.json:11-12`). Never ship the preview build to the server. |
| `credentials: "same-origin"` and `Content-Type: application/json` | `M:119-123` | The session is a cookie. |
| `headers` merged after `...options` | `M:114-118`, `M:122` | A past bug lost the content type on calls with their own headers and broke every paid checkout. Keep the order. |
| 401 `session_ended` fires `usam:session-ended` | `M:126` | `AppState` listens and signs the tab out (`M:408-409`). |
| 403 `muted` / `banned_from_community` fires `usam:restricted` | `M:129-130` | Shows the restriction notice (`M:469-478`). |
| Non-2xx throws `Error(json.error)` with `body` | `M:131` | Pages map the code to text. |

Checkout sends `Idempotency-Key` on `POST /subscriptions` (`M:13059`).

## 2. Auth and session

| Item | Where |
|---|---|
| Cookie `usam_session`, `httpOnly`, `sameSite: "lax"`, `secure` from `COOKIE_SECURE`, `path /` | `server/security.js:18-26` |
| Session lookup by cookie, sliding `lastSeenAt` | `S:309-345` |
| Staff sessions (moderator and up) have idle and absolute limits | `S:298-330`, `staffSessionExpired` |
| Deleted or suspended users lose the session at once | `S:331-340` |
| Current user: `GET /api/v1/me` | `S:936`; used at start (`M:384-388`) |
| Verification gate `requireVerified` | `S:483` |
| Password policy: at least 10 characters, letters and digits | `server/security.js:29-36` |
| Return path after sign-in: same-site paths only, no `//host`, no backslash, no control characters | `safeReturnPath`, `M:160` |
| Platform flags and CMS text | `GET /api/v1/platform-config` (`S:3618-3640`); failure is non-fatal (`M:369-373`) |

Front-end work must not: store tokens in `localStorage`, add auth headers, change cookie names, or move the app to another origin.

## 3. Content Security Policy (`S:215-240`)

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
font-src 'self'; img-src 'self' data: https:; connect-src 'self';
frame-src 'none' (the gateway host is added to script-src, connect-src and frame-src only while PAYMENTS_ENABLED=true); object-src 'none'; base-uri 'self';
form-action 'self'; frame-ancestors 'none'
```

Also set on every response: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` (`S:233-241`); HSTS in production; `Cache-Control: no-store` on `/api/` (`S:243`). Uploaded media is served with `default-src 'none'; sandbox` (`S:201`).

Consequences for front-end work:

| Rule | Reason |
|---|---|
| No inline `<script>`; every script is a file | `script-src 'self'`. This is why `public/boot.js` is an external file (`boot.js:1-7`). |
| No outside font, script, analytics or CDN request | `font-src`, `script-src`, `connect-src` are `'self'`. `e2e/fonts.spec.js` fails on an outside request. |
| Inline `style=` is allowed, inline `<style>` blocks are not recommended | React `style` attributes need `'unsafe-inline'` for styles. |
| Images may come from any `https:` or `data:` | Avatars on S3 or a CDN. |
| WebGL, Lottie and GSAP run under `script-src 'self'` | Lottie uses `lottie_light` (no `eval`) (`docs/DESIGN_SYSTEM.md:34`). |

## 4. Payments are OFF

| Fact | Where |
|---|---|
| `PAYMENTS_ENABLED` defaults to `false` | `server/config.js` (`mpgs.enabled`) |
| Enabling it without HMAC secret, secret key or public key stops the app at start | `server/config.js:184-187` |
| While off, a start warning says paid plans stay pending until an admin confirms payment | `server/config.js:209-210` |
| Install script writes `PAYMENTS_ENABLED=false` | `deploy/install-alongside.sh:140` |
| E2E config forces it off | `playwright.config.js` (`PAYMENTS_ENABLED: "false"`) |
| Admin status page lists the env names only, never values | `server/status.js:44` |
| CSP allows the gateway host (script, connect, frame) only while payments are enabled | `server/csp.js` |

Do not turn payments on, add a pricing action that bypasses the server, or change checkout markup that carries `Idempotency-Key`. Enabling needs the sandbox walk-through in `docs/PRODUCTION_DEPLOYMENT_GUIDE.md` section 8 and an owner decision.

## 5. Product event logging is OFF

`EVENTS_ENABLED` defaults to `false` (`server/config.js:129`). While off, `track()` returns false and writes nothing (`server/events.js:63-65`). The public flag is returned as `eventsEnabled` by `platform-config` (`S:3636`) and read by the app (`M:371`, `M:10184`). Consent switch is off by default (`e2e/events-consent.spec.js`). Design in `docs/EVENTS.md`.

"Events" in the nav (`/events`, `M:554`) are community events, not this logging. Do not add a third-party tracker, analytics script or pixel. The CSP would block it.

## 6. What front-end work must never change

| Never | Why |
|---|---|
| Route paths, API paths, request and response field names | Server tests and `docs/API_CONTRACTS.md` depend on them; CI checks that `docs/API` matches the router (`.github/workflows/check.yml`, step "API documentation matches the live router"). |
| `data-testid` values, ARIA roles and labels used by `e2e/` | The 37 specs query them (7 `data-testid` attributes in `main.jsx`; most queries use roles and labels). |
| The `api()` helper behaviour in section 1 | See above. |
| `e2e/helpers.js` sign-up flow labels (English) | Tests sign up through English labels. |
| Env variable names or values in client code | Secrets stay server-side. No values in docs or logs. |
| `.github/workflows/` | Not changed by feature or docs PRs (project rule). |
| Server code in a visual PR | Keep PRs front-end only unless the task says otherwise. |
| `package.json` runtime versions | Check the lockfile in every PR; a runtime bump broke a live deploy before. |

## 7. Safe to change

CSS, tokens, copy via `L()`/`labels`, motion primitives, landing components, static assets, and docs, as long as `npm run lint`, `npm test` and the e2e specs for the touched area pass (`docs/TESTING_AND_QUALITY_REPORT.md`).
