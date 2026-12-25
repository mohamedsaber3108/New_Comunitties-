# Key and secret rotation runbook

Where the secrets live: `/etc/usam-communities/env` on the app server (root-owned, read by the
`usam-communities` systemd unit through `EnvironmentFile`). Nothing is read from the release
folder. Every change below is: edit that file, restart, check health.

Common steps (referred to as "apply" below):

```
sudo nano /etc/usam-communities/env          # change the value, save
sudo systemctl restart usam-communities
curl -fsS http://127.0.0.1:3001/api/v1/health     # must print "status":"ok"
sudo journalctl -u usam-communities -n 50 -o cat  # no "level":"error" lines
```

Keep the old value in your password manager until the check passes. Never paste a secret into
chat, a ticket or a commit message. Admin page Admin > Operations > Status shows only whether an
integration is set, never its value.

Rotate on: a suspected leak, a person with access leaving, or a schedule (suggested: every 12
months for the database password and gateway secrets, immediately after any incident).

## 1. Session secret (there is none)

The app has no session signing secret and no `SESSION_SECRET` variable. A session is a random
token; the browser holds it in a cookie and the database stores only its SHA-256 hash (table
`Sessions`, column `tokenHash`, see `server/security.js`). Nothing is signed, so there is nothing
to rotate. What you can do is end sessions:

- One member: Admin > Users > the member > Force logout.
- Everyone (after a suspected database or cookie leak). This signs out every member and staff
  account; they sign in again. Run on the database server:

```
psql "$DATABASE_URL" -c 'DELETE FROM "Sessions";'
```

Rollback: not needed (members just sign in again). Sessions cannot be restored except from a
backup, and restoring them would restore the leaked ones too.

Related settings: `SESSION_DAYS` (default 30), `STAFF_SESSION_IDLE_MIN` (30),
`STAFF_SESSION_MAX_HOURS` (8).

## 2. MPGS_API_PASSWORD (card gateway API password)

Used for every call to the gateway (create session, retrieve order, refund). While you rotate, an attempt that fails during the gap stays pending and the reconcile job
re-checks pending attempts later.
Do it at a quiet time and keep `PAYMENTS_ENABLED=false` until step 4 if you can.

1. In MPGS Merchant Administration (Bank of Alexandria), create the new API password for the
   same merchant. Do not delete the old one yet if the console allows two.
2. Edit `MPGS_API_PASSWORD` in `/etc/usam-communities/env`, then "apply".
3. Check: Admin > Billing > Gateway > Test connection (super admin, asks for your two-step code).
   It makes one read-only call and reports success or the gateway's refusal.
4. Revoke the old password in Merchant Administration.

Rollback: put the old value back in the env file, "apply". Works only until step 4.

## 3. MPGS_WEBHOOK_SECRET (notification secret)

The gateway sends this value in the `X-Notification-Secret` header to
`POST /api/v1/payments/mpgs/notify`. The app compares it in constant time and answers 401
`invalid_signature` on a mismatch. There is a single value, so there is a short window where the
two sides disagree. During it, notifications are refused; the buyer's return page and the
payment status check still retrieve the order from the gateway, so a captured payment is
confirmed anyway. Whether the gateway retries refused notifications is not verified here: after
rotating, open Admin > Billing > Payments and look for attempts still pending.

1. Generate a value: `openssl rand -hex 32`.
2. Put it in Merchant Administration (notification secret) and in `MPGS_WEBHOOK_SECRET`, then
   "apply". Do both within one minute.
3. Check the log for `payments.notify_bad_secret` lines after the change. None should appear.

Rollback: restore the old value in both places.

## 4. VAPID keys (web push)

Needs all three of `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. A new pair makes every
stored device subscription useless: pushes to them fail, the app counts the failures and deletes a
subscription after 8 failures (404/410 at once). Members must switch notifications on again in
Settings > Notifications. Rotate only after a private key leak.

1. On a machine with the repository: `node scripts/generate-vapid-keys.mjs mailto:ops@your-domain`.
   It prints three lines and writes nothing to disk.
2. Replace the three variables in `/etc/usam-communities/env`, then "apply".
3. Check: `push.enabled` flag is on, a test device re-subscribes and receives a notification.

Rollback: restore the old three values and "apply". Subscriptions already deleted stay deleted.

## 5. Database password

The app reads `DATABASE_URL` (or `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`). The backup
script and the deploy script read the same file. Use two database users so there is no outage:

1. Take a backup first: `sudo /opt/usam-communities/current/deploy/backup-db.sh`.
2. As the database admin, create a second user with the same rights as the app user:

```
CREATE USER usam_app_b WITH PASSWORD '<new password from your password manager>';
GRANT usam_app TO usam_app_b;
```

   (If the app user is not a member-role pattern in your RDS, copy its grants instead: `\du` and
   `\dp` show them.)
3. Put the new user and password in `DATABASE_URL` / `DB_USER` / `DB_PASSWORD`, then "apply".
4. After a day of healthy running, remove the old user: `DROP OWNED BY usam_app; DROP USER usam_app;`
   only if it owns no objects (check `\dt` owner first; if the old user owns the tables, reassign:
   `REASSIGN OWNED BY usam_app TO usam_app_b;`).

If the password of the same user is changed in place instead (`ALTER USER usam_app PASSWORD '...'`),
the running app keeps its open connections but new connections fail until you "apply", so change
the env file first and run the ALTER in the same minute.

Rollback: put the previous `DATABASE_URL` back and "apply". Possible until the old user is dropped.

## 6. Not rotatable without a data migration

- `MFA_ENCRYPTION_KEY` encrypts every staff TOTP secret (AES-256-GCM, `Users.mfaSecretEnc`). The
  app has no re-encryption tool and no key id. Changing the value makes every enrolled secret
  unreadable and locks those staff out of two-step sign-in. Do not change it. If it leaks,
  reset two-step for each staff account (the reset two-step action on the user page, route `POST /api/v1/admin/users/:id/reset-mfa`) after setting a new key,
  and have them enrol again.
- `GOOGLE_CLIENT_SECRET`, `SENTRY_DSN`, S3 and email credentials: replace in the provider's
  console, edit the env file, "apply". No data depends on them.
