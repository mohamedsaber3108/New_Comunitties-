# Communities closeout checklist

| Item | Value |
|---|---|
| Date | 2026-12-05 |
| Live sha | `6739965de546` (PR 41 merge) |
| Live evidence | chat-3 public check, 2026-12-05 14:06 UTC: `https://communities.usamif.com/api/v1/health` gave 200 `{"status":"ok","db":"connected","gitSha":"6739965de546","startedAt":"2026-12-02T12:46:55.175Z"}` |
| Main sha | `9dcd1a3` (PR 62 merge, `origin/main`) |
| Not live | PRs 42 to 62 (21 merges, `git rev-list --count 6739965de546..9dcd1a3 --merges --first-parent` = 21) |
| Ancestor checks run | `merge-base --is-ancestor 6739965de546 9dcd1a3` = 0 (yes). `... 3771def 6739965de546` = 0 (PR 34 is live). `... 0448b7a 6739965de546` = 1 (PR 42 is not live) |

How to read the marks:
- Built and Merged: a PR number and its merge sha are in Notes.
- Deployed: ✅ means the merge is an ancestor of the live sha. Every PR 1 to 41 is below `6739965` in the first-parent list. PRs 42 to 62 are ❌.
- Verified live: the only live check on record is the health URL above. No feature-level live check by chat-3 or the owner is on record, so those rows are ❓.
- 🆕 = requested in the last week (since 2026-11-27). Basis: PR 21 and later, merged from 2026-11-29 on (status files), and order 019 rows.
- Source of rows: `REQUIREMENTS_MATRIX.md` and `-2.md` (refreshed at 847777d, plus PR 62 from `DEPLOY_NOW_9dcd1a3_part1.md`). Not re-read in code.

## Features and requirements

