# Website complete autonomous audit

Scope: code on main `508c13f` (read only). Every row cites `file:line`. Paths: `src/main.jsx` is `M`, `server/index.js` is `S`. Priority: P0 = blocks users or exposes data, P1 = clear member or business harm, P2 = quality gap, P3 = polish. Payments stay OFF; nothing here proposes enabling them.

Not verified: no browser, Lighthouse or screen-reader run was done for this audit. Numbers quoted come from `docs/motion/LIGHTHOUSE.md` (2026-12-12). No P0 was found in the code read.

## Summary table

| # | Area | Finding | Priority |
|---|---|---|---|
| 1 | Performance / SEO | App renders only in the browser; landing LCP 4.0-5.0 s on mobile | P1 |
| 2 | Forms / errors | Raw API error codes shown in toasts (44 call sites) | P1 |
| 3 | SEO | One static `<title>` and description; no per-route title, no sitemap, soft 404 | P1 |
| 4 | Architecture | 13,465-line `src/main.jsx`, all routes in one eager chunk | P1 |
| 5 | Journey | Join, post, mentor request and org creation need verified email, UI does not guide | P1 |
| 6 | Errors | No React error boundary | P2 |
| 7 | Mobile | Header mobile nav + bottom nav both exist, no measured 320 px pass | P2 |
| 8 | A11y | No screen reader pass; focus trap in dialogs only | P2 |
| 9 | Security | CSP allows `style-src 'unsafe-inline'`; no violation reports | P2 |
| 10 | Search | `LIKE %q%` search, no ranking, no index | P2 |

## 1. UI consistency

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| Two empty-state components: shared `Empty` from `src/ui.jsx` (imported as `StateEmpty`, M:82) and a local `Empty` used at M:3123 and M:3693. Pages mix them. | M:82, M:3123 | Different look and wording for the same state | P2 | Keep one `Empty`; delete the local copy |
| Destructive actions use `window.confirm` (7 sites) while a styled `Dialog` exists. | M:2358, 3797, 5687, 5805, 5838, 6995; `src/ui.jsx:90` | Native dialogs break the brand, RTL and dark mode | P2 | Add `useConfirm()` built on `Dialog` |
| Type scale and border sweep not done (listed as not built). | `docs/closeout/REMAINING.md` rows FE-06, FE-07 | Small visual drift | P3 | Token pass in `src/style.css` |
| Design tokens documented; contrast and 320 px dark checks unverified. | `docs/DESIGN_SYSTEM.md` last line of first paragraph | Unknown contrast failures | P2 | Run axe + manual check; record in docs |
| 25 `@media` blocks in one stylesheet, 4 `prefers-reduced-motion` blocks. | `src/style.css` (grep counts) | Motion rule is enforced by convention, not by one place | P3 | Keep the global reduced-motion rule in `motion-tokens.css`, add a lint check |

## 2. Navigation

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| Members of `/offers`, `/members`, `/mentors`, `/organizations`, `/events`, `/feed` get `AppShell` when signed in and public layout when not; one URL, two chromes. Public view lets visitors read directory data. | M:10903-10915 | Intentional but confusing; visitors see app pages with no preview of what joining unlocks | P2 | Add a "Join to see more" strip in the public frame |
| `/dashboard` and `/jobs` are redirects; `/opportunities` is an external link card to `jobs.usamif.com`. | M:11115, 11268, 5231-5266 | A nav entry that leaves the product; separate login warned in text | P3 | Label as external in the menu |
| Cmd/Ctrl+K opens `/search` page, not a palette. | M:10921-10931 | Surprise navigation; admin has its own palette (M:9427) | P3 | Share the admin palette component with members |
| Tabs in the address (`?tab=`) exist via `useTabParam` (M:44-60). Used for some pages only. | M:44 | Back button inconsistent | P3 | Roll out to Mentorship and Settings |
| Unknown URL shows `NotFound` with HTTP 200 (see SEO). | M:11358, S:4543-4546 | Soft 404 | P1 | See SEO |

## 3. Forms

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| `setToast(e.message)` or `setToast(err.message)` appears 44 times; server codes such as `email_verification_required`, `join_community_first` reach the user as English snake_case text in an Arabic UI. Only some pages map codes (M:3517-3533, M:11425, M:13103). | M:1323 (join), 2682 and 2989 (feed and post), 3241 (event register), 3737 (member actions) | Confusing, untranslated errors | P1 | One `errorText(code, L)` map in `src/ui.jsx`, used by `api()` consumers |
| Join community, publish post, mentor request, org creation call guarded routes (`requireVerified`) but only an unverified banner (M:1426) warns; the action itself fails with the raw code. | S:1521, 1618, 2150, 2183; M:1426 | A new member who skipped verification fails at the first action | P1 | Disable the button with a "Verify email" link and resend (M:4319) |
| `decide()` in Mentorship has no `try/catch`. | M:11859-11866 | Unhandled promise rejection, no feedback on failure | P2 | Wrap and toast |
| Mentor profile form: no client validation, free text `expertise` and `availability`. | M:11842-11857 | Weak profiles in review queue | P2 | Min length, max length, examples |
| Auth form handles Google, MFA, neutral signup reply well. Password rules are server side only. | M:1673-1790, S:778 | OK; no strength hint | P3 | Show rule text before submit |
| 135 `required/minLength/maxLength` attributes in total; coverage is uneven. | grep on `src/main.jsx` | Inconsistent | P3 | Audit forms list |

