# Communities: remaining work (2026-12-05)

Live `f648848cf2eb` (deployed 2026-12-05 14:28 UTC; product code equals `9dcd1a3`, only `docs/closeout` differs). Main `f648848`. Nothing here was built in this closeout. Nothing is waiting to be deployed.

## Owner browser checks (P2)

These rows are deployed but Verified live is ❓. Health, home page, `/participation`, the admin status 401 gate migrations 0011 to 0013, react-router 7.18.7, the active service and a clean journal (no ERROR in the last 10 minutes) are already proven (see `CHECKLIST.md`).

| Item | Kind | Priority | Size | What it needs |
|---|---|---|---|---|
| Walk the live site: intro and logo (FE-08, UI-01), Back button and admin tabs in the address (FE-01, FE-01b), moderation screens and mute view (ADM-06), `/help` and `/privacy` (NF-15, NF-16), first-run tour (FE-10), member filters (NF-03), emoji picker (SHC-05) | owner browser check | P2 | M | Owner or a tester with a browser |
| Signed-in admin: status and inbox (ADM-11, ADM-12), Cmd+K palette (ADM-09), hub content edit with draft, preview, publish, rollback (ADM-14), export centre (ADM-13), community health (ADM-10), role and audit screens (ADM-01) | owner browser check | P2 | M | Owner with an admin account; staff MFA on (`REQUIRE_ADMIN_MFA`) |
| Motion with reduced motion on and off: dialog scale-in, list stagger, chart draw (FE-05, PR 62) | owner browser check | P2 | S | Owner eye check |
| Shared dialog, tabs, toast and states (SHC-02 to SHC-04); contrast and tokens (FE-06b, FE-09) | owner browser check | P2 | S | Owner eye check, 320 px and dark mode included |
| Public and admin URL codes not yet read: `/api/v1/hub-content` (200 expected), `/api/v1/admin/health` (401 expected) | owner browser check | P2 | S | Owner runs the section 3 commands in `VERIFY_COMMANDS.md` |

## Not built (parked or not started)

| Item | Kind | Priority | Size | What it needs |
|---|---|---|---|---|
| COM-FE-02c: motion no-replay test, feed, palette and segment bars, RTL tests, Dialog scope, SVG lines, Lighthouse before and after | not built | P3 | M | Lead parked it |
| AUD-01 production index measure on seeded PostgreSQL (local) | not built | P3 | M | Lead parked it |
| AUD-07 CSP violation reports | not built | P2 | S | small security PR |
| AUD-10 incident response note and key rotation rehearsal | not built | P2 | S | docs |
| AUD-09 lockout email to the member (queue in outbox) | not built | P3 | S | real delivery waits on NF-13 |
| LOWS-4 queued follow-ups | not built | P3 | S | Lead parked it. PRS.md line 112: PR 61 lows (privacy sentences page test, consent audit row in same transaction, setToast("") test, unique-error index name, migration test restore, tour-done client test) |
| ADM-06b group-admin scope and under-18 rules | not built | P2 | L | needs group content and an age field |
| SEC-04 rest: step-up for role change, bulk delete, mass publish | not built | P3 | M | bulk actions do not exist yet |
| COM-NF-01 AI tools directory (NF-02) | not built | P3 | L | new migration and data |
| AI-01 rule-based moderation assist; AI-09 token tools | not built | P3 | M | none |
| TST-05, TST-07, TST-08, TST-09, TST-10 | not built | P3 | M | local test runs |
| FE-13 to FE-15, NF-20 docs (COM-FE-08) | not built | P3 | M | docs only |
| FE-06 border sweep; 320 px and dark contrast eye check | not built | P3 | S | a person with a phone |
| FE-07 type scale | not built | P3 | S | none |
| Screen reader pass (O19-13c) | not built | P2 | M | a tester with real assistive tech |
| Docs for PR 62: add an entry to `CHANGELOG_SINCE_START.md`; fix matrix line 25 ("#62 and later: none") | not built | P2 | S | Lead. PRS.md, DEPLOY_BATCH.md and the FE-05 matrix row already have PR 62 |
| Moderation: single toast slot, days-field hint placement | not built | P3 | S | parked by chat-3 (PRS.md line 88) |
| O19-14a: read the previous audit uploads row by row, add missing rows to the matrix | not built | P3 | S | queued in PRS.md |
| Land this update branch `closeout/2026-12-05-live` on main (docs only) | not merged | P2 | S | Lead merges it. Pass 1 and pass 2 docs are already on main in `f648848` |
| Lint count and docs:api count after PR 61 not recorded | not built | P3 | S | run `npm run lint` and `npm run docs:api` |

