// Admin ops (spec 7 items 14 and 17; migration 0025): backups (list, run now,
// download with step-up, restore request only), job scheduler run-now
// allow-list, error log viewer redaction, audit CSV export, events summary.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
process.env.MFA_ENCRYPTION_KEY = "ab".repeat(32);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-adminops-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");
const backups = path.join(temp, "backups");
fs.mkdirSync(backups);
process.env.BACKUP_DIR = backups;

const { initDb, sequelize, User, AuditLog, ApprovalRequest, BackupRun } = await import("./db.js");
const { default: app } = await import("./index.js");
const { generateRecoveryCodes, encryptSecret, base32Encode } = await import("./mfa.js");
const ops = await import("./routes/admin-ops.js");
const { registerScheduled } = await import("./jobs.js");
const { logger, recentLogs, clearRecentLogs } = await import("./logger.js");
const { redact } = await import("./redact.js");

let server, base;
const cookies = {};
const ids = {};
const codes = {};
const PW = "abcdef1234";
async function raw(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined || method === "GET" ? undefined : JSON.stringify(body),
  });
  const buf = Buffer.from(await r.arrayBuffer());
  const text = buf.toString("utf8");
  let json = {};
  try { json = JSON.parse(text); } catch { /* csv or binary */ }
  return { status: r.status, body: json, text, buf, headers: r.headers, cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function mk(key, role) {
  const email = `${key}@example.test`;
  const r = await signupLogin((route, method, body, cookie) => raw(route, method, body, cookie), { name: "User " + key, email, password: PW, persona: "launchpad" });
  if (role !== "member") await User.update({ role }, { where: { email } });
  cookies[key] = r.cookie;
  ids[key] = (await User.findOne({ where: { email } })).id;
}
async function enrolMfa(key) {
  const { codes: list, hashes } = generateRecoveryCodes(40);
  codes[key] = list;
  await User.update({ mfaEnabledAt: new Date(), mfaSecretEnc: encryptSecret(base32Encode(crypto.randomBytes(20))), mfaRecoveryHashes: JSON.stringify(hashes) }, { where: { id: ids[key] } });
}
const su = (key) => ({ password: PW, code: codes[key].shift() });
const as = (key) => (route, method = "GET", body) => raw(route, method, body, cookies[key]);
const SA = as("sa"), SA2 = as("sa2"), AD = as("ad"), MEM = as("mem");
const ID1 = "usam-20260101T000000Z";
const ID2 = "usam-20260102T000000Z";
const today = new Date().toISOString().slice(0, 10);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, role] of [["sa", "super_admin"], ["sa2", "super_admin"], ["ad", "admin"], ["mem", "member"]]) await mk(k, role);
  for (const k of ["sa", "sa2"]) await enrolMfa(k);
  fs.writeFileSync(path.join(backups, `${ID1}.dump`), "A".repeat(2000));
  fs.writeFileSync(path.join(backups, `${ID2}.dump`), "B".repeat(3000));
  fs.writeFileSync(path.join(backups, "notes.txt"), "not a backup");
  fs.writeFileSync(path.join(backups, "usam-bad.dump"), "bad name");
  fs.writeFileSync(path.join(backups, "usam-20260103T000000Z.dump.tmp"), "partial");
  fs.mkdirSync(path.join(backups, "usam-20260104T000000Z.dump"));
  fs.symlinkSync("/etc/hostname", path.join(backups, "usam-20260105T000000Z.dump"));
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("permissions: anonymous 401, member 403, admin 403 on super_admin routes", async () => {
  const anon = (route, method = "GET") => raw(route, method);
  for (const [m, r] of [["GET", "/admin/ops/backups"], ["POST", "/admin/ops/backups/run"], ["GET", "/admin/ops/logs"], ["GET", "/admin/ops/jobs"], ["POST", "/admin/audit/export"], ["GET", "/admin/ops/events-summary?days=7"]])
    assert.equal((await anon(r, m)).status, 401, `${m} ${r}`);
  for (const [m, r] of [["GET", "/admin/ops/backups"], ["POST", "/admin/ops/backups/run"], ["GET", "/admin/ops/jobs"], ["GET", "/admin/ops/logs"]])
    assert.equal((await MEM(r, m)).status, 403, `member ${m} ${r}`);
  for (const [m, r] of [["GET", "/admin/ops/backups"], ["POST", "/admin/ops/backups/run"], ["GET", "/admin/ops/logs"], ["POST", `/admin/ops/backups/${ID1}/download`], ["POST", `/admin/ops/backups/${ID1}/request-restore`], ["POST", "/admin/ops/jobs/housekeeping/run"]])
    assert.equal((await AD(r, m, {})).status, 403, `admin ${m} ${r}`);
  assert.equal((await AD("/admin/ops/jobs")).status, 200);
});

