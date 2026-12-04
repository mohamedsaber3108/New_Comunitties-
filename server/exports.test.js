// COM-ADM-08 (matrix ADM-13, SEC-04): export centre. Super admin only,
// two-step code asked again (race-safe), reason, audit rows, CSV with no email
// and no free-text details, formula cells quoted (ASCII, full-width, invisible
// prefixes), hourly cap, row cap.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
process.env.MFA_ENCRYPTION_KEY = "a".repeat(64);
// Small caps so the boundary and the hourly cap are cheap to reach.
process.env.EXPORT_MAX_ROWS = "40";
process.env.RATE_LIMIT_EXPORT_PER_HOUR = "3";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-exp-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AuditLog } = await import("./db.js");
const { encryptSecret, newSecret, totpAt, currentStep, generateRecoveryCodes } = await import("./mfa.js");
const { csvCell, toCsv, MAX_ROWS } = await import("./exports.js");
const { resetLimiters } = await import("./ratelimit.js");
const { default: app } = await import("./index.js");

let server, base, secret, recovery;
const c = {};
const id = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  // Raw bytes: fetch text() drops a leading BOM, and the BOM is part of the check.
  const text = Buffer.from(await r.arrayBuffer()).toString("utf8");
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    json = {}; // a CSV answer is not JSON
  }
  return { status: r.status, body: json, text, type: r.headers.get("content-type") || "", disposition: r.headers.get("content-disposition") || "" };
}
async function signup(key, role) {
  const email = `${key}@exp.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  assert.ok(r.status < 300, "signup " + key);
  await User.update({ role: role || "member", username: key }, { where: { email } });
  c[key] = cookie;
  id[key] = (await User.findOne({ where: { email } })).id;
}
const REASON = "Quarterly membership review for the board";
const exp = (who, body) => req("/admin/exports", "POST", { reason: REASON, ...body }, c[who]);
const count = (action) => AuditLog.count({ where: { action } });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await signup("mem");
  await signup("adm", "admin");
  await signup("sup", "super_admin");
  await signup("nomfa", "super_admin");
  secret = newSecret();
  recovery = generateRecoveryCodes(6);
  await User.update(
    { mfaSecretEnc: encryptSecret(secret), mfaEnabledAt: new Date(), mfaRecoveryHashes: JSON.stringify(recovery.hashes) },
    { where: { id: id.sup } },
  );
  // A name that a spreadsheet would run as a formula.
  await User.update({ name: "=HYPERLINK(\"http://x\")" }, { where: { id: id.mem } });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("COM-ADM-08: csvCell quotes ASCII, full-width and minus formula starts, also behind invisible marks", () => {
  for (const s of ["=1+1", "+20 100", "-5", "@cmd", "\t1"]) assert.equal(csvCell(s), "'" + s, JSON.stringify(s));
  assert.equal(csvCell("\r1"), "\"'\r1\"");
  for (const ch of ["\uFF1D", "\uFF0B", "\uFF0D", "\uFF20", "\u2212"]) assert.equal(csvCell(ch + "1"), "'" + ch + "1", ch.codePointAt(0).toString(16));
  for (const p of ["\u061C", "\u200B", "\u200C", "\u200D", "\u200E", "\u200F", "\u202A", "\u202E", "\u2060", "\u2066", "\u2069", "\u206F", "\uFEFF", "\u00AD"])
    assert.equal(csvCell(p + "=1"), "'" + p + "=1", p.codePointAt(0).toString(16));
  assert.equal(csvCell("abc"), "abc");
  assert.equal(csvCell("1-2"), "1-2");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("line\nbreak"), '"line\nbreak"');
  assert.equal(csvCell(null), "");
  assert.equal(toCsv(["a", "b"], [[1, 2]]), "a,b\r\n1,2\r\n");
});

test("COM-ADM-08: only a super admin with two-step on may export; reason and code are required; a wrong code is audited", async () => {
  const exportsBefore = await count("export_members");
  assert.equal((await exp("mem", { kind: "members", mfaCode: "000000" })).status, 403);
  assert.equal((await exp("adm", { kind: "members", mfaCode: "000000" })).status, 403);
  assert.equal((await exp("nomfa", { kind: "members", mfaCode: "000000" })).body.error, "mfa_setup_required");
  assert.equal((await exp("sup", { kind: "nope", mfaCode: "000000" })).body.error, "invalid_kind");
  assert.equal((await exp("sup", { kind: "members", reason: "short", mfaCode: "000000" })).body.error, "reason_required");
  assert.equal((await exp("sup", { kind: "members" })).body.error, "mfa_code_required");
  const deniedBefore = await count("export_denied");
  const wrong = await exp("sup", { kind: "members", mfaCode: "000000" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error, "invalid_mfa_code");
  assert.equal(await count("export_members"), exportsBefore, "no export row for a refused export");
  assert.equal(await count("export_denied"), deniedBefore + 1, "a wrong code leaves an export_denied row");
  const denied = await AuditLog.findOne({ where: { action: "export_denied", UserId: id.sup } });
  assert.equal(denied.details, "invalid_mfa_code", "the row holds no code");
  assert.ok(await AuditLog.findOne({ where: { action: "access_denied", UserId: id.adm } }), "the admin refusal is audited");
});

test("COM-ADM-08: a valid export is CSV with no email, quotes formula names, and writes one audit row with the reason", async () => {
  const code = totpAt(secret, currentStep());
  const r = await exp("sup", { kind: "members", mfaCode: code });
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.match(r.type, /^text\/csv/);
  assert.match(r.disposition, /attachment; filename="usam-members-\d{4}-\d{2}-\d{2}\.csv"/);
  assert.ok(r.text.startsWith("\uFEFFid,name,username,role,status,persona,createdAt,lastLoginAt\r\n"));
  assert.ok(r.text.includes(",mem,member,"), "the member row is there");
  assert.ok(!r.text.includes("@exp.test"), "no email in the export");
  assert.ok(r.text.includes(`"'=HYPERLINK(""http://x"")"`), "a formula name is quoted");
  const row = await AuditLog.findOne({ where: { action: "export_members", UserId: id.sup } });
  assert.match(row.details, new RegExp(`^rows:\\d+ via:totp reason:${REASON}$`));
  // The same code cannot be used twice.
  assert.equal((await exp("sup", { kind: "members", mfaCode: code })).body.error, "invalid_mfa_code");
});

test("COM-ADM-08: one two-step code sent twice at the same time funds one export only", async () => {
  const code = totpAt(secret, currentStep() + 1);
  const before = await count("export_members");
  const both = await Promise.all([exp("sup", { kind: "members", mfaCode: code }), exp("sup", { kind: "members", mfaCode: code })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 401]);
  assert.equal(await count("export_members"), before + 1);
});

test("COM-ADM-08: the audit export takes a recovery code, has no details or IP column, and leaves out rows older than 90 days", async () => {
  const old = await AuditLog.create({ UserId: id.sup, action: "old_marker", subjectType: "test", subjectId: "x", details: "", createdAt: new Date(Date.now() - 100 * 86400_000) });
  assert.ok(Date.now() - new Date(old.createdAt).getTime() > 99 * 86400_000, "the marker row is really old");
  const r = await exp("sup", { kind: "audit", mfaCode: recovery.codes[0] });
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.ok(r.text.startsWith("\uFEFFcreatedAt,action,actorId,actorUsername,subjectType,subjectId\r\n"));
  assert.ok(!/details|ip/i.test(r.text.split("\r\n")[0].replace("\uFEFF", "")), "no details or IP column");
  assert.ok(r.text.includes(",export_members,"), "the earlier export is in the audit export");
  assert.ok(!r.text.includes("old_marker"), "rows older than 90 days are left out");
  assert.ok(!r.text.includes(REASON), "no free-text reason from details");
  const row = await AuditLog.findOne({ where: { action: "export_audit", UserId: id.sup } });
  assert.match(row.details, /via:recovery/);
  // A recovery code is single use.
  assert.equal((await exp("sup", { kind: "audit", mfaCode: recovery.codes[0] })).body.error, "invalid_mfa_code");
});

test("COM-ADM-08: one recovery code sent twice at the same time funds one export only", async () => {
  const before = await count("export_audit");
  const both = await Promise.all([exp("sup", { kind: "audit", mfaCode: recovery.codes[1] }), exp("sup", { kind: "audit", mfaCode: recovery.codes[1] })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 401]);
  assert.equal(await count("export_audit"), before + 1);
});

test("COM-ADM-08: exactly MAX_ROWS rows export; one more is refused with 409 and no export row", async () => {
  assert.equal(MAX_ROWS, 40);
  const have = await User.count({ where: { isDeleted: false } });
  const add = (n, from) =>
    User.bulkCreate(
      Array.from({ length: n }, (_, i) => ({ name: `Bulk ${from + i}`, username: `bulk${from + i}`, email: `bulk${from + i}@exp.test`, passwordHash: "x" })),
    );
  await add(MAX_ROWS - have, 0);
  const ok = await exp("sup", { kind: "members", mfaCode: recovery.codes[2] });
  assert.equal(ok.status, 200, ok.text.slice(0, 200));
  assert.equal(ok.text.trim().split("\r\n").length, MAX_ROWS + 1, "header plus MAX_ROWS rows");
  await add(1, MAX_ROWS);
  const before = await count("export_members");
  const big = await exp("sup", { kind: "members", mfaCode: recovery.codes[3] });
  assert.equal(big.status, 409);
  assert.equal(big.body.error, "export_too_large");
  assert.equal(await count("export_members"), before);
});

test("COM-ADM-08: if the audit row cannot be written, no file is sent", async () => {
  const orig = AuditLog.create;
  AuditLog.create = async function (values, options) {
    if (String(values?.action).startsWith("export_audit")) throw new Error("audit down");
    return orig.call(this, values, options);
  };
  try {
    const r = await exp("sup", { kind: "audit", mfaCode: recovery.codes[4] });
    assert.equal(r.status, 500);
    assert.ok(!r.text.includes("createdAt,action"), "no CSV body");
  } finally {
    AuditLog.create = orig;
  }
});

test("COM-ADM-08: the hourly cap (3 in this file) answers 429 and writes no audit row", async () => {
  resetLimiters();
  const was = process.env.RATE_LIMIT_DISABLED;
  process.env.RATE_LIMIT_DISABLED = "false";
  try {
    const before = await count("export_denied");
    for (let i = 0; i < 3; i++) assert.equal((await exp("sup", { kind: "audit", mfaCode: "000000" })).status, 401);
    const capped = await exp("sup", { kind: "audit", mfaCode: "000000" });
    assert.equal(capped.status, 429);
    assert.equal(capped.body.error, "too_many_requests");
    assert.equal(await count("export_denied"), before + 3, "the 429 writes no row");
  } finally {
    if (was === undefined) delete process.env.RATE_LIMIT_DISABLED;
    else process.env.RATE_LIMIT_DISABLED = was;
    resetLimiters();
  }
});
