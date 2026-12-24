# Autonomous enhancement changelog

Source: `git log --oneline -60` on main `ba74431` (2026-12-15) and the commit messages it names. Dates are commit dates. Pull request numbers come from merge commits on main. Rows #77 and #79 to #84 were filled in after those PRs merged on 2026-12-15.

## 1. PRs 68 to 80

| PR | Branch | What it changed | Merged |
|---|---|---|---|
| #68 | `communities/feat-motion-foundation` | Motion library, tokens, primitives, page rise (`0bbe0b7`). Adds `src/motion/`, `src/styles/motion-tokens.css`. | 2026-12-12, `5f2ccb4` |
| #69 | `communities/feat-hero-scene` | Landing hero Act 1 "One space, four pathways" replaces `HeroVisual` and the 5 s intro (`9566902`). | 2026-12-12, `4652b3f` |
| #70 | `communities/feat-pathways-scroll` | Pathways scroll, Acts 2 and 3, GSAP, lazy (`442ca71`); hero CTAs only fade so they click at once (`35c12c2`); PR 3 screenshots (`894e5c9`). | 2026-12-12, `af73821` |
| #71 | `communities/feat-landing-sections` | Scroll reveals, count-up stats, marquees, magnetic CTA, Lenis (`0ddc07d`). | 2026-12-12, `2ae43a9` |
| #72 | `communities/feat-micro-interactions` | Site-wide micro-interactions, springs, shimmer, Lottie states (`19cc186`). | 2026-12-12, `ccc856d` |
| #73 | `communities/feat-every-page` | App-wide reveals, tilt and per-page moments (`8ad43f4`). | 2026-12-12, `3cfcd17` |
| #74 | `communities/feat-hero-webgl` | WebGL hero layer, three + R3F, lazy, CSS fallback (`862a389`). | 2026-12-12, `c9f71ad` |
| #75 | `communities/feat-motion-polish` | Main chunk without animation library (135.48 to 116.71 KB gzip), below-hero render one frame later, reveal scan touches only new items, CountUp a11y fix (96 to 100), Arabic heading line-height, Lighthouse report (`2c1a49d`); Reality Checker fixes (`74b5648`); Lenis jumps and pin re-measure (`5cad415`, `4ab70ab`). | 2026-12-12, `508c13f` |
| #76 | `communities/perf-landing-shell` | Static first-paint shell, deferred app script, smaller logos (`17cb6fc`). Mobile Lighthouse on the landing: performance 79 / 73 / 79 to 79 / 96 / 96, LCP 4.4-5.0 s to 2.3-2.4 s. | 2026-12-15, `ba74431` |
| #77 | `communities/feat-seo` | Favicons, manifest, og image, canonical, robots.txt, GET /sitemap.xml (`server/seo.js`), per-route titles (`src/seo/useDocumentMeta.js`). | 2026-12-15, merged |
| #78 | `communities/docs-audit` | Full audit, route and journey inventory, 30 enhancement opportunities (`25bbf9c`): `docs/WEBSITE_COMPLETE_AUTONOMOUS_AUDIT.md`, `docs/ROUTE_AND_USER_JOURNEY_INVENTORY.md`, `docs/TOP_20_PLUS_ENHANCEMENT_OPPORTUNITIES.md`. | 2026-12-15, `23421bb` |
| #79 | `communities/feat-cursor` | Desktop cursor ring and focus polish (`src/motion/CursorLayer.jsx`, `cursor.css`). | 2026-12-15, merged |
| #80 | `communities/fix-p1-errors` | Plain error sentences (`src/errorText.js`), page error screen (`src/ErrorBoundary.jsx`), HTTP 404 for unknown pages (`src/routePaths.js`). | 2026-12-15, merged |
| #81 | `communities/feat-image-alt` | Image descriptions in the post composer; optional `imageAlts` on POST /posts. | 2026-12-15, `514b449` |
| #82 | `communities/docs-progress` | Root `PROGRESS.md`. | 2026-12-15, merged |
| #83 | `communities/docs-system` | These 11 system docs. | 2026-12-15, merged |
| #84 | `communities/docs-progress` | Deploy commands that survive main moving; an undo that really rolls back. | 2026-12-15, `daa87a4` |

Lint: each of #68 to #75 carries a "keep the warning cap" commit (`chore(lint)`: mark internal props and the classic-runtime React import), 9 commits in the last 60. The cap is 228 (`package.json:25`).

## 2. What changed for users, grouped

| Area | Change | PR |
|---|---|---|
| Landing first paint | Static header and hero appear before the app script; LCP about 2.3 s in 3 of 3 local runs | #76 |
| Landing hero | Word-by-word rise, threads, floating cards, optional WebGL mesh | #69, #74 |
| Landing scroll | Pinned pathways (desktop), count-up stats, marquees, magnetic CTA, smooth scroll | #70, #71 |
| Whole app | Card reveals, hover tilt (public pages), page rise on route change | #73 |
| Controls | Join button morph, confetti, like spark, Lottie success and empty art | #72 |
| Performance | Animation libraries only in lazy chunks | #75 |
| Accessibility | CountUp readable by assistive tech; Arabic headings keep room for marks | #75 |
| Docs | Audit and 30 opportunities | #78 |

## 3. Earlier work still in the last 60 commits (before #68)

| Commit | Change |
|---|---|
| `3308f20`, `3b08ec5` (PR #66, #67) | Technical report v1 and v2 |
| `5d9fecb`, `d0509c8`, `f46b0ee`, `33c60a9` (PR #64, #65) | Closeout of 2026-12-05: react-router 7.18.7 verified live, service active, journal clean; checklist, remaining list, verify commands in `docs/closeout/` |
| `398d2aa`, `b4e28e7` | COM-FE-02b: dialog scale-in, list stagger, chart draw; contrast spec waits for animations |
| `5e7953f`, `32a500b`, `4d2c3cf` | COM-LOWS-3 follow-ups; events rate limit and consent unlink; first-party event table, off by default (COM-SHC-05) |
| `4266c95`, `695dceb`, `f1d9ab6`, `485fbe5` | Shared Toast, Loading, Empty, ErrorState (COM-SHC-03); Dialog and Tabs (COM-SHC-02); tabs follow `?tab=` |
| `a7271c7`, `a9d91ac`, `f3d24c5`, `e2d13a8` | Hub content editing with draft, preview, publish, rollback (COM-ADM-11) and judge follow-ups |
| `c6cef13`, `2b2ea07` | Admin Cmd+K palette (COM-ADM-09); COM-LOWS-1 |

## 4. Known state after #76

| Item | State |
|---|---|
| Lighthouse after the shell on the live server | not measured |
| Audit docs `WEBSITE_COMPLETE_AUTONOMOUS_AUDIT.md`, `TOP_20_PLUS_ENHANCEMENT_OPPORTUNITIES.md` | written at `508c13f`, before #76; their LCP and landing-prerender findings are partly fixed for the landing only |
| Payments | off (`PAYMENTS_ENABLED=false`) |
| Product event logging | off (`EVENTS_ENABLED` default false) |
| Deployed sha on the Hub | not read for this document; read `/api/v1/health` `gitSha` |