## 4. Empty, loading and error states

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| `useData` offers `loading`, `error`, `stale`, `reload` (M:1221-1262) and a `stateOf` helper (M:1110), so retry exists. Not every consumer uses it: `Mentorship` reads `stale/updatedAt/reload`, `CheckoutPage` reads only `error`. | M:11846, 13014 | Uneven retry experience | P2 | Wrap pages in one `<DataState>` |
| No React error boundary anywhere (`ErrorBoundary` grep found nothing). A render throw blanks the app. | `src/main.jsx` whole file | White screen on any bug in a 13k-line file | P2 | Add a route-level boundary with a retry and a report link |
| Service errors render through `ErrorState` (imported M:82). Good. | M:82 | - | - | - |
| Skeletons: `auth-loading` text only for `Protected` (M:1659). | M:1659 | Plain "loading" text on first paint of every signed-in route | P3 | Use shell skeleton |

## 5. Mobile

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| Has `mobile-nav` (M:583) and `bottom-nav` (M:1633) plus drawer (M:1576). | M | Good structure | - | - |
| Breakpoints 1150 / 800 / 560 px. No 360 px or 320 px measured pass (REMAINING says eye check pending). | `docs/DESIGN_SYSTEM.md`, `REMAINING.md` | Unknown overflow on small phones | P2 | Playwright screenshots at 320, 360, 390 |
| WebGL hero loads only on desktop and not on low tier (`useDeviceTier`). | `docs/DESIGN_SYSTEM.md` | Good | - | - |
| Image upload resizes in the browser to 1600 px as a data URL, then POSTs JSON. | M:2715-2720, `resizeToDataUrl` | Base64 inflates payload by ~33% on mobile data | P3 | Send `Blob` as multipart |

## 6. Accessibility

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| Landing Lighthouse accessibility 100 in last run. | `docs/motion/LIGHTHOUSE.md` | Good | - | - |
| Screen-reader pass not done. | `REMAINING.md` O19-13c | Unknown real-user barriers; `/accessibility` page claims support (M:10254) | P2 | Test with NVDA and VoiceOver in AR and EN |
| Only 5 lines render `<img` in the file; avatars and uploaded images use `alt=""` (M:4188, 2841), and the upload flow (M:2715-2745) has no description field. | M:2841, M:4188 | Image posts inaccessible | P2 | Optional alt text on upload |
| Click handlers on non-interactive elements limited to scrims, with `aria-hidden`. | M:1576, 9427 | OK | - | - |
| Dialogs: `aria-modal` and focus handling in `src/ui.jsx:90`. | `src/ui.jsx:90` | Good | - | - |
| Mixed Arabic/English posts use page direction only. | `docs/GAP_REGISTER.md` | Bidi text order wrong in posts | P2 | `dir="auto"` on post bodies and inputs |
| `window.confirm` is not announced consistently. | M:2358 | Minor | P3 | Replace |

## 7. SEO

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| `index.html` carries one title, one description, `robots index,follow`, and OG title/description. No `og:image`, no canonical, no `hreflang`, no JSON-LD. | `index.html:1` | Every shared link looks the same; Arabic default only | P1 | Per-route meta (see below) |
| No `document.title` assignment in `src/*.jsx`. | grep | Browser tabs and history all read "USAM Communities" | P1 | `useDocumentMeta(title, desc)` hook |
| No `sitemap.xml` or `robots.txt` in `public/` (contains `brand`, `fonts`, `usam-wordmark.png`). | `ls public` | Crawlers get no map | P1 | Static `robots.txt`; generated sitemap for public routes and `/resources/:slug`, `/communities/:slug` |
| Unknown paths return the SPA shell with 200. | S:4543-4546 | Soft 404s indexed | P1 | Server returns 404 status for paths not in a route allowlist |
| Client-only render means crawlers without JS see an empty `#root`. | `index.html:1` | Social bots (WhatsApp, LinkedIn) get no preview | P1 | Build-time prerender of landing and public pages (see Performance) |
| `FE-18 SEO fix pack` is listed as an owner decision pending a permanent domain. | `REMAINING.md` | Blocked on the owner | P1 | Do the domain-independent parts now |

