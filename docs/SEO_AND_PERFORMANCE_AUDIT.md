# SEO and performance audit

Source: main `ba74431`. Numbers are copied from `docs/motion/LIGHTHOUSE.md` and from the message of commit `17cb6fc` (landing shell). No Lighthouse run and no build were done for this document: all numbers are "not re-run". Open pull requests could not be read (no network in this task), so no item below is marked "on PR"; items that are not on main are marked "not built".

## 1. Bundle chunks

Build: Vite (`vite.config.js`). `npm run build:ec2` is the real-API build; `npm run build` is the browser-local preview build (`package.json:11-12`).

| Chunk | Gzip (after motion PR 7) | Loads | How |
|---|---|---|---|
| main index | 116.71 KB | always | app code; all routes except the landing acts are in it |
| react (react, react-dom, router, scheduler) | 83.36 KB | always | `manualChunks` `vite.config.js:79-85` |
| icons (lucide-react) | not measured | always | same `manualChunks` |
| PathwaysScroll + Motion | 19.13 KB | landing | `React.lazy` `main.jsx:101` |
| GSAP + ScrollTrigger | 45.96 KB | landing, desktop pin only | dynamic import `PathwaysScroll.jsx:70-72` |
| Lenis | 6.32 KB | landing, desktop | `useLenis.js:42` |
| lottie_light | 48.47 KB | when a Lottie shows | `LottieStage.jsx:11-21` |
| HeroGL (three + R3F) | 250.89 KB | landing, desktop, after first paint | `HeroScene.jsx:29` |

Source: `docs/motion/LIGHTHOUSE.md:24-34`. Only one `React.lazy` exists in the app, so admin, checkout and all other pages ship in the main chunk (audit `:98`). Route splitting is NOT built.

## 2. First-paint shell (on main, merged in #76)

| Part | File | What it does |
|---|---|---|
| Static shell | `scripts/landing-shell.mjs` | Renders the landing header and hero, in both languages, as plain HTML. Text comes from `src/landing/heroCopy.js`, the same source the React hero uses. |
| Injection | `vite.config.js:43-52` plugin `usam-landing-shell` | Replaces `<div id="root"></div>` with `<div id="root">{shell}</div>` and adds `<script src="/boot.js">`. |
| Deferred app | `vite.config.js:12-41` plugin `usam-defer-app-script` | Moves the module script and its preloads out of the HTML into `<meta name="usam-app">` and `<meta name="usam-app-preload">`; preloads the two Arabic hero fonts (`tajawal-arabic-400` and `800`). |
| Boot script | `public/boot.js` | Sets `lang`, `dir` and `data-theme` from saved choices (`:11-19`), marks `<html class="boot-home">` on `/` (`:20-22`), starts the app after the first contentful paint (timer fallback 1500 ms, `:33-87`). Other routes start the app at once (`:56`). External file because the CSP allows no inline script. |
| Hand-over | `HeroScene.jsx`, `main.jsx:10872`, `10882` | Entrance animations carry on at their current time; no page fade over the shell (`BOOTED_HOME`). |
| Test | `e2e/landing-shell.spec.js` | HTML has both shells, no inline script, `usam-app` meta present, no `<script type="module">` in the HTML. |

Measured with the shell (commit `17cb6fc` message; mobile Lighthouse, local, gzip like nginx, 3 runs):

| Build | Performance | LCP | FCP | CLS |
|---|---|---|---|---|
| before, main `508c13f` | 79 / 73 / 79 | 4.4 / 5.0 / 4.4 s | 3.1-3.3 s | 0.003 or less |
| after, landing shell | 79* / 96 / 96 | 2.4 / 2.3 / 2.3 s | 2.0-2.1 s | 0.001 |

\* one run with a host-noise TBT spike of 670 ms. Local runs are noisy; the targets (Performance 85 or more, LCP under 2.5 s, CLS under 0.05) were met in 2 of 3 runs for performance and 3 of 3 for LCP and CLS. A run on the live server has not been done: TODO.

