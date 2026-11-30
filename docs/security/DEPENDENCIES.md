# Dependency scan and version debts (SEC-05)

`npm run audit:deps` runs `scripts/dep-scan.mjs`. It fails on any high or critical advisory in the production dependencies, and on any moderate or low one that is not explained below. Dev dependencies are listed for information only: they are not installed on the server (`npm prune --omit=dev` in the deploy).

Run it in local CI before each merge, next to `npm test`, `npm run lint` and `npm run build`. If npm cannot run the audit (no network, registry error, npm missing) the scan exits 2: treat that as a failed check, never as clean.

A moderate or low debt is explained only by its own row in the table below (package name in backticks in the first column).

## Version debts (production)

| Package | Severity | Advisory | Why it stays for now | Plan |
|---|---|---|---|---|
| `uuid` (through `sequelize`) | moderate | GHSA-w5hq-g745-h8pq: missing buffer bounds check in v3/v5/v6 when a buffer is passed | The app never calls uuid v3, v5 or v6 with a buffer: no app file imports `uuid` (server/ and src/ have no import of it); ids come from the shared model default `DataTypes.UUIDV4` (server/db.js line 95) and request ids from `crypto.randomUUID()` (server/index.js line 125). The only offered fix is a semver-major change of `sequelize` (npm suggests 3.30.0, an old line), which is a runtime change. | Revisit when sequelize ships a release with uuid 11.1.1 or later; any upgrade is a separate PR with a runtime-change note in DEPLOY_BATCH. |
| `sequelize` | moderate | via `uuid` above | Same as above. | Same as above. |

Read on 2026-11-30 at main e973ae3: production 0 high, 0 critical, 2 moderate.
