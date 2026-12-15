# PROGRESS — USAM Communities (landing, motion, transformation)

Updated: 2026-12-15 (final).

## Morning summary

**Done overnight:** PRs 76 to 86 are merged into main. The tested code is `55458f5`. Later main commits are docs only. Deploy steps: `DEPLOY.md` in the repo root. GitHub CI is green on every merged PR, and the full local e2e run on the combined code passed 193 of 193.

**Live:** the site still runs `508c13f` (read from /api/v1/health). Everything merged overnight waits for you to run `DEPLOY.md`.

**Blocked on you:** hero copy, testimonials, partner logos, photos, turning events on, and the new-member posting rule.

**What you do:** run `DEPLOY.md`, then send what's listed under "Needs from me".

## Overall: 29 of 33 tasks done = 88%. The other 4 need you (⛔).

## Checklist

Legend: ✅ Done (merged, builds, tests pass) · 🟡 In progress · ❌ Not started · ⛔ Blocked (needs owner)

### A. Landing and motion plan
| # | Task | Status | Where |
|---|---|---|---|
| A1 | Motion foundation | ✅ live | PR 68 |
| A2 | Hero Act 1 | ✅ live | PR 69 |
| A3 | Acts 2 and 3 (pinned pathways, interactive cards) | ✅ live | PR 70 |
| A4 | Landing sections (reveals, count-up, marquee, magnetic, Lenis) | ✅ live | PR 71 |
| A5 | Site-wide micro-interactions + Lottie | ✅ live | PR 72 |
| A6 | Every page gets life | ✅ live | PR 73 |
| A7 | WebGL hero layer | ✅ live | PR 74 |
| A8 | Admin motion, Arabic headings, docs, Lighthouse report | ✅ live | PR 75 |
| A9 | Independent review + fixes | ✅ live | PR 75 |
| A10 | Mobile Lighthouse targets (perf ≥ 85, LCP < 2.5 s, CLS < 0.05) | ✅ merged | PR 76 (local: perf 96, LCP 2.3 s, CLS 0.001) |
| A11 | Final hero copy, testimonials, partner logos, photos | ⛔ needs you | — |
| A12 | Deploy of the motion stack | ✅ live 2026-12-15 01:52 UTC | `outputs/communities/DEPLOY_NOW_508c13f.md` |
| A13 | Rollback really works (old UNDO went back to main) | ✅ fixed | branch `communities/release-508c13f`, new UNDO block |

### B. Full transformation request
| # | Task | Status | Where |
|---|---|---|---|
| B1 | Complete audit | ✅ | PR 78 |
| B2 | Route and journey inventory | ✅ | PR 78 |
| B3 | 20+ features researched (30 found) | ✅ | PR 78 |
| B4 | SEO: icons, manifest, og image, robots, sitemap, per-route titles | ✅ | PR 77 |
| B5 | Desktop cursor + focus polish | ✅ | PR 79 |
| B6 | Plain error sentences instead of codes | ✅ | PR 80 |
| B7 | Verified-email guidance | ✅ | PR 80 |
| B8 | Page error screen | ✅ | PR 80 |
| B9 | HTTP 404 for unknown pages | ✅ | PR 80 |
| B10 | Image descriptions in the post composer | ✅ | PR 81 |
| B11 | Landing first paint without JS | ✅ | PR 76 |
| B12 | Route-level code splitting | ✅ decided: deferred | see Decisions |
| B13a | Add to calendar (.ics + Google link) | ✅ | PR 86 (dormant while events are off) |
| B13b | Email reminders before an event | ⛔ events are off | see Needs from me |
| B14 | New-member trial / post approval | ⛔ business rule | see Needs from me |
| B15 | `dir="auto"` on post text | ✅ already in code | |
| B16 | 11 system docs | ✅ | PR 83 |
| B17 | Design system + cursor docs | ✅ | DESIGN_SYSTEM.md, PR 79 |
| B18 | PROGRESS.md | ✅ | this file |
| B19 | DEPLOY.md with every command | ✅ | `DEPLOY.md` |
| B20 | Old docs: undo block fixed, PR status updated | ✅ | PR 85 |

Still to do on the deploy side: deploy `55458f5` with `DEPLOY.md` (owner runs it).

## Needs from me
| What | Where it is used | What to send |
|---|---|---|
| Final hero text | `src/landing/heroCopy.js` | Arabic + English: 3 headline lines, 1 body line, 1 footer line |
| Testimonials | landing marquee | name, role, quote, written permission |
| Partner logos | landing marquee | SVG or PNG + permission |
| Photos | hero (optional) | 2–4 photos you own |
| Events on? | B13b reminders need `EVENTS_ENABLED=true` and the email worker | yes or no |
| New-member rule | B14 changes who can post | yes or no, and how many days or posts a new member waits |

## Decisions I made
1. **Code splitting deferred.** The landing already paints from static HTML before any JS (LCP 2.3 s). Splitting the 13k-line `src/main.jsx` is a big move with real regression risk and little user gain now.
2. **Error toasts keep their kind.** Only the text changes, so roles, timing and tests stay the same.
3. **404 keeps the app.** Unknown URLs get HTTP 404 but still show the not-found screen. `server/route-paths.test.js` fails if the route list drifts.
4. **Sitemap leaves out /events** while events are off.
5. **The system cursor stays visible.** The ring is an extra layer, desktop only.
6. **No invented content.** No fake testimonials, logos, numbers or typing signs.
7. **Flaky tests made stable.** The marquee hover and the journey Join button no longer fail at random.

## Deploy commands

See `DEPLOY.md` in the repo root (tested release `55458f5`, undo to `508c13f`).