| Feature | Requested | Built | Merged to main | Deployed | Verified live | Notes |
|---|---|---|---|---|---|---|
| CI runner fix, secret scan, permission tests, lint and a11y gate, delete-flake fix (SEC-01, TST-01 to 03) | ✅ | ✅ | ✅ | ✅ | ❓ | PRs 1 `4cb2078`, 2 `149e8e9`, 3 `2a36125`, 4 `90a8be0`, 13 `1ed0c03`. No live check |
| Staff MFA, session revoke, shorter staff session (SEC-02) | ✅ | ✅ | ✅ | ✅ | ❓ | PR 5 `0165a9e`. Deploy needs `REQUIRE_ADMIN_MFA=true` |
| Neutral sign-up reply, upload content check (SEC-03) | ✅ | ✅ | ✅ | ✅ | ❓ | PR 7 `6eeae22`. CAPTCHA deferred to 2027-03-01 |
| "Session ended" notice (FE-04) | ✅ | ✅ | ✅ | ✅ | ❓ | PR 8 `28f5fd8` |
| Second approver for refunds and manual activation (ADM-02) | ✅ | ✅ | ✅ | ✅ | ❓ | PR 6 `cfd5c40` |
| Discount cap 40% and 10 EGP floor (NF-01) | ✅ | ✅ | ✅ | ✅ | ❓ | PR 9 `065403e` |
| Docs match code (ADM-22) | ✅ | ✅ | ✅ | ✅ | ❓ | PR 10 `d8b9607` |
| Only super_admin suspends admin (ADM-03) | ✅ | ✅ | ✅ | ✅ | ❓ | PR 11 `c31b10d` |
| Keyset paging, queues and lists (ADM-04, ADM-05) | ✅ | ✅ | ✅ | ✅ | ❓ | PRs 12 `12e6fe0`, 15 `7431868`, 21 `5b00d47` 🆕 (21) |
| RTL and a11y fixes, axe baseline (FE-02, TST-04) | ✅ | ✅ | ✅ | ✅ | ❓ | PRs 14 `a1e84b9`, 17 `1a8c770` |
| Role catalogue, audit log viewer, insert-only audit (ADM-01, TST-12) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 18 `9733bc3`. PostgreSQL 17.12 test pass (from PRS) |
| Admin screen states and grouped nav (ADM-07, ADM-09 nav) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 19 `166f8a0` |
| Official USAM PNG logo (UI-01) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 20 `403760a` |
| Admin system status and in-app inbox (ADM-11, ADM-12) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 22 `5d7f32f` |
| KPI definitions on overview (ADM-08) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 23 `b4ab0dc` |
| Motion tokens (FE-05, first slice) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 25 `7ab343e`. Rest of FE-05 is in PR 62 (not live) |
| Moderation server: bans, mutes, appeals, notices (ADM-06 server) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 24 `3801d14`, 27 `d5dc4ee`. Migration 0010. Partial: group-admin scope and under-18 rules not built (see REMAINING) |
| Moderation screens, follow-ups, 429 text (ADM-06 UI) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 34 `3771def`, 40 `9494b10`, 41 `6739965` |
| Landing 5-second intro (FE-08) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 26 `bd055b8`. Lighthouse not measured |
| Success animations, in-flight guard, button disabled style, contrast (FE-09) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 28 `be742cd`, 29 `7fc60d6`, 30 `bd50f30`, 32 `baa127d` |
| Self-hosted fonts, CSP font-src self (FE-07, SEC-07 part) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 31 `d2d01ac`, 33 `e973ae3`. Type scale not in slice |
| Health endpoint with gitSha and DB check (SEC-06) | ✅ | ✅ | ✅ | ✅ | ✅ | 🆕 PR 35 `d4d3605`, PR 40. Live: health URL returns 200, `db:connected`, `gitSha:6739965de546` (chat-3, 2026-12-05 14:06 UTC) |
| Dependency scan gate (SEC-05 part) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 36 `cb7ac1f`. CI-side, not a live feature |
| Back button fix, admin tabs in URL (FE-01) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 37 `343a59e`. Follow-up FE-01b is PR 42 (not live) |
| Brand tokens, glass header, wash (FE-06, SHC-01 first slice) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 38 `1389721`. Border sweep and 320 px/dark eye check not done |
| PR template with Definition of Done (SHC-12) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 39 `f2e4dfa`. Repo file only |
| Tabs in address, sign-in inside app (FE-01b) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 42 `0448b7a` |
| Tokens adopted, text contrast (FE-06b) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 43 `4adabba` |
| A11y landmarks, axe gate (FE-03) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 44 `eb6df50`. No screen reader pass on record |
| Export centre, super_admin, two-step code (ADM-13, SEC-04 part) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 45 `417cefb` |
| Community health baseline (ADM-10) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PRs 46 `2c19b35`, 47 `efa6e2e` |
| react-router 7.18.7 security bump (SEC-05 part) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 49 `d8bacf4`. Package change, deploy runs npm ci |
| Help section and USAM product links (NF-15, NF-16) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 48 `0e7f548` |
| Member directory filters (NF-03) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 50 `eab7faf` |
| First-run tour (FE-10) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 51 `6bc5038` |
| Emoji picker (SHC-05) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 52 `52629f9` |
| Cmd+K admin palette (ADM-09) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 53 `e78e11b` |
| Hub content edit: draft, preview, publish, rollback (ADM-14) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 55 `73d42e4`, migration 0011 |
| Event table, consent flag, EVENTS_ENABLED off (SHC-11) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PRs 57 `d560b3b`, 60 `3c5505b`, 61 `847777d`. Migrations 0012, 0013 |
| Shared dialog and tabs (SHC-02) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 58 `1774f4a` |
| Shared toast, loading, empty, error states (SHC-03, SHC-04) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 59 `3b25bdf` |
| Follow-up lows (50 to 55, 59, 60) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PRs 54 `d02bfc3`, 56 `1c22cd6`, 61 `847777d` |
| Motion pass 2: dialog scale-in, list stagger, chart draw (FE-05) | ✅ | ✅ | ✅ | ❌ | ❓ | 🆕 PR 62 `9dcd1a3`. Docs gap is smaller than first written: see the docs row below |
| Moderation: group-admin scope, under-18 rules (ADM-06b) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 deferred: no group content or age field |
| FE-05 rest (COM-FE-02c): no-replay test, feed and palette motion, Lighthouse | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 parked by the Lead |
| Border sweep, 320 px and dark contrast eye check (FE-06) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 |
| Design reference, page map, competitor research, company needs (FE-13 to FE-15, NF-20) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 docs, COM-FE-08, not started |
| AI tools directory (NF-02) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 COM-NF-01, not started |
| Rule-based moderation assist (AI-01), token-saving tools (AI-09) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 not started |
| Test rows: real counts, RTL screenshots, scenarios, Lighthouse and k6, realtime (TST-05, TST-07 to TST-10) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 not started |
| Audit rows adopted: indexes (AUD-01), CSP reports (AUD-07), lockout email (AUD-09), incident note (AUD-10) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 parked by the Lead |
| Queued lows (LOWS-4) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 parked by the Lead |
| SEC-04 rest: step-up for role change, bulk delete, mass publish | ✅ | ❌ | ❌ | ❌ | ❌ | Bulk actions do not exist yet |
| 38 owner-decision rows (money, wallet, points, org model, Paymob, AI agent, 3D hero, SEO, backups, branch protection and more) | ✅ | ❌ | ❌ | ❌ | ❓ | Waiting on owner. Not built by design. See REMAINING |
| Wallet, points, central packages (O19-10a to 10c) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 needs a shared service decision |
| Screen reader pass with real assistive tech (O19-13c) | ✅ | ❌ | ❌ | ❌ | ❓ | No record of it |
| Parked toast fix: single moderation toast slot, days-field hint placement (PRS.md line 88, from PR 34 judges) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 Pass 2 added: pass 1 missed it. Parked by chat-3 |
| Previous audit uploads read row by row (O19-14a) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 Pass 2 added: PRS.md line 124, queued |
| Docs for PR 62 (PRS.md, DEPLOY_BATCH.md, CHANGELOG, matrix) | ✅ | ❌ | ❌ | ❌ | ❌ | Pass 2 read them. Done: repo `.usam-ops/plan/PRS.md` (row FE-05b), `DEPLOY_BATCH.md` (line 352), status `REQUIREMENTS_MATRIX.md` row FE-05. Missing: `CHANGELOG_SINCE_START.md` has no PR 62 entry; matrix line 25 still says "#62 and later: none". 3 of 4 done, so not ✅ |