The older table in `docs/motion/LIGHTHOUSE.md:5-10` (main `b06c726`, 78-90 performance, LCP 3.2-5.0 s) predates the shell. `docs/WEBSITE_COMPLETE_AUTONOMOUS_AUDIT.md:97` and `docs/TOP_20_PLUS_ENHANCEMENT_OPPORTUNITIES.md` item 4 (landing prerender) were written at `508c13f`, before this merge, so their LCP finding is partly fixed for the landing only.

## 3. Compression and caching (READ)

| Item | Where |
|---|---|
| gzip level 5 in nginx | `deploy/nginx.conf:79-81`; the Lighthouse proxy used the same level (`docs/motion/LIGHTHOUSE.md:3`) |
| Cache headers | `server/index.js:4531-4539` (immutable one-year cache for hashed assets, `no-cache` for HTML, one hour otherwise) |
| Hashed `/assets` bundles | Vite output; manual chunks keep libraries cache-stable (`vite.config.js:75-78`) |
| API `Cache-Control: no-store` | `server/index.js:243` |
| Logos: small copies via `srcset`; official PNG stays the `src` | commit `17cb6fc` (header image 209 KB to 23 KB on phones) |

## 4. SEO tags in `index.html` (full file is one line)

| Tag | Present | Value |
|---|---|---|
| `<html lang dir>` | yes | `ar`, `rtl` |
| `<meta charset>`, viewport | yes | standard |
| `<title>` | yes | `USAM Communities` (one title for every URL) |
| `<meta name="description">` | yes | Arabic text |
| `<meta name="robots">` | yes | `index,follow` |
| `theme-color` | yes | `#f4f1ea` (does not match `--bg` `#f7f8f6`, `style.css:10`; the dark theme has no value) |
| `og:title`, `og:description`, `og:type` | yes | |
| `og:image`, `og:url`, `twitter:*` | no | |
| `<link rel="canonical">`, `hreflang` | no | |
| JSON-LD | no | |
| favicon `<link rel="icon">` | no | (none in `index.html`) |
| `robots.txt`, `sitemap.xml` | no | `public/` holds `boot.js`, `brand`, `fonts`, `usam-wordmark.png` only |

Related behaviour:

| Gap | Evidence | Status |
|---|---|---|
| No `document.title` per route | no assignment in `src/` (audit section 7) | not built |
| Unknown URLs return 200 with the SPA page (soft 404) | `server/index.js:4543-4546` (`/{*path}` sends `index.html`) | not built |
| Crawlers without JavaScript see the landing shell on `/` only; other pages are an empty `#root` | `vite.config.js:43-52` | landing only |
| Per-route SEO, sitemap, real 404, social previews | `docs/TOP_20_PLUS_ENHANCEMENT_OPPORTUNITIES.md` item 1 (HIGH, size M) | not built; FE-18 SEO pack waits on an owner decision (domain) |

## 5. Remaining performance work

| Item | Source | Status |
|---|---|---|
| Route-level `React.lazy` (admin, checkout, settings, messages) | audit `:98`, enhancement item 4 | not built |
| `useData` has no cache or request dedupe (79 call sites) | audit `:99` | not built |
| Image upload resized to 1600 px, sent as base64 JSON (about 33% larger) | audit section 5 | not built |
| Lighthouse on the live Hub server | none | TODO |
| Fresh bundle table after #76 | none | TODO (`npm run build:ec2` and read `dist/assets`) |

## 6. How to measure again

1. `npm run build:ec2`, then serve `dist` behind gzip level 5 on 127.0.0.1 (as in `LIGHTHOUSE.md:3`).
2. Lighthouse 12, mobile, simulated slow 4G and 4x CPU, performance and accessibility, 3 runs. Compare ranges.
3. Record numbers in `docs/motion/LIGHTHOUSE.md`; label each as measured or inferred.
