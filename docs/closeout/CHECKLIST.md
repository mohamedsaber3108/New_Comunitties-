# Communities closeout checklist

| Item | Value |
|---|---|
| Date | 2026-12-05 (updated after the deploy, see "Update 2026-12-05 communities live") |
| Live sha | `f648848cf2eb3c0a398ce2920f5074d5103ec351` (PR 64 merge). It is `9dcd1a3` plus only `docs/closeout` merges |
| Live evidence | Owner ran the server output at 14:28 UTC: installer printed "USAM Communities f648848 installed"; health through nginx gave `gitSha` `f648848cf2eb`; home page gave HTTP 200; `migrate.js status` shows 0011, 0012, 0013 applied. chat-3 public checks after the deploy: `https://communities.usamif.com/api/v1/health` gave `gitSha` `f648848cf2eb`, `startedAt` `2026-12-05T14:28:32Z`; `/` and `/participation` gave 200; `/api/v1/admin/status` gave 401 signed out |
| Backup | `/var/backups/communities-pre-9dcd1a3-20261205-142805`: `db.dump` (154792 bytes), `app-release.tgz` (18 MB) |
| Before this deploy | `6739965de546` (live 2026-12-02 to 2026-12-05) |
| Main sha | `f648848` (`origin/main`). Product code is the same as `9dcd1a3` (PR 62): `git diff --stat 9dcd1a3 f648848` lists only `docs/closeout` |
| Not live | none. PRs 42 to 62 are now live |

How to read the marks:
- Built and Merged: a PR number and its merge sha are in Notes.
- Deployed: ✅ means the merge is an ancestor of the live sha `f648848cf2eb3c0a398ce2920f5074d5103ec351`. Every PR 1 to 62 is in the first-parent history of `9dcd1a3`, and `f648848` contains `9dcd1a3`.
- Verified live: ✅ only where the 2026-12-05 checks above prove it: health and gitSha, migrations 0011 to 0013 applied, home page 200, admin auth gate 401. Every other row is ❓ and is listed as a P2 owner browser check in `REMAINING.md`.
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
| Official USAM PNG logo (UI-01) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 20 `403760a`. Owner eye check |
| Admin system status and in-app inbox (ADM-11, ADM-12) | ✅ | ✅ | ✅ | ✅ | ✅ | 🆕 PR 22 `5d7f32f`. Live: `/api/v1/admin/status` gives 401 signed out (auth gate only, chat-3 2026-12-05). Signed-in screen is an owner check |
| KPI definitions on overview (ADM-08) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 23 `b4ab0dc` |
| Motion tokens (FE-05, first slice) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 25 `7ab343e`. Rest of FE-05 is PR 62 (also live now) |
| Moderation server: bans, mutes, appeals, notices (ADM-06 server) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 24 `3801d14`, 27 `d5dc4ee`. Migration 0010. Partial: group-admin scope and under-18 rules not built (see REMAINING) |
| Moderation screens, follow-ups, 429 text (ADM-06 UI) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 34 `3771def`, 40 `9494b10`, 41 `6739965` |
| Landing 5-second intro (FE-08) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 26 `bd055b8`. Lighthouse not measured. Home page 200 only, intro not seen |
| Success animations, in-flight guard, button disabled style, contrast (FE-09) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 28 `be742cd`, 29 `7fc60d6`, 30 `bd50f30`, 32 `baa127d` |
| Self-hosted fonts, CSP font-src self (FE-07, SEC-07 part) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 31 `d2d01ac`, 33 `e973ae3`. Type scale not in slice |
| Health endpoint with gitSha and DB check (SEC-06) | ✅ | ✅ | ✅ | ✅ | ✅ | 🆕 PR 35 `d4d3605`, PR 40. Live: health through nginx and public URL return `gitSha:f648848cf2eb`, db connected (owner 14:28 UTC, chat-3 after deploy, `startedAt` 2026-12-05T14:28:32Z) |
| Home page and /participation load | ✅ | ✅ | ✅ | ✅ | ✅ | Added 2026-12-05. `/` gave HTTP 200 (owner and chat-3), `/participation` gave 200 (chat-3). Page content is not checked |
| Dependency scan gate (SEC-05 part) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 36 `cb7ac1f`. CI-side, not a live feature |
| Back button fix, admin tabs in URL (FE-01) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 37 `343a59e`. Follow-up FE-01b is PR 42 |
| Brand tokens, glass header, wash (FE-06, SHC-01 first slice) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 38 `1389721`. Border sweep and 320 px/dark eye check not done |
| PR template with Definition of Done (SHC-12) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 39 `f2e4dfa`. Repo file only |
| Tabs in address, sign-in inside app (FE-01b) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 42 `0448b7a` |
| Tokens adopted, text contrast (FE-06b) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 43 `4adabba` |
| A11y landmarks, axe gate (FE-03) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 44 `eb6df50`. No screen reader pass on record |
| Export centre, super_admin, two-step code (ADM-13, SEC-04 part) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 45 `417cefb` |
| Community health baseline (ADM-10) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 46 `2c19b35`, 47 `efa6e2e` |
| react-router 7.18.7 security bump (SEC-05 part) | ✅ | ✅ | ✅ | ✅ | ✅ | 🆕 PR 49 `d8bacf4`. Live: `npm ls` shows `react-router-dom@7.18.7` with `react-router@7.18.7` under it (chat-3, 2026-12-05) |
| Help section and USAM product links (NF-15, NF-16) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 48 `0e7f548`. `/help` not checked |
| Member directory filters (NF-03) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 50 `eab7faf` |
| First-run tour (FE-10) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 51 `6bc5038` |
| Emoji picker (SHC-05) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 52 `52629f9` |
| Cmd+K admin palette (ADM-09) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 53 `e78e11b` |
| Hub content edit: draft, preview, publish, rollback (ADM-14) | ✅ | ✅ | ✅ | ✅ | ✅ | 🆕 PR 55 `73d42e4`, migration 0011. Live: `migrate.js status` shows 0011 applied. Migration only; the edit screen is an owner browser check |
| Event table, consent flag, EVENTS_ENABLED off (SHC-11) | ✅ | ✅ | ✅ | ✅ | ✅ | 🆕 PRs 57 `d560b3b`, 60 `3c5505b`, 61 `847777d`. Migrations 0012, 0013. Live: `migrate.js status` shows 0012 and 0013 applied. `EVENTS_ENABLED` stays off (owner decision) |
| Shared dialog and tabs (SHC-02) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 58 `1774f4a` |
| Shared toast, loading, empty, error states (SHC-03, SHC-04) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 59 `3b25bdf` |
| Follow-up lows (50 to 55, 59, 60) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PRs 54 `d02bfc3`, 56 `1c22cd6`, 61 `847777d` |
| Motion pass 2: dialog scale-in, list stagger, chart draw (FE-05) | ✅ | ✅ | ✅ | ✅ | ❓ | 🆕 PR 62 `9dcd1a3`. Owner eye check with reduced motion on and off |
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
| Parked toast fix: single moderation toast slot, days-field hint placement (PRS.md line 88, from PR 34 judges) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 Parked by chat-3 |
| Previous audit uploads read row by row (O19-14a) | ✅ | ❌ | ❌ | ❌ | ❌ | 🆕 PRS.md line 124, queued |
| Docs for PR 62 (PRS.md, DEPLOY_BATCH.md, CHANGELOG, matrix) | ✅ | ❌ | ❌ | ❌ | ❌ | Done: repo `.usam-ops/plan/PRS.md` (row FE-05b), `DEPLOY_BATCH.md` (line 352), status `REQUIREMENTS_MATRIX.md` row FE-05. Missing: `CHANGELOG_SINCE_START.md` has no PR 62 entry; matrix line 25 still says "#62 and later: none". 3 of 4 done, so not ✅ |

