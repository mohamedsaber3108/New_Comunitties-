# Installable web app (PWA)

The site can be installed from the browser (Add to Home Screen / Install).

Files
- `public/site.webmanifest`: name, short name, `start_url` `/`, `display: standalone`, theme color, `lang: ar`, `dir: rtl`, icons 192 and 512 (purpose `any` and `maskable`). Icons are the existing official files in `public/brand`. The maskable entries reuse the same files; if the logo is cropped on round launchers, the owner should supply a padded maskable logo.
- `public/sw.js`: minimal service worker. It stores only the offline page, the manifest, `/brand/*` and the fingerprinted `/assets/*`. It never handles `/api`, non-GET requests, other origins, or requests with an Authorization header. Page navigations always use the network; the offline page shows only when the network fails. No `skipWaiting`: a new worker takes over on the next visit.
- `public/offline.html`: Arabic and English offline page (no script).
- `public/boot.js`: registers the worker only on https and not on localhost, after the `load` event plus 2 seconds, so LCP is not affected.
- `server/pwa.js`: headers. `sw.js` and `site.webmanifest` are `no-cache` (browser re-checks each visit); `sw.js` has `Service-Worker-Allowed: /`. API responses stay `no-store` (server/index.js).

CSP is unchanged (`script-src 'self'`; the worker is a same-origin file).

To release a change to cached shell files, bump `VERSION` in `public/sw.js`.
Tests: `server/pwa.test.js`. No env switch and no migration.
