# Deployment and rollback guide

Source: main `ba74431`, `deploy/install-alongside.sh` (306 lines), `server/index.js`, `server/migrate.js`. Target: the Hub EC2 server that already runs other sites. Environment variable names appear below; values never do. Nothing here was run for this document.

Related older docs: `docs/DEPLOYMENT_RUNBOOK.md` (isolated new environment with RDS MySQL, an earlier plan) and `docs/PRODUCTION_DEPLOYMENT_GUIDE.md` (RDS PostgreSQL plus `deploy.sh` and symlink releases). The live Hub uses `install-alongside.sh`, which is a different layout, so `deploy/rollback.sh` (symlinked `releases/`) does NOT apply to it.

## 1. Layout on the Hub (from the script)

| Item | Path or value | Line |
|---|---|---|
| App (git clone) | `/opt/usam-communities/app` | `install-alongside.sh:29-30` |
| Private Node 24 | `/opt/usam-communities/node` (system Node untouched) | `:31`, `:64-76` |
| Secrets file | `/etc/usam-communities/env`, root:usam, mode 640, created once and never regenerated | `:32-33`, `:143-146` |
| Data, media, backups | `/var/lib/usam-communities`, `.../media`, `.../backups` | `:34`, `:83` |
| systemd service | `usam-communities`, user `usam`, `127.0.0.1:3101`, `Restart=always`, `MemoryMax=900M` | `:37`, `:165-200` |
| Database | local PostgreSQL, database `usam_communities`, role `usam_communities` | `:123-124` |
| nginx site | new file `usam-communities.conf` on port 8080, validated with `nginx -t`, removed again when invalid | `:216-271` |
| Daily backup | `/etc/cron.daily/usam-communities-backup`, keeps 14 dumps | `:278-286` |
| Pre-install snapshot | `/root/usam-communities-preinstall-<timestamp>` (nginx config tarball and port list) | `:41-48` |

The script does not run `apt-get upgrade`, change the system Node, edit other nginx sites, or reset the firewall (`:5-9`).

## 2. Environment variable names (values stay in `/etc/usam-communities/env`)

Written on first install (`:128-142`): `NODE_ENV`, `PORT`, `STAGING_INSECURE_HTTP`, `COOKIE_SECURE`, `APP_ORIGIN`, `FRONTEND_URL`, `DB_DIALECT`, `DATABASE_URL`, `EMAIL_PROVIDER`, `REQUIRE_EMAIL_VERIFICATION`, `REGISTRATION_ENABLED`, `STORAGE_DRIVER`, `MEDIA_ROOT`, `MFA_ENCRYPTION_KEY`, `REQUIRE_ADMIN_MFA`, `PAYMENTS_ENABLED` (written as `false`), `WORKER_ENABLED`, `LOG_LEVEL`.

Optional in the app: `EVENTS_ENABLED` (default off), `MIGRATE_ON_BOOT` (see section 5), `RATE_LIMIT_DISABLED` (tests only), `PAYMENTS_ENABLED` and the `MPGS_*` names listed in `server/status.js`. Script options: `REPO`, `BRANCH`, `APP_PORT` (3101), `PUBLIC_PORT` (8080). Production refuses to start on an unsafe config (`server/config.js:184-210`).

## 3. Before every deploy (on the Hub, as root)

1. Check CI is green on the commit and the PR body has the real results (`docs/TESTING_AND_QUALITY_REPORT.md`). The deploy step is run by the owner or the server manager, not by CI.
2. Read what runs now. The health route returns the build sha:
   `curl -fsS http://127.0.0.1:3101/api/v1/health` returns `status`, `db`, `gitSha` (12 characters) and `startedAt` (`server/index.js:746-757`).
3. Save the running revision and take a database backup. This block stops on its own when a step fails:

```bash
if sudo git -C /opt/usam-communities/app rev-parse HEAD | sudo tee /root/usam-communities-prev-sha >/dev/null \
  && sudo sh -c 'sudo -u postgres pg_dump -Fc usam_communities > /var/lib/usam-communities/backups/manual-before-deploy.dump' \
  && sudo pg_restore --list /var/lib/usam-communities/backups/manual-before-deploy.dump >/dev/null; then
  echo "OK: previous revision saved in /root/usam-communities-prev-sha, dump readable"
else
  echo "STOP: revision save or database dump failed. Do not deploy."
fi
```

The script itself also dumps the database to `$DATA/backups/pre-<rev>-<stamp>.dump` before migrating, when the `schema_migrations` table exists (`:156-162`).

## 4. Deploy

```bash
sudo bash /opt/usam-communities/app/deploy/install-alongside.sh
```

Steps the script performs (all idempotent, `set -euo pipefail`):

