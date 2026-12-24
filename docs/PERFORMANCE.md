# Performance budgets

Targets (mobile Lighthouse, median of 3 runs, idle machine with load average under 2):

- Every public page: LCP under 2.5 s, Performance 85 or more, CLS under 0.05.
- Landing: no render-blocking script, hero shell painted before the app starts.

## Size budgets (checked in CI)

The budgets live in one file, `scripts/size-budget.json` (JSON has no comments, so each key is explained here). Sizes are gzip level 9.

| Key | Value | Meaning |
|---|---|---|
| `entryJsGzipKB` | 60 | The entry chunk named in `<meta name="usam-app">` of `dist/index.html`. React is a separate shared chunk and is not counted here. |
| `entryCssGzipKB` | 35 | The stylesheet(s) linked in `dist/index.html`. |
| `initialJsGzipKB` | 140 | Entry chunk plus every chunk in `<meta name="usam-app-preload">` (react, icons). |
| `defaultPreloadedChunkGzipKB` | 30 | Limit for a preloaded chunk that has no entry in the next table. |
| `landingChunksGzipKB` | per chunk | Limit for each chunk the landing loads, matched by the file name before the hash (`gsap` for `gsap-AbC123.js`). Preloaded ones (react, icons) load at once. `PathwaysScroll` and `features` load after the first paint. `gsap`, `lottie_light` and `HeroGL` load only on the Full motion tier. |

The check is `scripts/check-size-budget.mjs`, tested by `server/size-budget.test.js`, so it runs inside `npm test`. In CI the build step runs before the tests, so the real `dist/` is checked. When `dist/` is missing the real-build test is skipped with a message and the synthetic tests still run.

## How to measure

- Size: `npm run build:ec2`, then `npm run check:size` (prints every number against its budget).
- Lighthouse: `node /home/ec2-user/projects/usam-ops-status/tools/lh/run-lh.mjs <worktree> <port> <label> / /pricing /communities /login` after the build. Run it only when `uptime` shows a load average under 2, otherwise the numbers are noisy (Total Blocking Time on `/` doubles).
- First-paint fonts: open the page in Chromium with `localStorage["usam-lang"]` set to `ar` or `en` and list the `.woff2` requests that start before the app script runs.

## What to do when the budget check fails

1. Read which line failed (the script prints measured and allowed KB).
2. Find what grew: compare `npm run build:ec2` output with the base branch, or check the last change to `src/main.jsx` and `src/core.jsx` (entry) and `src/style.css` (entry CSS).
3. Fix the cause first: move the code behind `lazyPage` (`src/pages/lazyPages.jsx`) or a dynamic `import()`, remove an unused dependency, or move page CSS next to its page.
4. Raise a budget only when the growth is intended and the Lighthouse targets above still hold. Change the number in `scripts/size-budget.json` in the same PR and explain why in the PR body.

## What the build already does

- Brotli and gzip copies of every compressible file (`scripts/precompress.mjs`), served by `server/static-compress.js`.
- The app script starts after the first paint (`public/boot.js`), so CSS, fonts and the static hero shell load first.
- Fonts are self-hosted. `boot.js` preloads only the first-paint fonts of the saved language: Arabic Tajawal 400 and 800; English DM Sans (Latin) and, on the landing, Manrope (Latin). The table is built by `vite.config.js` into `<meta name="usam-fonts">`.
- Logos are WebP (same pixels as the official PNG, about 10 times smaller) with explicit `width` and `height`. The PNG originals stay in `public/brand/` for the Open Graph image, favicons and the install icons.
- Pages that wait for data reserve their height (`.page-pending`), so the footer does not jump.
