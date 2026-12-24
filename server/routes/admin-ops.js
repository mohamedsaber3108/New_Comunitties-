// Admin ops (spec section 7 items 14 and 17; migration 0025_admin_ops). Server only.
//   GET  /api/v1/admin/ops/backups                       super_admin  files in BACKUP_DIR + recent runs
//   POST /api/v1/admin/ops/backups/run                   super_admin  "Back up now" (202, one at a time)
//   POST /api/v1/admin/ops/backups/:backupId/download          super_admin  MFA enrolled + step-up + reason, audited, streamed (403 mfa_required without MFA)
//   POST /api/v1/admin/ops/backups/:backupId/request-restore   super_admin  MFA enrolled + step-up, two-person approval ONLY
//   GET  /api/v1/admin/ops/jobs                          admin+       scheduled jobs and their last run
//   POST /api/v1/admin/ops/jobs/:name/run                super_admin  allow-listed housekeeping job, audited
//   GET  /api/v1/admin/ops/logs                          super_admin  last 500 warn/error entries (redacted)
//   POST /api/v1/admin/audit/export                      admin+       CSV, reason + step-up (password if no MFA), 90 day cap
//   GET  /api/v1/admin/ops/events-summary                admin+       product event counts, cells under 5 masked
//
// Rules:
//   - The app NEVER restores a database. A restore request only creates a
//     two-person approval (action restore_backup); approving it records the
//     second person's decision and nothing else. The owner runs
//     deploy/restore-db.sh on the server.
//   - A backup is addressed by id (the file name without ".dump"). The id is
//     matched against the directory listing, so no request text ever becomes a
//     path. Only files named like deploy/backup-db.sh output are listed.
//   - "Back up now" starts deploy/backup-db.sh with a FIXED argument list and no
//     shell. Nothing from the request reaches the command line or environment.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { pipeline } from "node:stream";
import { BackupRun } from "../db.js";
import { createLimiter } from "../ratelimit.js";
import { listScheduled, runScheduledNow } from "../jobs.js";
import { logger, recentLogs, RING_SIZE } from "../logger.js";
import { redact } from "../redact.js";
import { buildSummary } from "../events.js";
import { maskCount } from "../analytics.js";
import { csvLine } from "./admin-user-actions.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BACKUP_SCRIPT = path.resolve(HERE, "../../deploy/backup-db.sh");
export const BACKUP_NAME_RE = /^usam-\d{8}T\d{6}Z\.dump$/;
export const BACKUP_ID_RE = /^usam-\d{8}T\d{6}Z$/;
export const BACKUP_TIMEOUT_MS = 10 * 60 * 1000;
export const BACKUP_LIST_MAX = 200;
export const RUN_NOW_JOBS = Object.freeze(["housekeeping"]);
export const AUDIT_EXPORT_MAX_DAYS = 90;
export const AUDIT_EXPORT_MAX_ROWS = 20000;
const DAY = 86_400_000;

// Same default folder as deploy/backup-db.sh.
export const backupDir = () => path.resolve(process.env.BACKUP_DIR || "/var/backups/usam-communities");

// ---- Pure helpers (exported for tests) ---------------------------------------
// "usam-20261223T180000Z" -> Date (UTC), or null.
export function stampOf(name) {
  const m = /^usam-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(name);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}

// Regular files in `dir` that match the backup naming. Symlinks, folders and
// every other name are ignored. Newest first.
export async function listBackups(dir = backupDir()) {
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return { dirOk: false, items: [] };
  }
  const out = [];
  for (const e of entries) {
    if (!e.isFile() || !BACKUP_NAME_RE.test(e.name)) continue;
    try {
      const st = await fs.promises.stat(path.join(dir, e.name));
      out.push({ id: e.name.slice(0, -5), file: e.name, sizeBytes: st.size, createdAt: (stampOf(e.name) || st.mtime).toISOString() });
    } catch {
      /* removed while listing */
    }
  }
  out.sort((a, b) => (a.file < b.file ? 1 : -1));
  return { dirOk: true, items: out.slice(0, BACKUP_LIST_MAX) };
}