test("backup list: only files named like backup-db.sh output, with size and date", async () => {
  const r = await SA("/admin/ops/backups");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items.map((b) => b.id), [ID2, ID1]);
  assert.equal(r.body.items[1].sizeBytes, 2000);
  assert.equal(r.body.items[1].createdAt, "2026-01-01T00:00:00.000Z");
  assert.ok(r.body.items[0].restoreCommand.startsWith("./deploy/restore-db.sh "));
  assert.equal(r.body.dirOk, true);
});

test("path traversal is impossible: the id is matched, never joined into a path", async () => {
  for (const bad of ["..%2F..%2Fetc%2Fpasswd", "usam-20260101T000000Z%2F..%2Fx", "usam-20260101T000000Z.dump", "..", "%2e%2e", "usam-20260105T000000Z", "usam-20260104T000000Z", "usam-bad", "notes"]) {
    const r = await SA(`/admin/ops/backups/${bad}/download`, "POST", su("sa"));
    assert.ok([404, 400].includes(r.status), `${bad} -> ${r.status}`);
    assert.ok(!r.text.includes("not a backup"));
  }
  assert.equal(await ops.findBackup("../../etc/passwd", backups), null);
  assert.equal(await ops.findBackup(`${ID1}/../../x`, backups), null);
  assert.equal(await ops.findBackup(undefined, backups), null);
  assert.equal(await ops.findBackup("usam-20260105T000000Z", backups), null, "symlink is not listed");
  assert.ok(await ops.findBackup(ID1, backups));
  assert.equal(await ops.findBackup("usam-20260109T000000Z", backups), null);
  assert.ok(!/shell\s*:/.test(fs.readFileSync(new URL("./routes/admin-ops.js", import.meta.url), "utf8")), "no shell option");
  assert.ok(fs.readFileSync(new URL("./routes/admin-ops.js", import.meta.url), "utf8").includes('import { execFile } from "node:child_process";'), "only execFile (no shell) is imported");
});

test("download needs step-up, streams the file and is audited", async () => {
  const no = await SA(`/admin/ops/backups/${ID1}/download`, "POST", {});
  assert.equal(no.status, 401);
  const wrong = await SA(`/admin/ops/backups/${ID1}/download`, "POST", { password: "wrongpass99", code: codes.sa[0] });
  assert.equal(wrong.status, 401);
  assert.equal(await AuditLog.count({ where: { action: "backup_download", subjectId: ID1 } }), 0);
  const ok = await SA(`/admin/ops/backups/${ID1}/download`, "POST", su("sa"));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "application/octet-stream");
  assert.match(ok.headers.get("content-disposition"), /attachment; filename="usam-20260101T000000Z\.dump"/);
  assert.equal(ok.buf.length, 2000);
  const row = await AuditLog.findOne({ where: { action: "backup_download", subjectId: ID1 } });
  assert.ok(row);
  assert.equal(row.UserId, ids.sa);
  assert.equal((await SA(`/admin/ops/backups/usam-20260110T000000Z/download`, "POST", su("sa"))).status, 404);
});