## Counts (after the 2026-12-05 deploy)

- Built, merged and deployed: 44 rows (PRs 1 to 62 plus the home page row). Not deployed: 0.
- Of those, Verified live ✅: 6 rows (health, home page, admin status gate, hub content migration 0011, events migrations 0012 and 0013, react-router 7.18.7).
- Deployed but Verified live ❓: 38 rows. They need the owner browser checks listed in `REMAINING.md` (P2).
- Requested but not built (❌): 12 rows, plus the 38 owner-decision rows as one row, plus the PR 62 docs row (partly done).

## Branches

Pass 2 found one unmerged branch, `origin/closeout/2026-12-05` (docs only). It is now merged: `f648848` is the merge of PR 64 (`closeout/2026-12-05-pass2`, which contains it). No feature branch was unmerged at any pass. Re-run `git branch -r --no-merged origin/main` after the next fetch to confirm; this update branch `closeout/2026-12-05-live` is docs only.

## Pass 2 (2026-12-05): 59 rows checked, 6 fixed

Checked: 59 table rows (57 original plus 2 added), the 21-merge count, 41 live merge shas and 21 not-live merge shas against `git log --first-parent --merges` (all 62 shas match the PR numbers and are on main `9dcd1a3`), ancestor checks with `merge-base --is-ancestor`, `cat-file -t 9dcd1a3` = commit, the 17 rows after `6739965`, the counts, branches, REMAINING against PRS.md, 3 VERIFY commands against `DEPLOY_NOW_9dcd1a3`.

Fixes: PR 62 docs row set to ❌ with detail; PR 62 feature row note reworded; branches note updated; added the parked moderation toast row and the O19-14a row; counts and REMAINING and VERIFY_COMMANDS updated.

## Update 2026-12-05 communities live

- Owner deployed at 14:28 UTC with the 9dcd1a3 sheet. Live is now `f648848cf2eb3c0a398ce2920f5074d5103ec351`.
- Evidence: backup `/var/backups/communities-pre-9dcd1a3-20261205-142805` (`db.dump` 154792 bytes, `app-release.tgz` 18 MB). Installer: "USAM Communities f648848 installed". Health through nginx: `gitSha` `f648848cf2eb`. Home page: HTTP 200. `migrate.js status`: 0011, 0012, 0013 applied.
- `f648848` is `9dcd1a3` plus only the `docs/closeout` merges (`git diff --stat 9dcd1a3 f648848` lists only `docs/closeout`). So PRs 42 to 62 are live.
- chat-3 public checks after the deploy: `/api/v1/health` gives `gitSha` `f648848cf2eb` (`startedAt` 2026-12-05T14:28:32Z); `/` and `/participation` give 200; `/api/v1/admin/status` gives 401 signed out.
- Changes in this file: header now says live = `f648848`; the 17 rows for PRs 42 to 62 moved from Deployed ❌ to ✅; Verified live ✅ added only for the health, home page, admin status gate, migration 0011, migrations 0012 and 0013, and react-router rows; all other rows stay ❓ and are P2 owner browser checks.
- More live facts (chat-3): the service is active. `npm ls` shows `react-router-dom@7.18.7` with `react-router@7.18.7` under it, so the security bump is live (PR 49 row now Verified live ✅). The last 10 minutes of the journal have no ERROR, only a systemd note about StartLimitIntervalSec.
- Not changed: `EVENTS_ENABLED` stays off (owner decision). `PAYMENTS_ENABLED` and `PAYMOB_ENABLED` stay off.
- Not checked in this update: `/help`, `/privacy`, `/api/v1/hub-content`, `/api/v1/admin/health`, signed-in screens, migration `down` path. Not re-read in code.