## Counts

- ✅ in all of Built, Merged, Deployed and Verified live: 1 row (health endpoint).
- Built, merged and deployed but Verified live ❓: 25 rows (PRs 1 to 41).
- Built and merged, not deployed (❌): 17 rows (PRs 42 to 62).
- Requested but not built (❌): 12 rows, plus the 38 owner-decision rows as one row, plus the PR 62 docs row (partly done).
- ❓ for unclear: 0 rows after pass 2 (the PR 62 docs row was read and moved to ❌).

## Branches

`git -C /home/ec2-user/projects/New_Comunitties- branch -r --no-merged origin/main` printed nothing (chat-3 fetched with `--all --prune`). 0 remote branches were unmerged at pass 1. Nothing is complete-but-unmerged, duplicate, superseded or unfinished.

Pass 2 re-run (same command, after chat-3 fetched): one branch is listed, `origin/closeout/2026-12-05`, last commit `33c60a9` (pass 1 itself, docs/closeout only, three files). It is the closeout work, not a feature. Merge it, or merge pass 2 (`closeout/2026-12-05-pass2`, which contains it), to land these docs on main.

## Pass 2 (2026-12-05): 59 rows checked, 6 fixed

Checked: 59 table rows (57 original plus 2 added), the 21-merge count, 41 live merge shas and 21 not-live merge shas against `git log --first-parent --merges` (all 62 shas match the PR numbers and are on main `9dcd1a3`), ancestor checks with `merge-base --is-ancestor` (live is ancestor of main: 0; PR 38 `1389721` in live: 0; PR 42 `0448b7a` in live: 1), `cat-file -t 9dcd1a3` = commit, the 25 "deployed, unverified ❓" rows (all 25 merges are ancestors of `6739965`, so Deployed ✅ is right, Verified live ❓ is right), the 17 not-deployed rows (all 17 are after `6739965`), the counts, branches, REMAINING against PRS.md, 3 VERIFY commands against `DEPLOY_NOW_9dcd1a3` (health URL list, migrate status, undo with `down` three times).

Fixes:
1. PR 62 docs row: was ❓. PRS.md, DEPLOY_BATCH.md and the matrix FE-05 row now name PR 62. Only CHANGELOG and matrix line 25 are missing. Marked ❌ with detail.
2. PR 62 feature row note said PRS.md and matrix had no line. Reworded.
3. Branches: the pass 1 "0 unmerged" is now 1 (the closeout branch itself). Added.
4. Added row: parked moderation toast slot and hint placement (PRS.md line 88).
5. Added row: O19-14a audit uploads read row by row (PRS.md line 124).
6. Counts section updated (❓ now 0). REMAINING got the 3 new items, the PR 61 lows listed, and a "land closeout docs" line. VERIFY_COMMANDS now cites the sheet lines.

Not changed: no Verified live ✅ was added; only the health row has chat-3 evidence. The health row is correct.