test("back up now: one at a time, result recorded, fixed folder passed to the runner", async () => {
  const calls = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const original = ops.backupHooks.runner;
  ops.backupHooks.runner = async (dir) => {
    calls.push(dir);
    await gate;
    return { file: "usam-20260106T000000Z.dump", sizeBytes: 4321 };
  };
  try {
    const first = await SA("/admin/ops/backups/run", "POST", { dir: "/etc", file: "x; rm", args: ["--evil"] });
    assert.equal(first.status, 202);
    assert.equal(first.body.status, "running");
    const second = await SA2("/admin/ops/backups/run", "POST", {});
    assert.equal(second.status, 409);
    assert.equal(second.body.error, "backup_running");
    assert.equal(calls.length, 1, "the second request did not start a run");
    assert.deepEqual(calls, [path.resolve(backups)], "request body never reaches the runner");
    assert.equal((await SA("/admin/ops/backups")).body.running, true);
    release();
    await ops.backupHooks.pending;
    const run = await BackupRun.findByPk(first.body.id);
    assert.equal(run.status, "ok");
    assert.equal(run.file, "usam-20260106T000000Z.dump");
    assert.equal(Number(run.sizeBytes), 4321);
    assert.equal(run.startedById, ids.sa);
    assert.ok(run.finishedAt);
    assert.equal(await AuditLog.count({ where: { action: "backup_run", subjectId: run.id } }), 2);
    // The lock is free again; a failing run is recorded as failed with a redacted error.
    ops.backupHooks.runner = async () => {
      throw Object.assign(new Error("backup_failed"), { detail: "pg_dump: error postgres://usam:hunter2pass@db.internal:5432/x user a@b.example" });
    };
    const third = await SA("/admin/ops/backups/run", "POST", {});
    assert.equal(third.status, 202);
    await ops.backupHooks.pending;
    const failed = await BackupRun.findByPk(third.body.id);
    assert.equal(failed.status, "failed");
    assert.ok(!failed.error.includes("hunter2pass") && !failed.error.includes("a@b.example"), failed.error);
    const list = await SA("/admin/ops/backups");
    assert.equal(list.body.running, false);
    assert.equal(list.body.runs[0].status, "failed");
  } finally {
    ops.backupHooks.runner = original;
  }
});

test("restore request only creates a two-person approval; nothing runs", async () => {
  let ran = 0;
  const original = ops.backupHooks.runner;
  ops.backupHooks.runner = async () => { ran++; return { file: "x", sizeBytes: 1 }; };
  const before = fs.readdirSync(backups).sort();
  try {
    const noStep = await SA(`/admin/ops/backups/${ID2}/request-restore`, "POST", { reason: "restore drill for the quarter" });
    assert.equal(noStep.status, 401);
    const noReason = await SA(`/admin/ops/backups/${ID2}/request-restore`, "POST", { ...su("sa"), reason: "short" });
    assert.equal(noReason.status, 400);
    const req = await SA(`/admin/ops/backups/${ID2}/request-restore`, "POST", { ...su("sa"), reason: "restore drill for the quarter" });
    assert.equal(req.status, 201);
    const row = await ApprovalRequest.findByPk(req.body.id);
    assert.equal(row.action, "restore_backup");
    assert.equal(row.targetType, "backup");
    assert.equal(row.targetId, ID2);
    assert.equal(row.status, "pending");
    assert.equal(row.executedAt, null);
    assert.equal((await SA(`/admin/ops/backups/${ID2}/request-restore`, "POST", { ...su("sa"), reason: "restore drill again please" })).status, 409);
    assert.equal((await SA(`/admin/ops/backups/usam-20260110T000000Z/request-restore`, "POST", { ...su("sa"), reason: "restore drill for the quarter" })).status, 404);
    // Same person cannot approve; a different super_admin can, and it still only records a decision.
    assert.equal((await SA(`/admin/approvals/${row.id}/approve`, "POST", {})).status, 403);
    const ap = await SA2(`/admin/approvals/${row.id}/approve`, "POST", { note: "ok" });
    assert.equal(ap.status, 200);
    assert.equal(ap.body.grant, true);
    assert.equal(ran, 0, "no backup or restore process was started");
    assert.deepEqual(fs.readdirSync(backups).sort(), before, "no file was touched");
    assert.equal(await BackupRun.count({ where: { status: "running" } }), 0);
  } finally {
    ops.backupHooks.runner = original;
  }
});

