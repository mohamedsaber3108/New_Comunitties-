# Communities: verify commands (2026-12-05)

Live since 2026-12-05 14:28 UTC: `f648848cf2eb3c0a398ce2920f5074d5103ec351` (before: `6739965de546`). Main: `f648848` (product code equals `9dcd1a3`; `git diff --stat 9dcd1a3 f648848` lists only `docs/closeout`). Deploy evidence: backup `/var/backups/communities-pre-9dcd1a3-20261205-142805` (`db.dump` 154792 bytes, `app-release.tgz` 18 MB); installer printed "USAM Communities f648848 installed"; health through nginx gave `gitSha` `f648848cf2eb`; home page 200; `migrate.js status` shows 0011 to 0013 applied. chat-3 public checks: health `f648848cf2eb` (`startedAt` 2026-12-05T14:28:32Z), `/` 200, `/participation` 200, `/api/v1/admin/status` 401; service active; `npm ls` shows `react-router-dom@7.18.7` with `react-router@7.18.7` under it; journal of the last 10 minutes has no ERROR (only a systemd StartLimitIntervalSec note). Repo: `New_Comunitties-`. Server app folder: `/opt/usam-communities/app`. Service: `usam-communities`. Port 3101.

## 1. Laptop

```bash
git fetch --all --prune
git branch -r --no-merged origin/main
git rev-parse origin/main
```

Expect: no branch listed except `closeout/2026-12-05-live` until it merges, and `f648848cf2eb3c0a398ce2920f5074d5103ec351` (until a later merge).

## 2. Server

```bash
sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD
sudo -u usam git -C /opt/usam-communities/app fetch --quiet origin main
sudo -u usam git -C /opt/usam-communities/app rev-parse origin/main
```

Expect now: both lines read `f648848cf2eb3c0a398ce2920f5074d5103ec351` (until a later merge). The saved rollback sha (`6739965de54688e6138148e3dc25bee0fbdbdfca`) is in `~/communities-rollback.txt`.

Migrations (read only):

```bash
sudo -u usam bash -c "set -a; . /etc/usam-communities/env; set +a; cd /opt/usam-communities/app; /opt/usam-communities/node/bin/node server/migrate.js status"
```

Expect now: 0001 to 0013 applied. Owner output of 2026-12-05 shows 0011, 0012, 0013 applied (matches `DEPLOY_NOW_9dcd1a3_part2.md` line 15).

## 3. Public checks

```bash
curl -s https://communities.usamif.com/api/v1/health
for u in https://communities.usamif.com/ https://communities.usamif.com/help https://communities.usamif.com/privacy https://communities.usamif.com/api/v1/hub-content https://communities.usamif.com/api/v1/admin/status https://communities.usamif.com/api/v1/admin/health; do echo "$(curl -s -o /dev/null -w "%{http_code}" $u) $u"; done
```

Expect now: health `200` with `"status":"ok","db":"connected"` and `"gitSha":"f648848cf2eb"`. Already seen by chat-3 on 2026-12-05: health `f648848cf2eb`, `/` 200, `/participation` 200, `/api/v1/admin/status` 401.
Not yet read on live (owner runs the loop above): `200` expected for `/help`, `/privacy`, `/api/v1/hub-content`; `401` expected for `/api/v1/admin/health`.

## 4. Build and tests (laptop, repo root, Node 24)

```bash
npm ci
npm run build
npm test
npm run lint
npm run docs:api
npm run audit:deps
npm run test:e2e
```

Expect: build ends without error; `npm test` all pass (396 at PR 47 per DEPLOY_BATCH, later counts not recorded); lint 0 errors and at most 228 warnings; e2e needs Playwright chromium. CI is `.github/workflows/check.yml`.

## 5. Redeploy record and undo (done 2026-12-05: `6739965` to `f648848`)

This ran on 2026-12-05 14:28 UTC (evidence at the top). Keep it for undo. Sheet used: `usam-ops-status/outputs/communities/DEPLOY_NOW_9dcd1a3_part1.md`, `part2`, `part3`. Run them in order, one block at a time. It replaces the 847777d, 73d42e4 and 6bc5038 sheets. It was run by the owner. The backup folder is `/var/backups/communities-pre-9dcd1a3-20261205-142805`.

1. Part 1: 1A folder owner (`usam`), 1B save live sha to `~/communities-rollback.txt`, 1C runtime and env check (`EVENTS_ENABLED` count must be 0), 1D migrations 0001 to 0010, 1E backup (database dump and app archive in `/var/backups/communities-pre-9dcd1a3-<stamp>`). Stop if any line differs.
2. Part 2: 2A deploy (`install-alongside.sh`, runs `npm ci`, dumps the database, applies 0011 to 0013, builds, restarts). Expect `RESULT 200`. Then 2B migrations, 2C `react-router@7.18.7`, 2D logs.
3. Part 3: 3A health and page codes (above), 3B browser walk, then the Undo block.

Undo (back to `6739965`, from Part 3 of the sheet): stop the service, run `migrate.js down` three times (0013, 0012, 0011), check out the sha in `~/communities-rollback.txt`, `npm ci`, `npm run build:ec2`, `npm prune --omit=dev`, start the service. Expect `RESULT 200` and `6739965de54688e6138148e3dc25bee0fbdbdfca` twice. Fallback: restore `app-release.tgz` from the folder in `~/communities-backup-dir.txt`; restore `db.dump` only if data is damaged.

Env var names only: `MFA_ENCRYPTION_KEY`, `REQUIRE_ADMIN_MFA`, `EVENTS_ENABLED` (keep false), `PAYMENTS_ENABLED` (keep off), optional `EXPORT_MAX_ROWS`, `RATE_LIMIT_EXPORT_PER_HOUR`, `EVENT_RETENTION_DAYS`, `RATE_LIMIT_EVENTS_PER_HOUR`.
