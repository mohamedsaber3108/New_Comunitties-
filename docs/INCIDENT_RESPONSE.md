# Incident response runbook

For: the person on call for USAM Communities. Server paths and unit names follow
`docs/PRODUCTION_DEPLOYMENT_GUIDE.md` (app in `/opt/usam-communities`, unit `usam-communities`,
secrets in `/etc/usam-communities/env`). Rotation steps are in `docs/KEY_ROTATION.md`.

## 0. Contacts (fill in, keep current)

Owner decisions pending: names and phone numbers are not in the repository on purpose. Keep them
in the team password manager under "USAM incident contacts": on-call engineer, owner, bank
(Bank of Alexandria MPGS support), hosting (AWS support plan), legal contact.

## 1. Severity

| Level | Meaning | Examples | Target first response |
|---|---|---|---|
| SEV1 | Data exposed or money affected, or the site is down | leaked database dump, wrong charges, health check failing | 15 minutes |
| SEV2 | One feature broken for many members | sign-in failing, posts not saving, push or email stuck | 1 hour |
| SEV3 | Cosmetic or limited | one page misrenders, one member affected | next working day |

When unsure, pick the higher level and downgrade later.

## 2. First 15 minutes

1. Write down the start time and who is handling it. Open a note you update as you go.
2. Look at the state. Each is one click or one command.
   - Admin > Operations > Status: build commit, uptime, request count, error rate, p50/p95
     latency, database pool, queue sizes, last backup, and the CSP violations table.
   - `curl -fsS http://127.0.0.1:3001/api/v1/health` on the server.
   - `sudo journalctl -u usam-communities -n 200 -o cat`. One JSON line per API request with
     `requestId`, `status`, `ms`. Error lines carry the same `requestId`.
   - Admin > Operations > Logs (super admin): last 500 warnings and errors, secrets redacted.
3. Trace one failure. A member reports an error: ask for the reference shown on the error page
   (it is the `X-Request-Id`). Search the journal for it:
   `sudo journalctl -u usam-communities -o cat | grep <id>`.
4. Tell members when it will last more than a few minutes: Admin > Operations > Incidents posts
   to the public `/status` page. Say what is affected and when the next update comes. Do not
   guess a cause in public.

## 3. Contain (pick what fits; each is reversible)

| Problem | Action |
|---|---|
| Bad release | `sudo /opt/usam-communities/current/deploy/rollback.sh` (switches code back; it does not undo database changes) |
| Abuse or spam wave | Admin > Growth > Feature flags: switch the feature off, or set `REGISTRATION_ENABLED=false` in the env file and restart |
| Payment trouble | Set `PAYMENTS_ENABLED=false` in the env file, restart. Existing subscriptions keep working. Pending attempts are re-checked by the reconcile job once payments are back |
| One account compromised | Admin > Users > the member: suspend and force logout; reset two-step for staff |
| Many accounts or a leaked database | End all sessions (see `docs/KEY_ROTATION.md` section 1), then rotate the secrets that were exposed |
| Push or email misbehaving | Switch flag `push.enabled` off, or set `EMAIL_PROVIDER` back to `console` |
| Browser-side injection suspected | Admin > Operations > Status > CSP violations: look for unknown hosts or `inline` on `script-src`. The policy blocks them; the report tells you where from |

Do not restore a database from the app. The app never restores one. A restore request in
Admin > Operations > Backups only creates a two-person approval; a person with server access then
runs `deploy/restore-db.sh` (restore into a new empty database first, check, then switch).

## 4. Investigate

- Audit trail: Admin > Operations > Audit shows who did what, with IP and request id. Staff
  actions are written before and after values. Rows cannot be changed or deleted.
- Who was affected: Admin > Users > the member > sessions, payments, reports, moderation and audit
  tabs.
- Timeline: combine the status page notes, `journalctl` lines (UTC timestamps) and the audit trail.
- Keep evidence: copy the relevant log lines and the Status page numbers into the incident note
  before restarting anything. The in-process request metrics and CSP counters reset on restart.

## 5. Data breach (personal data exposed)

1. Contain as above. Preserve logs and a database backup taken now (`deploy/backup-db.sh`).
2. Decide with the owner and the legal contact whether members and regulators must be told, and
   by when. Egypt's personal data protection law and any other law that applies to your members
   decide the deadline; confirm it with counsel, this document does not set it.
3. Rotate every secret that could have been read (`docs/KEY_ROTATION.md`), and end all sessions.
4. Tell affected members in plain words: what was exposed, what you did, what they should do
   (change password where reused). Send in-app and by email through Admin > Growth > Broadcasts.
5. Record what happened and the decisions in the incident note.

## 6. Close and learn

Within 3 working days write a short review: timeline, cause, what detected it, what slowed us
down, and 1 to 3 changes with an owner and a date. Add a test for the cause when it is code. Update
this runbook if a step was wrong or missing.

## 7. Drills

Twice a year: restore the latest backup into a scratch database and open the app against it
(`deploy/restore-db.sh <dump> <new empty database url>`), and rehearse section 3 "Bad release"
on a staging server. Record the time each took.