// The backup with this id, or null. The path comes from the directory listing,
// never from `id`, and an id that is not exactly a backup name is refused first.
export async function findBackup(id, dir = backupDir()) {
  if (typeof id !== "string" || !BACKUP_ID_RE.test(id)) return null;
  const { items } = await listBackups(dir);
  const hit = items.find((b) => b.id === id);
  return hit ? { ...hit, fullPath: path.join(dir, hit.file) } : null;
}

// The exact operator command. It is shown, never run by the app.
export const restoreCommand = (fullPath) => `./deploy/restore-db.sh ${fullPath} postgres://USER:PASSWORD@HOST:5432/usam_restore_check`;

// Counts 1 to 4 are shown as "<5" (like the product funnel). When any day is
// masked the total is hidden too ("<5" or "5+"), or it could be subtracted back.
export function maskSummary(summary) {
  if (!summary.enabled) return summary;
  const cell = (n) => (n > 0 ? maskCount(n) : 0);
  return {
    ...summary,
    minCell: 5,
    items: summary.items.map((it) => {
      const byDay = it.byDay.map((d) => ({ day: d.day, count: cell(d.count) }));
      const masked = byDay.some((d) => typeof d.count === "string");
      const total = masked || it.total < 5 ? (it.total === 0 ? 0 : it.total < 5 ? "<5" : "5+") : it.total;
      return { name: it.name, total, byDay };
    }),
  };
}

// "YYYY-MM-DD" -> start of that UTC day, or null.
const dayStart = (s) => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
};
// Whole days covered by from..to inclusive, or null for a bad or reversed range.
export function auditRange(from, to) {
  const a = dayStart(from);
  const b = dayStart(to);
  if (!a || !b || b < a) return null;
  return { from: a, to: new Date(b.getTime() + DAY - 1), days: Math.round((b - a) / DAY) + 1 };
}