test("job scheduler: list for admin, run-now only for allow-listed jobs, audited", async () => {
  let housekeepingRuns = 0;
  let paymentRuns = 0;
  registerScheduled("housekeeping", 24 * 3600_000, async () => { housekeepingRuns++; return { sessions: 2 }; });
  registerScheduled("payment_maintenance", 15 * 60_000, async () => { paymentRuns++; return {}; });
  const list = await AD("/admin/ops/jobs");
  assert.equal(list.status, 200);
  const hk = list.body.items.find((j) => j.name === "housekeeping");
  assert.equal(hk.canRunNow, true);
  assert.equal(hk.running, false);
  assert.equal(hk.intervalMs, 24 * 3600_000);
  assert.equal(list.body.items.find((j) => j.name === "payment_maintenance").canRunNow, false);
  for (const name of ["payment_maintenance", "notification_digests", "event_reminders", "nope", "..%2Fx"]) {
    const r = await SA(`/admin/ops/jobs/${name}/run`, "POST", {});
    assert.equal(r.status, 403, name);
    assert.equal(r.body.error, "job_not_allowed");
  }
  assert.equal(paymentRuns, 0);
  assert.equal((await AD("/admin/ops/jobs/housekeeping/run", "POST", {})).status, 403);
  const ok = await SA("/admin/ops/jobs/housekeeping/run", "POST", {});
  assert.equal(ok.status, 200);
  assert.equal(housekeepingRuns, 1);
  const after = (await SA("/admin/ops/jobs")).body.items.find((j) => j.name === "housekeeping");
  assert.equal(after.lastStatus, "ok");
  assert.equal(after.lastResult, '{"sessions":2}');
  assert.ok(after.lastFinishedAt);
  const row = await AuditLog.findOne({ where: { action: "job_run_now", subjectId: "housekeeping" } });
  assert.ok(row);
  assert.equal(row.UserId, ids.sa);
});

test("redaction removes emails and tokens; the log viewer filters and is read-only", async () => {
  assert.equal(redact("mail person@example.test now"), "mail [email] now");
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl";
  assert.ok(!redact(`auth ${jwt}`).includes("eyJ"));
  assert.ok(!redact("Authorization: Bearer abcdef1234567890xyz").includes("abcdef1234567890xyz"));
  assert.ok(!redact('{"password":"hunter2pass","x":1}').includes("hunter2pass"));
  assert.ok(!redact("token=abc123def456").includes("abc123def456"));
  assert.ok(!redact("postgres://usam:hunter2pass@db:5432/x").includes("hunter2pass"));
  assert.ok(!redact("id " + "a1".repeat(20)).includes("a1a1a1a1"));
  const uuid = "123e4567-e89b-12d3-a456-426614174000";
  assert.ok(redact(`request ${uuid}`).includes(uuid), "a UUID stays readable");
  clearRecentLogs();
  logger.info("ops.test.info", { n: 1 });
  logger.warn("ops.test.warn", { email: "person@example.test", sessionToken: "s3cr3tvalue", note: "hello" });
  logger.error("ops.test.error", { error: `fail for ${"f0".repeat(24)} user x@y.example` });
  const all = await SA("/admin/ops/logs");
  assert.equal(all.status, 200);
  assert.equal(all.body.items.length, 2, "info entries are not kept");
  assert.equal(all.body.items[0].level, "error", "newest first");
  const text = JSON.stringify(all.body);
  for (const secret of ["person@example.test", "s3cr3tvalue", "x@y.example", "f0f0f0f0"]) assert.ok(!text.includes(secret), secret);
  assert.ok(text.includes("hello"));
  const warn = await SA("/admin/ops/logs?level=warn");
  assert.deepEqual(warn.body.items.map((e) => e.msg), ["ops.test.warn"]);
  assert.deepEqual((await SA("/admin/ops/logs?q=OPS.TEST.ERR")).body.items.map((e) => e.msg), ["ops.test.error"]);
  assert.equal((await SA("/admin/ops/logs?level=debug")).status, 400);
  assert.equal((await SA("/admin/ops/logs", "POST", {})).status, 404, "read-only: no write route");
  // The buffer holds at most 500 entries.
  for (let i = 0; i < 520; i++) logger.warn(`ops.fill.${i}`);
  assert.equal(recentLogs({ limit: 1000 }).length, 500);
  clearRecentLogs();
});

