# Communities: remaining work (2026-12-05)

Live `6739965de546`. Main `9dcd1a3`. Nothing here was built in this closeout.

## Not deployed

| Item | Kind | Priority | Size | What it needs |
|---|---|---|---|---|
| Deploy main `9dcd1a3` (PRs 42 to 62, migrations 0011 to 0013, react-router 7.18.7) | not deployed | P1 | M | Owner runs `DEPLOY_NOW_9dcd1a3_part1` to `part3`. Health must then read `9dcd1a3`. Keep `EVENTS_ENABLED` and `PAYMOB_ENABLED` off |
| Live checks after the deploy (sheet 3A and 3B) | not deployed | P1 | S | Owner pastes results to chat-3. No feature-level live check exists yet for any PR |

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
| Land `docs/closeout` on main (branch `origin/closeout/2026-12-05`, and pass 2) | not merged | P2 | S | Lead merges one of them; docs only |
| Lint count and docs:api count after PR 61 not recorded | not built | P3 | S | run `npm run lint` and `npm run docs:api` |

## Not merged

No feature branch is unmerged. The only listed branch is `origin/closeout/2026-12-05` (docs only), see the first row above in this file's "Land docs/closeout" line. No branch is open as a PR in PRS.md.

## Owner decision

| Item | Kind | Priority | Size | What it needs |
|---|---|---|---|---|
| Turn on `EVENTS_ENABLED` | owner decision | P2 | S | only after the 9dcd1a3 deploy and its live checks pass |
| ADM-15 plan prices, ADM-16 finance, NF-09 to NF-11, NF-19 | owner decision | P2 | L | money, provider (D3), no invented prices |
| NF-10 real Paymob checkout, SEC-12 payment security | owner decision | P2 | L | provider choice; `PAYMENTS_ENABLED` stays off |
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

Total listed rows: 2 not deployed, 20 not built, 1 not merged (docs), 17 owner decision groups = 40 lines (the 38 matrix owner-decision rows are grouped).