## 8. Performance

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| Mobile landing performance 73-79, LCP 4.4-5.0 s against targets of 85 and 2.5 s; main without motion was 82 / 4.0 s. | `docs/motion/LIGHTHOUSE.md` | LCP target missed even before motion work | P1 | Prerender landing; split by route |
| Only one `React.lazy` in the app (`PathwaysScroll`, M:100). All other pages ship in the main chunk (116.71 KB gzip main + 83.36 KB react). | M:100; LIGHTHOUSE bundle table | Every visitor downloads admin code (`AdminPage` M:9481, about 700 lines) and checkout | P1 | `React.lazy` per route group: admin, checkout, settings, messages |
| `useData` has no cache or request dedupe; each mount refetches. 79 call sites. | M:1221-1262 | Repeated requests on navigation | P2 | Add a small keyed cache with stale-while-revalidate |
| Search uses `LIKE %q%` on `name`, `body`, `title`. | S:271, 2931-2945 | Full table scans as data grows; no ranking | P2 | SQLite FTS / PostgreSQL `tsvector` with an `unaccent` Arabic normalization (`src/normalizeAr.js` exists) |
| Static assets: `/assets` cached immutable; HTML no-cache. Good. | S:4531-4542 | - | - | - |
| Images are not served as responsive sizes; avatars lazy. | M:4188 | Heavy image grids | P3 | Server-side thumbnails |

## 9. Security

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| Good baseline: CSP without inline scripts, frame-ancestors none, HSTS in production, nosniff, Permissions-Policy, same-origin check on writes, `sameSite: lax` cookies. | S:225-262, `server/security.js:21` | - | - | - |
| `style-src 'unsafe-inline'` is required by React `style=`. | S:224-229 | Weakens CSS injection defence | P3 | Move dynamic styles to CSS variables, then drop it |
| CSP violation reporting not built (AUD-07). | `REMAINING.md` | No signal on injected content | P2 | Add `report-to` endpoint with rate limit |
| Origin check passes when the `Origin` header is missing. | S:247-262 | Mitigated by `sameSite: lax`; non-browser clients unaffected | P3 | Document as accepted |
| Rate limit store is per process (AUD-05). | `REMAINING.md` | Limits reset on restart or multi-instance | P3 | Shared store when scaling |
| Staff MFA gaps and pen test not done (AUD-04, AUD-06). | `REMAINING.md` | Unknown residual risk | P2 | Independent test before public launch |
| `/health` is public; `/admin/health` needs auth. | S:746 | Fine | - | - |

## 10. Architecture

| Finding | Evidence | Impact | Pri | Fix |
|---|---|---|---|---|
| `src/main.jsx` = 13,465 lines; `server/index.js` = 4,677 lines with 128 `app.<verb>` routes. | `wc -l` | Slow reviews, merge conflicts, no code splitting | P1 | Split by feature folder (`src/pages/*`), keep behavior; split server into route modules |
| Route table mixes `PublicLayout`, `RouteFrame`, `Protected` by hand on each route. | M:10935-11358 | Easy to expose a page by mistake | P2 | Declarative route config with an `access` field |
| Admin is one page `AdminPage` (M:9481) with tabs; tab panels sit in the same file. | M:9481-10180 | Heavy and eagerly loaded | P2 | Lazy admin area, route per tab |
| Preview mode (`VITE_SITE_PREVIEW`) replaces `api()` with `preview-api.js`. | M:109-111 | Dual code paths must be tested | P3 | Keep behind build flag; test in CI |
| Static content (`hub-content.js`, `resources-data.js`, `perks-data.js`) ships in JS and in server hub-content with versions (migration 0011). | M:80-84 | Two sources of truth for programs/rooms/partners | P2 | Serve from `/api/v1/hub-content` only |
| Events instrumentation (`EVENTS_ENABLED`) is off in live. | `server/config.js:129`, `REMAINING.md` | No funnel data to prioritize work | P2 | Owner enables after browser checks |
| Tests: server `*.test.js` coverage is broad (journey, moderation, payments, mfa). No front-end test listed beside `src`. | `ls server`, `ls src` | UI regressions found only by hand | P2 | Component tests for Auth, Directory, Checkout |

## Quick wins (order of work)

1. Shared `errorText()` for server codes, AR and EN (P1, S).
2. `useDocumentMeta` + `robots.txt` + `sitemap.xml` + real 404 status (P1, S-M).
3. Verify-email gate on join/post/mentor/org buttons (P1, S).
4. `React.lazy` for admin, checkout, settings, messages (P1, M).
5. Prerender landing at build (P1, M-L).
6. Error boundary and one confirm dialog (P2, S).