test("audit export: reason, date range cap of 90 days, formula neutralising, audited", async () => {
  await AuditLog.create({ UserId: ids.sa, action: "=HYPERLINK(1)", subjectType: "x", subjectId: "1", details: "@evil mail ceo@example.test" });
  await AuditLog.create({ UserId: ids.sa, action: "plain_action", subjectType: "x", subjectId: "2", details: "has, comma and \"quote\"" });
  const from = new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10);
  const good = { reason: "quarterly access review", from, to: today };
  assert.equal((await AD("/admin/audit/export", "POST", { from, to: today })).status, 400, "reason is required");
  assert.equal((await AD("/admin/audit/export", "POST", { ...good, reason: "short" })).status, 400);
  assert.equal((await AD("/admin/audit/export", "POST", { ...good, from: "" })).status, 400);
  assert.equal((await AD("/admin/audit/export", "POST", { ...good, from: "2026-13-40" })).status, 400);
  assert.equal((await AD("/admin/audit/export", "POST", { ...good, from: today, to: from })).status, 400, "reversed");
  assert.equal((await MEM("/admin/audit/export", "POST", good)).status, 403);
  const over = await AD("/admin/audit/export", "POST", { ...good, from: "2026-01-01", to: "2026-04-01" });
  assert.equal(over.status, 400);
  assert.equal(over.body.error, "range_too_long_90");
  assert.equal((await AD("/admin/audit/export", "POST", { ...good, from: "2026-01-01", to: "2026-03-31" })).status, 200, "exactly 90 days is allowed");
  assert.equal(ops.auditRange("2026-01-01", "2026-03-31").days, 90);
  assert.equal(ops.auditRange("2026-01-01", "2026-04-01").days, 91);
  const r = await AD("/admin/audit/export", "POST", good);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/csv/);
  assert.match(r.headers.get("content-disposition"), /attachment; filename="audit-/);
  assert.ok(r.text.startsWith("createdAt,id,action,subjectType,subjectId,details,actorId,actorName,actorRole\r\n"));
  assert.ok(r.text.includes(",'=HYPERLINK(1),"), "formula neutralised");
  assert.ok(r.text.includes("'@evil"), "details neutralised");
  assert.ok(!r.text.includes("ceo@example.test"), "an admin gets e-mails removed");
  assert.ok(r.text.includes('"has, comma and ""quote"""'));
  assert.ok(!r.text.includes("sa@example.test"), "actor e-mail is never exported");
  const row = await AuditLog.findOne({ where: { action: "audit_export" }, order: [["createdAt", "DESC"]] });
  assert.equal(row.UserId, ids.ad);
  const d = JSON.parse(row.details);
  assert.equal(d.reason, "quarterly access review");
  assert.equal(d.from, from);
  const sup = await SA("/admin/audit/export", "POST", good);
  assert.ok(sup.text.includes("ceo@example.test"), "a super_admin gets details as stored");
  assert.equal(ops.AUDIT_EXPORT_MAX_DAYS, 90);
});

test("events summary: off state by default and counts under 5 masked", async () => {
  const off = await AD("/admin/ops/events-summary?days=7");
  assert.equal(off.status, 200);
  assert.equal(off.body.enabled, false);
  assert.deepEqual(off.body.items, []);
  assert.equal((await AD("/admin/ops/events-summary?days=9")).status, 400);
  const masked = ops.maskSummary({
    enabled: true,
    items: [
      { name: "a", total: 7, byDay: [{ day: "d1", count: 2 }, { day: "d2", count: 5 }] },
      { name: "b", total: 12, byDay: [{ day: "d1", count: 12 }, { day: "d2", count: 0 }] },
      { name: "c", total: 3, byDay: [{ day: "d1", count: 3 }, { day: "d2", count: 0 }] },
      { name: "d", total: 0, byDay: [{ day: "d1", count: 0 }] },
    ],
  });
  const [a, b, c, dd] = masked.items;
  assert.deepEqual(a.byDay.map((x) => x.count), ["<5", 5]);
  assert.equal(a.total, "5+", "total hidden when a day is masked, so it cannot be subtracted back");
  assert.deepEqual(b.byDay.map((x) => x.count), [12, 0]);
  assert.equal(b.total, 12);
  assert.equal(c.total, "<5");
  assert.equal(dd.total, 0);
});

test("migration 0025 is additive and re-runnable", async () => {
  const m = await import("./migrations/0025_admin_ops.js");
  assert.equal(m.name, "0025_admin_ops");
  const qi = sequelize.getQueryInterface();
  await m.up(qi, (await import("sequelize")).Sequelize);
  await m.up(qi, (await import("sequelize")).Sequelize);
  assert.ok((await qi.describeTable("BackupRuns")).startedById);
});
