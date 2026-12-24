# Testing and quality report

Source: main `ba74431`. This file describes how to run the checks and what exists. It reports no pass or fail result: nothing was run for this document (no npm, no browser). Read the latest CI run for current results; counts change with every PR (`README.md:42`).

## 1. Commands

All scripts are in `package.json:6-29`.

| Goal | Command | What it does | Needs |
|---|---|---|---|
| Lint | `npm run lint` | `eslint . --max-warnings 228` (`package.json:25`) | Node 24 |
| Server tests (SQLite) | `npm test` | `node --test server/*.test.js` (`:14`) | none |
| Server tests (PostgreSQL) | `TEST_DB_DIALECT=postgres TEST_PG_ADMIN_URL=<admin url> node --test server/*.test.js` | Same files against Postgres (CI step) | a Postgres 16 server |
| Browser tests | `npm run test:e2e` | `playwright test` (`:17`) | built `dist`, a browser |
| Everything | `npm run test:all` | `npm test && npm run test:e2e` (`:18`) | both |
| Production build | `npm run build:ec2` | Vite build with the real API (`:12`) | none |
| Preview build | `npm run build` | `vite build --mode preview`, browser-local emulation (`:11`) | none |
| Build and server tests | `npm run check` | `npm run build && npm test` (`:19`) | none |
| API doc check | `node scripts/gen-api-docs.mjs /tmp/api.md` | Fails when docs and router differ (CI) | none |
| Dependency scan | `npm run audit:deps` | `scripts/dep-scan.mjs` | network |
| Migration status | `npm run db:migrate:status` | `node server/migrate.js status` | DB env |

Playwright: Chromium via `PLAYWRIGHT_CHANNEL=chromium` (default `msedge`, `playwright.config.js:4-5`, `:28`). One worker, no parallel, no retries (`:23-24`) because tests share one server and DB. The config starts `node server/index.js` on port 3111 with a temp SQLite DB, `EMAIL_PROVIDER=console`, `RATE_LIMIT_DISABLED=true`, `PAYMENTS_ENABLED=false`, `WORKER_ENABLED=false` (`:37-56`). `e2e/global-setup.js:7-8` runs `npm run build:ec2` first, so `dist` is always the real build. Run one spec: `npx playwright test e2e/a11y.spec.js`.

On a small host run one heavy command at a time and check `free -m` first.

## 2. Lint warning cap

`--max-warnings 228` (`package.json:25`). `eslint.config.js:31-32` explains: rules that fail today are `warn`, and the cap stops any new warning from landing. The baseline list file named there (`.usam-ops/reports/lint-baseline.md`) is not in this checkout. Rules: `@eslint/js` recommended, `react`, `react-hooks`, `jsx-a11y` recommended (`:14-26`). Lower the count when you fix a warning; do not raise the cap in a feature PR. Internal components mark their props with a file-level `eslint-disable react/prop-types` and a reason (for example `src/ui.jsx:1`).

## 3. Server tests (`server/*.test.js`, 25 files)

`admin`, `api`, `config`, `coupons`, `dep-scan`, `email`, `events`, `exports`, `google`, `health`, `hub-content`, `identity`, `journey`, `media`, `members-filters`, `mfa`, `moderation`, `normalize-ar`, `payments`, `permissions`, `realtime`, `robustness`, `security`, `version`, `workflows`.

## 4. Browser specs (`e2e/*.spec.js`, 37 files, about 121 `test` entries)

| Area | Specs |
|---|---|
| Accessibility and contrast | `a11y`, `contrast` (see `docs/ACCESSIBILITY_AUDIT.md`) |
| Brand and fonts | `brand`, `logo`, `fonts` |
| Landing and motion | `landing-shell`, `hero-scene`, `hero-webgl`, `pathways-scroll`, `landing-sections`, `motion-foundation`, `motion`, `motion-2`, `micro-interactions`, `every-page`, `success-motion` |
| Shared UI | `shared-ui` (Dialog, Tabs), `shared-states` (Toast, Loading, Empty, ErrorState), `emoji`, `tour`, `back` |
| Member journeys | `journey`, `workflows`, `messaging`, `member-filters`, `hub-content`, `help`, `mfa`, `events-consent` |
| Admin | `admin`, `admin-states`, `admin-status`, `palette`, `moderation`, `coupons`, `exports`, `health` |

Shared helpers: `e2e/helpers.js` (`uniqueEmail`, `signUp`, `verifyEmail`, `makeAdmin`); sign-up goes through English labels. A spec that reads the landing right after load must wait for the app (`main#main`) because the static shell is there first (commit `17cb6fc`). Tests that need an exact scroll position set `localStorage usam-lenis = off`; tests pin the device tier with `usam-motion-tier`.

Not covered by any spec (READ, no file found): per-route page title, sitemap and robots, touch target size, screen-reader output, load behaviour on a real phone.

## 5. CI (`.github/workflows/check.yml`)

Triggers: every pull request and pushes to `main`. Permissions: `contents: read`. Actions are pinned by commit sha.

| Job | Runs on | Steps |
|---|---|---|
| `secrets` | ubuntu-24.04 | Checkout with full history; gitleaks v8.24.2 over git history, redacted, exit 1 on a finding. Scoped ignores live in `.gitleaksignore`; never disable the scan. |
| `verify` | ubuntu-24.04, Postgres 16 service | `npm ci`; `npm run lint`; `npm run build:ec2 && npm run build`; API-docs check; `npm test` (SQLite); `node --test server/*.test.js` with `TEST_DB_DIALECT=postgres`; `bash -n` on `deploy/*.sh` and `scripts/*.sh`; `npm audit --omit=dev --audit-level=high` |
| `e2e` | ubuntu-24.04, needs `verify` and `secrets` | `npm ci`; `npx playwright install --with-deps chromium`; `npm run build:ec2`; `npm run test:e2e` with `PLAYWRIGHT_CHANNEL=chromium` |

Node 24 with npm cache. The workflow has no deploy job and none should be added; deploy is done by hand (`docs/DEPLOYMENT_AND_ROLLBACK_GUIDE.md`).

## 6. Before you open a PR

1. `npm run lint` with no new warnings.
2. `npm test`.
3. The e2e specs for the area you touched. For layout or shared markup, run the full e2e suite once, alone.
4. `npm run build:ec2`.
5. Put the real results and the CI run link in the PR body.
6. Check `package.json` and the lockfile for runtime version bumps; do not take a dependency version less than 7 days old.
7. After another PR merges, merge `main` into your branch (no rebase) and wait for a new green run.

## 7. Known gaps

| Gap | Note |
|---|---|
| Docs say "counts change"; no stored test totals | read the CI run |
| Lint baseline of 228 warnings | `react-hooks/*`, `jsx-a11y/*` and `no-unused-vars` are warnings (`eslint.config.js:35-52`) |
| No unit tests for `src/` components | only server tests and browser specs |
| No visual regression tests | screenshots are saved on failure only (`playwright.config.js:31`) |
| `main.jsx` is 13,469 lines | any change touches one file; merges conflict often |
