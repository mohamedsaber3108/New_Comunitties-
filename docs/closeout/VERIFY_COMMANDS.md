# Communities: verify commands (2026-12-05)

Live on 2026-12-05 14:06 UTC: `6739965de546`. Main: `9dcd1a3`. Repo: `New_Comunitties-`. Server app folder: `/opt/usam-communities/app`. Service: `usam-communities`. Port 3101.

## 1. Laptop

```bash
git fetch --all --prune
git branch -r --no-merged origin/main
git rev-parse origin/main
```

Expect: no branch listed, and `9dcd1a3fca5f53b314eed196ff846c361173973a` (until a later merge).

## 2. Server

```bash
sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD
sudo -u usam git -C /opt/usam-communities/app fetch --quiet origin main
sudo -u usam git -C /opt/usam-communities/app rev-parse origin/main
```

Expect before deploy: `6739965de54688e6138148e3dc25bee0fbdbdfca`, then `9dcd1a3fca5f53b314eed196ff846c361173973a`. After deploy both lines match. The saved rollback sha is in `~/communities-rollback.txt`.

Migrations (read only):

```bash
sudo -u usam bash -c "set -a; . /etc/usam-communities/env; set +a; cd /opt/usam-communities/app; /opt/usam-communities/node/bin/node server/migrate.js status"
```

Expect (matches `DEPLOY_NOW_9dcd1a3_part1.md` line 52 and part 2 line 15): before deploy 0001 to 0010 applied. After deploy 0001 to 0013 applied.

## 3. Public checks

```bash
curl -s https://communities.usamif.com/api/v1/health
for u in https://communities.usamif.com/ https://communities.usamif.com/help https://communities.usamif.com/privacy https://communities.usamif.com/api/v1/hub-content https://communities.usamif.com/api/v1/admin/status https://communities.usamif.com/api/v1/admin/health; do echo "$(curl -s -o /dev/null -w "%{http_code}" $u) $u"; done
```

Expect now: health `200` with `"status":"ok","db":"connected"` and `"gitSha":"6739965de546"`. After deploy `"gitSha":"9dcd1a3fca5f"`.
After deploy: `200` for `/`, `/help`, `/privacy`, `/api/v1/hub-content`; `401` for both admin addresses. Before deploy `/help` and `/api/v1/hub-content` may answer differently, because they come from PRs 48 and 55 (not live yet; expected codes before deploy were not checked).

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

## 5. Redeploy (live `6739965` to main `9dcd1a3`)

Newest sheet that covers it: `usam-ops-status/outputs/communities/DEPLOY_NOW_9dcd1a3_part1.md`, `part2`, `part3`. Run them in order, one block at a time. It replaces the 847777d, 73d42e4 and 6bc5038 sheets. Nothing in it was run on a server when written.

1. Part 1: 1A folder owner (`usam`), 1B save live sha to `~/communities-rollback.txt`, 1C runtime and env check (`EVENTS_ENABLED` count must be 0), 1D migrations 0001 to 0010, 1E backup (database dump and app archive in `/var/backups/communities-pre-9dcd1a3-<stamp>`). Stop if any line differs.
2. Part 2: 2A deploy (`install-alongside.sh`, runs `npm ci`, dumps the database, applies 0011 to 0013, builds, restarts). Expect `RESULT 200`. Then 2B migrations, 2C `react-router@7.18.7`, 2D logs.
3. Part 3: 3A health and page codes (above), 3B browser walk, then the Undo block.

Undo (back to `6739965`, from Part 3 of the sheet): stop the service, run `migrate.js down` three times (0013, 0012, 0011), check out the sha in `~/communities-rollback.txt`, `npm ci`, `npm run build:ec2`, `npm prune --omit=dev`, start the service. Expect `RESULT 200` and `6739965de54688e6138148e3dc25bee0fbdbdfca` twice. Fallback: restore `app-release.tgz` from the folder in `~/communities-backup-dir.txt`; restore `db.dump` only if data is damaged.

Env var names only: `MFA_ENCRYPTION_KEY`, `REQUIRE_ADMIN_MFA`, `EVENTS_ENABLED` (keep false), `PAYMOB_ENABLED` (keep off), optional `EXPORT_MAX_ROWS`, `RATE_LIMIT_EXPORT_PER_HOUR`, `EVENT_RETENTION_DAYS`, `RATE_LIMIT_EVENTS_PER_HOUR`.