| # | Step | Line |
|---|---|---|
| 0 | Snapshot nginx config and listening ports; stop when port 3101 or 8080 is taken by something else | `:41-54` |
| 1 | Install packages with `--no-upgrade` | `:55-62` |
| 2 | Private Node 24, SHA-256 checked | `:63-79` |
| 3 | Service user and directories | `:80-86` |
| 4 | `git fetch` then `git checkout -B <BRANCH> origin/<BRANCH>` (default `main`), or clone the first time | `:87-98` |
| 5 | Local PostgreSQL role and database, env file once | `:99-147` |
| 6 | `npm ci`, `npm run build:ec2`, `npm prune --omit=dev` as user `usam` | `:149-155` |
| 7 | Dump the database, then `node server/migrate.js up` | `:156-164` |
| 8 | Write the systemd unit, restart, wait up to 30 s for `/api/v1/health`; print the last 60 log lines and stop when unhealthy | `:165-214` |
| 9 | Write the nginx site, `nginx -t`, reload; on failure remove it again | `:215-271` |
| 10 | `ufw allow` only the new port | `:272-277` |
| 11 | Install the daily backup job | `:278-286` |
| 12 | Print health through nginx and the home page status | `:287-306` |

The security group rule for the public port is a console step the script cannot do (`:297-299`).

## 5. Migrations

| Command (as user `usam` with the env file loaded) | Effect |
|---|---|
| `node server/migrate.js status` | Applied and pending (`package.json:22`: `npm run db:migrate:status`) |
| `node server/migrate.js up` | Apply all pending (script step 7) |
| `node server/migrate.js down` | Revert the last migration; only if that file has a `down` (`server/migrate.js:100-103`, error `no_down:<name>` otherwise) |

The app also runs `migrateUp()` at start unless `MIGRATE_ON_BOOT=false` (`server/index.js:4595-4597`). Migrations are forward-only in practice; keep changes expand/contract so older code still runs on the newer schema (`docs/PRODUCTION_DEPLOYMENT_GUIDE.md:166`).

## 6. Health check after deploy

1. `curl -fsS http://127.0.0.1:3101/api/v1/health` shows `"status":"ok"`, `"db":"connected"` and the expected `gitSha`.
2. `curl -fsS http://127.0.0.1:8080/api/v1/health` through nginx; the script prints both (`:288-294`).
3. `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/` returns 200.
4. `systemctl is-active usam-communities` and `journalctl -u usam-communities -n 50 --no-pager` show JSON lines and no `"level":"error"`.
5. Browser: open the landing in Arabic and English, sign in, open `/admin`. Smoke list: `docs/PRODUCTION_DEPLOYMENT_GUIDE.md:136-142`.
6. Payments and events logging stay off: `PAYMENTS_ENABLED=false` in the env file; the admin status page shows names only (`server/status.js`).

## 7. Undo to the previous release (code only)

`deploy/install-alongside.sh` always checks out a branch (`BRANCH`, default `main`, `:28`, `:87-98`). Checking out an old sha and then running the script goes back to `main`. So every release that may need an undo gets a branch on origin, for example `communities/release-508c13f`, and the undo runs the script with that branch.

```bash
if [ "$(cat ~/communities-rollback.txt)" = 508c13f861a38c966fc8849a7223be28d5dc30f4 ]; then if sudo BRANCH=communities/release-508c13f bash /opt/usam-communities/app/deploy/install-alongside.sh && sleep 20 && [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 508c13f861a38c966fc8849a7223be28d5dc30f4 ]; then echo "UNDO PASS: live is 508c13f again"; else echo "STOP: undo did not finish. Do not run migrate.js down."; fi; else echo "STOP: rollback file is wrong. Send its content."; fi
```

To prepare a release branch before a deploy (on any machine with push rights): `git push origin <live-sha>:refs/heads/communities/release-<short-sha>`.

Notes:

1. After an undo the clone is on the release branch. The next normal deploy runs `checkout -B main origin/main` and returns to `main`.
2. If the new release applied a migration, the older code runs on the newer schema. That is safe only for expand/contract migrations. Otherwise revert that one migration with `node server/migrate.js down` (when it has a `down`) or restore the dump (next section). Decide on purpose: data written after the dump is lost on a restore.
3. A bad nginx site is already handled by the script (`:264-268`). The old site config is in the snapshot tarball (`etc-nginx.tgz`).

## 8. Restore the database

`deploy/restore-db.sh <dump> <target-database-url>` checks the archive with `pg_restore --list`, refuses a target that has tables unless `FORCE_OVERWRITE=yes` (which stops the app first). Restore into a new empty database first, compare row counts, then repoint `DATABASE_URL` (`deploy/restore-db.sh:3-25`). Dumps live in `/var/lib/usam-communities/backups/`: `pre-<rev>-<stamp>.dump`, `daily-<date>.dump`, and your manual one.

## 9. Do not

| Do not | Why |
|---|---|
| Edit `/etc/usam-communities/env` by script or print it | Secrets; the installer never regenerates it. |
| Turn on `PAYMENTS_ENABLED` or `EVENTS_ENABLED` as part of a front-end deploy | Separate owner decisions. |
| Add a deploy workflow under `.github/workflows/` | Deploy is a manual block. |
| Use `deploy/rollback.sh` or `deploy/deploy.sh` on the Hub | They expect `/opt/usam-communities/current` and `releases/`, which this install does not create. |
| Restart nginx for the other Hub sites | The script reloads only after `nginx -t` passes. |
| Add `exit` to a block pasted into an SSH session | It closes the session. The blocks above use if/else and print STOP. |

## 10. Status of the two blocks

Not run. The block in section 3 and the block in section 7 were written from the script and unit file only; run them first on a copy or with the owner watching (TODO).