## Not merged

No feature branch is unmerged. The closeout branches from pass 1 and pass 2 are merged (PR 64 is in `f648848`). The only open branch is `closeout/2026-12-05-live` (docs only), see the "Land this update branch" row above. No branch is open as a PR in PRS.md.

## Owner decision

| Item | Kind | Priority | Size | What it needs |
|---|---|---|---|---|
| Turn on `EVENTS_ENABLED` | owner decision | P2 | S | off on live. Migrations 0012 and 0013 are applied. Owner decides when; turn on only after the owner browser checks pass |
| ADM-15 plan prices, ADM-16 finance, NF-09 to NF-11, NF-19 | owner decision | P2 | L | money, provider (D3), no invented prices |
| NF-10 real card checkout (Bank of Alexandria MPGS, built, untested against the real gateway), SEC-12 payment security | needs the bank's test merchant | P2 | M | walkthrough in `DEPLOY.md`; `PAYMENTS_ENABLED` stays off |
| O19-10a wallet, O19-10b points | owner decision | P3 | L | one shared service, rules |
| O19-11c, O19-11g, AUD-11 org admin and org model | owner decision | P3 | L | org model decision |
| ADM-17 win-back, AI-02 to AI-04, AI-07 AI agent | owner decision | P3 | L | provider, privacy, spend |
| ADM-18 Super Admin shell, ADM-19 free-plans register | owner decision | P3 | M | cross-repo; owner picks code |
| SEC-08 staging, alerts, restore drill, SEC-09 live access compare | owner decision | P2 | L | host, keys, alert channel |
| SEC-11 link to other products | owner decision | P3 | S | owner |
| NF-04 reputation, NF-05 mentor booking, NF-12 marketplace and more | owner decision | P3 | L | rules and scope |
| NF-13 SES, Google sign-in, S3 backups | owner decision | P3 | M | accounts; branded HTTPS domain first |
| NF-14 hard purge after 30 days | owner decision | P2 | S | owner confirms code in `server/housekeeping.js` may run live |
| NF-17 remove `/var/www/usam-hub` | owner decision | P3 | S | delete approval |
| FE-12 3D hero, FE-16 checkout display, FE-18 SEO fix pack | owner decision | P3 | L | cost, gateway, permanent domain |
| SHC-08 shared repos, SHC-09 consent catalogue, SHC-10 notification service | owner decision | P3 | M | owner |
| TST-11 staging journeys | owner decision | P3 | M | staging host |
| AUD-02 mentions, AUD-03 split main.jsx, AUD-04 pen test, AUD-05 shared rate store, AUD-06 MFA gaps, AUD-08 Dependabot, AUD-12 branch protection | owner decision | P3 | L | see `AUDIT_ROWS_O19-14a.md` |

Total listed rows: 5 owner browser checks, 20 not built, 1 not merged (docs), 17 owner decision groups = 43 lines (the 38 matrix owner-decision rows are grouped). Not deployed: 0.

## Frozen work in flight (owner freeze)

Read from the GitHub API (read-only): 0 open pull requests; all 65 pull requests ever opened are merged. Every remote branch except `docs/technical-report-v2` is merged into main.

- Technical report v2 (full platform): branch `docs/technical-report-v2`, docs only (`docs/TECHNICAL_REPORT.md` and this file). Committed locally, not published. Left: chat-3 publishes it and opens the pull request.
- Closeout branch `closeout/2026-12-05-live`: merged as PR 65. The "Land this update branch" row above is done.
- No code branch holds unmerged feature work. No item given by chat-3 for this project.
- Parked items (COM-FE-02c, AUD-01, AUD-07, AUD-10, ADM-06b and the other "Not built" rows above) have no branch and no pull request. They are listed above, not in flight.