// ---- Backup runner (replaceable in tests) ------------------------------------
// The only variables deploy/backup-db.sh (and pg_dump / aws s3 cp) read. The
// child gets these and nothing else, so app secrets (session keys, payment or
// mail credentials, MFA key) never reach it.
const BACKUP_ENV_KEYS = [
  "PATH", "HOME", "LANG", "LC_ALL", "TZ", "TMPDIR",
  "BACKUP_KEEP_DAYS", "BACKUP_S3_URI",
  "DATABASE_URL", "DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD", "DB_SSL", "DB_SSL_CA",
  "PGSSLMODE", "PGSSLROOTCERT", "PGCONNECT_TIMEOUT",
  "AWS_PROFILE", "AWS_REGION", "AWS_DEFAULT_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN",
  "AWS_SHARED_CREDENTIALS_FILE", "AWS_CONFIG_FILE", "AWS_ENDPOINT_URL",
];
export function backupEnv(dir, source = process.env) {
  const env = {};
  for (const k of BACKUP_ENV_KEYS) if (typeof source[k] === "string") env[k] = source[k];
  env.BACKUP_DIR = dir;
  return env;
}
export function execBackup(dir) {
  return new Promise((resolve, reject) => {
    // Fixed command and arguments, no shell. The folder is the one setting the
    // script reads; it comes from the server environment, not from a request.
    execFile("bash", [backupHooks.script], { env: backupEnv(dir), timeout: BACKUP_TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return reject(Object.assign(new Error(err.killed ? "backup_timeout" : "backup_failed"), { detail: String(stderr || stdout || err.message) }));
      const m = /OK: (usam-\d{8}T\d{6}Z\.dump) \((\d+) bytes/.exec(String(stdout));
      if (!m) return reject(Object.assign(new Error("backup_failed"), { detail: "no_result_line" }));
      resolve({ file: m[1], sizeBytes: Number(m[2]) });
    });
  });
}
// `script` is replaceable only so a test can run the real execBackup with a stub.
export const backupHooks = { runner: execBackup, script: BACKUP_SCRIPT, pending: null };
// Replaceable in tests (the row cap of an audit export).
export const exportLimits = { maxRows: AUDIT_EXPORT_MAX_ROWS };
let backupLock = false;

export function registerAdminOpsRoutes(app, deps) {
  const { auth, admin, fail, audit, denyStaff, User, AuditLog, Op } = deps;
  const needSuper = (req, res) => (req.user.role === "super_admin" ? true : (denyStaff(req, res, "super_admin_required"), false));
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});
  const stepUp = async (req, res) => {
    if (!deps.stepUp) return fail(res, 500, "step_up_unavailable"), false;
    if (!req.body || typeof req.body !== "object") req.body = {};
    return deps.stepUp(req, res);
  };
  // A full database dump (or a restore request) is never released on a password
  // alone: the actor must have two-step verification enrolled.
  const needMfa = (req, res) => (req.user.mfaEnabledAt ? true : (fail(res, 403, "mfa_required"), false));
  const reasonOf = (req) => {
    const r = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    return r.length >= 10 && r.length <= 400 ? r : "";
  };
  // Audit export: step-up when the actor has MFA enrolled, otherwise password re-entry.
  const exportStepUp = async (req, res) => {
    if (req.user.mfaEnabledAt) return stepUp(req, res);
    const pw = typeof req.body?.password === "string" ? req.body.password : "";
    if (!pw || !deps.bcrypt || !(await deps.bcrypt.compare(pw, req.user.passwordHash))) return fail(res, 401, "invalid_credentials"), false;
    return true;
  };
  const limiter = (name, windowMs, max) => createLimiter({ name, windowMs, max, key: (req) => `u:${req.user?.id || req.ip}` });
  const runLimit = limiter("ops_backup_run", 10 * 60_000, 3);
  const downloadLimit = limiter("ops_backup_download", 10 * 60_000, 5);
  const requestLimit = limiter("ops_restore_request", 10 * 60_000, 5);
  const jobLimit = limiter("ops_job_run", 10 * 60_000, 10);
  const exportLimit = limiter("ops_audit_export", 10 * 60_000, 10);
  const readLimit = limiter("ops_read", 60_000, 120);

  // ---- Backups ---------------------------------------------------------------
  async function expireStaleRuns() {
    const cutoff = new Date(Date.now() - BACKUP_TIMEOUT_MS - 60_000);
    await BackupRun.update({ status: "failed", error: "interrupted", finishedAt: new Date() }, { where: { status: "running", startedAt: { [Op.lt]: cutoff } } });
  }
  const runView = (r, names) => ({
    id: r.id,
    status: r.status,
    file: r.file || null,
    sizeBytes: r.sizeBytes === null || r.sizeBytes === undefined ? null : Number(r.sizeBytes),
    error: r.error || "",
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    startedBy: names.get(r.startedById) || null,
  });

  app.get("/api/v1/admin/ops/backups", auth, admin, readLimit, async (req, res, next) => {
    try {
      if (!needSuper(req, res)) return;
      await expireStaleRuns();
      const dir = backupDir();
      const { dirOk, items } = await listBackups(dir);
      const runs = await BackupRun.findAll({ order: [["startedAt", "DESC"]], limit: 20 });
      const ids = [...new Set(runs.map((r) => r.startedById))];
      const users = ids.length ? await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ["id", "name"] }) : [];
      const names = new Map(users.map((u) => [u.id, { id: u.id, name: u.name }]));
      res.json({
        dir,
        dirOk,
        running: backupLock || runs.some((r) => r.status === "running"),
        items: items.map((b) => ({ id: b.id, file: b.file, sizeBytes: b.sizeBytes, createdAt: b.createdAt, restoreCommand: restoreCommand(path.join(dir, b.file)) })),
        runs: runs.map((r) => runView(r, names)),
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/ops/backups/run", auth, admin, runLimit, async (req, res, next) => {
    try {
      if (!needSuper(req, res)) return;
      // Claim the lock BEFORE the first await, so two simultaneous requests
      // cannot both pass the check.
      if (backupLock) return fail(res, 409, "backup_running");
      backupLock = true;
      let run;
      try {
        await expireStaleRuns();
        if ((await BackupRun.count({ where: { status: "running" } })) > 0) {
          backupLock = false;
          return fail(res, 409, "backup_running");
        }
        run = await BackupRun.create({ startedById: req.user.id, status: "running", startedAt: new Date() });
        await audit(req, "backup_run", "backup", run.id, { phase: "start" });
      } catch (e) {
        backupLock = false;
        throw e;
      }
      const dir = backupDir();
      backupHooks.pending = (async () => {
        let patch;
        try {
          const out = await backupHooks.runner(dir);
          patch = { status: "ok", file: String(out.file).slice(0, 120), sizeBytes: out.sizeBytes ?? null };
        } catch (e) {
          patch = { status: e.message === "backup_timeout" ? "timeout" : "failed", error: redact(String(e.detail || e.message).slice(0, 2000)).slice(0, 500) };
          logger.warn("backup.failed", { id: run.id, status: patch.status, error: patch.error });
        }
        try {
          await BackupRun.update({ ...patch, finishedAt: new Date() }, { where: { id: run.id } });
          await audit(req, "backup_run", "backup", run.id, { phase: "end", status: patch.status, file: patch.file || null, sizeBytes: patch.sizeBytes ?? null });
        } catch {
          /* the row stays "running" and expires; nothing else to do here */
        } finally {
          backupLock = false;
        }
      })();
      res.status(202).json({ id: run.id, status: "running" });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/ops/backups/:backupId/download", auth, admin, downloadLimit, async (req, res, next) => {
    try {
      if (!needSuper(req, res)) return;
      if (!needMfa(req, res)) return;
      const reason = reasonOf(req);
      if (!reason) return fail(res, 400, "reason_required");
      if (!(await stepUp(req, res))) return;
      const b = await findBackup(req.params.backupId);
      if (!b) return fail(res, 404, "not_found");
      // Audit first: a download that cannot be recorded does not start.
      await audit(req, "backup_download", "backup", b.id, { file: b.file, sizeBytes: b.sizeBytes, reason });
      res.set({
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${b.file}"`,
        "Content-Length": String(b.sizeBytes),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      pipeline(fs.createReadStream(b.fullPath), res, () => {});
    } catch (e) {
      next(e);
    }
  });

  // Creates a two-person approval. Nothing is restored or executed here.
  app.post("/api/v1/admin/ops/backups/:backupId/request-restore", auth, admin, requestLimit, async (req, res, next) => {
    try {
      if (!needSuper(req, res)) return;
      if (!needMfa(req, res)) return;
      if (!(await stepUp(req, res))) return;
      const b = await findBackup(req.params.backupId);
      if (!b) return fail(res, 404, "not_found");
      if (!deps.requestApproval) return fail(res, 500, "approvals_unavailable");
      await deps.requestApproval(req, res, { action: "restore_backup", targetType: "backup", targetId: b.id, payload: { file: b.file, sizeBytes: b.sizeBytes } });
    } catch (e) {
      next(e);
    }
  });

  // ---- Job scheduler -----------------------------------------------------------
  app.get("/api/v1/admin/ops/jobs", auth, admin, readLimit, (req, res) => {
    res.json({
      runNowAllowed: RUN_NOW_JOBS,
      items: listScheduled().map((j) => ({
        name: j.name,
        intervalMs: j.intervalMs,
        running: j.running,
        lastStartedAt: j.lastStartedAt,
        lastFinishedAt: j.lastFinishedAt,
        lastStatus: j.lastStatus,
        lastError: redact(j.lastError),
        lastResult: j.lastResult === null || j.lastResult === undefined ? j.lastResult : redact(String(j.lastResult).slice(0, 2000)),
        nextRunAt: j.nextRunAt,
        canRunNow: RUN_NOW_JOBS.includes(j.name),
      })),
    });
  });

  app.post("/api/v1/admin/ops/jobs/:name/run", auth, admin, jobLimit, async (req, res, next) => {
    try {
      if (!needSuper(req, res)) return;
      const name = String(req.params.name);
      // The allow-list is checked first, so the answer never depends on what else exists.
      if (!RUN_NOW_JOBS.includes(name)) return fail(res, 403, "job_not_allowed");
      let result;
      try {
        result = await runScheduledNow(name);
      } catch (e) {
        if (e.message === "job_running") return fail(res, 409, "job_running");
        if (String(e.message).startsWith("unknown_task")) return fail(res, 404, "not_found");
        await audit(req, "job_run_now", "job", name, { status: "failed", error: redact(e.message).slice(0, 200) });
        return fail(res, 500, "job_failed");
      }
      const summary = redact(String(JSON.stringify(result ?? null)).slice(0, 2000)).slice(0, 300);
      await audit(req, "job_run_now", "job", name, { status: "ok", result: summary });
      res.json({ ok: true, result: summary });
    } catch (e) {
      next(e);
    }
  });

  // ---- Error log viewer (read-only) ---------------------------------------------
  app.get("/api/v1/admin/ops/logs", auth, admin, readLimit, (req, res) => {
    if (!needSuper(req, res)) return;
    const level = typeof req.query.level === "string" ? req.query.level : "";
    if (level && !["warn", "error"].includes(level)) return fail(res, 400, "invalid_level");
    const q = typeof req.query.q === "string" ? req.query.q.slice(0, 100) : "";
    const limit = Math.min(RING_SIZE, Math.max(1, Number.parseInt(req.query.limit, 10) || 200));
    res.json({ bufferSize: RING_SIZE, note: "Last warn and error entries since the server started. Emails and tokens are removed.", items: recentLogs({ level, q, limit }) });
  });

  // ---- Audit log CSV export ------------------------------------------------------
  app.post("/api/v1/admin/audit/export", auth, admin, exportLimit, async (req, res, next) => {
    try {
      const b = body(req);
      const reason = typeof b.reason === "string" ? b.reason.trim() : "";
      if (reason.length < 10 || reason.length > 400) return fail(res, 400, "reason_required");
      const range = auditRange(b.from, b.to);
      if (!range) return fail(res, 400, "invalid_date_range");
      if (range.days > AUDIT_EXPORT_MAX_DAYS) return fail(res, 400, "range_too_long_90");
      // The audit trail holds other staff's actions, IPs and request ids: the
      // actor proves themselves again (step-up with MFA, password otherwise).
      if (!(await exportStepUp(req, res))) return;
      const where = { createdAt: { [Op.gte]: range.from, [Op.lte]: range.to } };
      const count = await AuditLog.count({ where });
      if (count > exportLimits.maxRows) return fail(res, 400, "export_too_large");
      const rows = await AuditLog.findAll({
        where,
        include: [{ model: User, attributes: ["id", "name", "role"] }],
        order: [["createdAt", "ASC"], ["id", "ASC"]],
        limit: exportLimits.maxRows,
      });
      // Admins get e-mails and tokens inside details removed; a super_admin gets them as stored.
      const detail = (v) => (req.user.role === "super_admin" ? v || "" : redact(v || ""));
      const lines = [csvLine(["createdAt", "id", "action", "subjectType", "subjectId", "details", "actorId", "actorName", "actorRole"])];
      for (const r of rows)
        lines.push(csvLine([r.createdAt, r.id, r.action, r.subjectType, r.subjectId, detail(r.details), r.UserId || "", r.User?.name || "", r.User?.role || ""]));
      await audit(req, "audit_export", "audit", `${b.from}..${b.to}`, { reason, from: b.from, to: b.to, rows: rows.length });
      res.set({
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="audit-${b.from}_to_${b.to}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.send(`${lines.join("\r\n")}\r\n`);
    } catch (e) {
      next(e);
    }
  });

  // ---- Events summary (masked) ------------------------------------------------------
  app.get("/api/v1/admin/ops/events-summary", auth, admin, readLimit, async (req, res, next) => {
    try {
      const days = Number.parseInt(req.query.days, 10);
      if (![7, 30].includes(days)) return fail(res, 400, "invalid_period");
      res.json(maskSummary(await buildSummary(days)));
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAdminOpsRoutes };
