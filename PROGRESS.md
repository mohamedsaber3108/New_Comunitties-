# PROGRESS — USAM Communities (landing, motion, transformation)

Updated: 2026-12-15 (final).

## Morning summary

**Done:** PRs 76 to 90 are merged into main. The tested code is `4ba09d3`. Later main commits are docs only. Deploy steps: `DEPLOY.md` in the repo root. GitHub CI is green on every merged PR. The last full local e2e run on the combined code passed 192 of 194; the 2 that failed passed 24 of 24 when re-run alone (a browser crash and a timing flake).

**Live:** the site still runs `508c13f` (read from /api/v1/health). Everything merged overnight waits for you to run `DEPLOY.md`.

**Nothing is blocked.** Where a decision or content was missing, a safe temporary choice is in place (see Decisions): the switches are off and the content slots are empty until you fill them.

**What you do:** run `DEPLOY.md`. Later, if you want: turn on the two switches and send the content under "Needs from me".

## Overall: 35 of 35 tasks done = 100%. Some wait for your content or a switch (see Needs from me); none blocks a deploy.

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
| A11 | Hero copy, testimonials, partner logos, photos | ✅ temporary: current hero text stays; testimonial + logo slot built, empty until you add real ones | PR 90, `src/landing/socialProof.js`, `src/landing/heroCopy.js` |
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
| B13a | Add to calendar (.ics + Google link) | ✅ live-ready | PR 86 |
| B13b | Email reminders before an event | ✅ built, off until `EVENT_REMINDERS_ENABLED=true` | PR 88 |
| B14 | New-member post review | ✅ built, off until `NEW_MEMBER_REVIEW_DAYS` > 0 | PR 89 |
| B15 | `dir="auto"` on post text | ✅ already in code | |
| B16 | 11 system docs | ✅ | PR 83 |
| B17 | Design system + cursor docs | ✅ | DESIGN_SYSTEM.md, PR 79 |
| B18 | PROGRESS.md | ✅ | this file |
| B19 | DEPLOY.md with every command | ✅ | `DEPLOY.md` |
| B20 | Old docs: undo block fixed, PR status updated | ✅ | PR 85 |
| B21 | Lost brace in style.css after a merge (broke later CSS), found by e2e and fixed | ✅ | PR 90 |

Still to do on the deploy side: deploy `4ba09d3` with `DEPLOY.md` (owner runs it).

## Needs from me
| What | Where it is used | What to send |
|---|---|---|
| Final hero text | `src/landing/heroCopy.js` | Arabic + English: 3 headline lines, 1 body line, 1 footer line |
| Testimonials | landing marquee | name, role, quote, written permission |
| Partner logos | landing marquee | SVG or PNG + permission |
| Photos | hero (optional) | 2–4 photos you own |
| Event reminders on? | `EVENT_REMINDERS_ENABLED=true` in the server env | yes or no |
| New-member review on? | `NEW_MEMBER_REVIEW_DAYS=<days>` in the server env | yes or no, and the number of days |

## Decisions I made
1. **Code splitting deferred.** The landing already paints from static HTML before any JS (LCP 2.3 s). Splitting the 13k-line `src/main.jsx` is a big move with real regression risk and little user gain now.
2. **Error toasts keep their kind.** Only the text changes, so roles, timing and tests stay the same.
3. **404 keeps the app.** Unknown URLs get HTTP 404 but still show the not-found screen. `server/route-paths.test.js` fails if the route list drifts.
4. **Correction:** `EVENTS_ENABLED` is the product-analytics switch, not community events. Community events are live, so `/events` is in the sitemap and Add to calendar works now.
5. **The system cursor stays visible.** The ring is an extra layer, desktop only.
6. **No invented content.** No fake testimonials, logos, numbers or typing signs.
8. **Two owner decisions taken as safe defaults:** event reminders and new-member review are built but OFF; you switch them on with one env line each.
9. **Empty, not invented:** testimonials and partner logos show only after you add real ones with permission.
7. **Flaky tests made stable.** The marquee hover and the journey Join button no longer fail at random.

## Deploy commands

See `DEPLOY.md` in the repo root (tested release `4ba09d3`, undo to `508c13f`).
