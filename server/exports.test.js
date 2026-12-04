// COM-ADM-08 (matrix ADM-13, SEC-04): export centre. Super admin only,
// two-step code asked again, reason, audit row, CSV with no email, formula
// cells quoted.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
process.env.MFA_ENCRYPTION_KEY = "a".repeat(64);
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-exp-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AuditLog } = await import("./db.js");
const { encryptSecret, newSecret, totpAt, currentStep, generateRecoveryCodes } = await import("./mfa.js");
const { csvCell, toCsv } = await import("./exports.js");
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
  recovery = generateRecoveryCodes(2);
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

test("COM-ADM-08: csvCell quotes formula starts, commas, quotes and new lines", () => {
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("+20 100"), "'+20 100");
  assert.equal(csvCell("-x"), "'-x");
  assert.equal(csvCell("@cmd"), "'@cmd");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("line\nbreak"), '"line\nbreak"');
  assert.equal(csvCell(null), "");
  assert.equal(toCsv(["a", "b"], [[1, 2]]), "a,b\r\n1,2\r\n");
});

test("COM-ADM-08: only a super admin with two-step on may export; reason and code are required", async () => {
  const before = await AuditLog.count({ where: { action: "export_members" } });
  assert.equal((await exp("mem", { kind: "members", mfaCode: "000000" })).status, 403);
  assert.equal((await exp("adm", { kind: "members", mfaCode: "000000" })).status, 403);
  assert.equal((await exp("nomfa", { kind: "members", mfaCode: "000000" })).body.error, "mfa_setup_required");
  assert.equal((await exp("sup", { kind: "nope", mfaCode: "000000" })).body.error, "invalid_kind");
  assert.equal((await exp("sup", { kind: "members", reason: "short", mfaCode: "000000" })).body.error, "reason_required");
  assert.equal((await exp("sup", { kind: "members" })).body.error, "mfa_code_required");
  const wrong = await exp("sup", { kind: "members", mfaCode: "000000" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error, "invalid_mfa_code");
  assert.equal(await AuditLog.count({ where: { action: "export_members" } }), before, "no export row for a refused export");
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

test("COM-ADM-08: the audit export takes a recovery code and lists recent rows", async () => {
  const r = await exp("sup", { kind: "audit", mfaCode: recovery.codes[0] });
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.ok(r.text.startsWith("\uFEFFcreatedAt,action,actorId,actorUsername,subjectType,subjectId,details\r\n"));
  assert.ok(r.text.includes(",export_members,"), "the earlier export is in the audit export");
  const row = await AuditLog.findOne({ where: { action: "export_audit", UserId: id.sup } });
  assert.match(row.details, /via:recovery/);
  // A recovery code is single use.
  assert.equal((await exp("sup", { kind: "audit", mfaCode: recovery.codes[0] })).body.error, "invalid_mfa_code");
});
