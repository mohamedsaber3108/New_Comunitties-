// Admin user actions (spec 7 item 3 destructive parts, 4, 5 and the step-up /
// approval rules; migration 0022): permissions, step-up, two-person approval,
// read-only impersonation with audit, bulk confirmation and approval, CSV
// import dry-run, export formula neutralising, last super_admin rule.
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
process.env.MFA_ENCRYPTION_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-admactions-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Session, OutboxMessage, AuditLog, UserTag, Tag, Community, Plan, Subscription, ApprovalRequest, VerificationToken } = await import("./db.js");
const { default: app } = await import("./index.js");
const { generateRecoveryCodes, encryptSecret, base32Encode } = await import("./mfa.js");
const { csvCell, parseCsv, superAdminsLeft } = await import("./routes/admin-user-actions.js");
const { Op } = await import("sequelize");

let server, base;
const cookies = {};
const ids = {};
const codes = {};
const PW = "abcdef1234";
async function raw(route, method = "GET", body, cookie, headers = {}) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await r.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* csv or empty */ }
  return { status: r.status, body: json, text, headers: r.headers, cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function mk(key, role) {
  const email = `${key}@example.test`;
  const r = await signupLogin((route, method, body, cookie) => raw(route, method, body, cookie), { name: "User " + key, email, password: PW, persona: "launchpad" });
  if (role !== "member") await User.update({ role }, { where: { email } });
  const u = await User.findOne({ where: { email } });
  cookies[key] = r.cookie;
  ids[key] = u.id;
}
// Turns two-factor on with a pile of single-use recovery codes (each step-up burns one).
async function enrolMfa(key) {
  const { codes: list, hashes } = generateRecoveryCodes(60);
  codes[key] = list;
  await User.update({ mfaEnabledAt: new Date(), mfaSecretEnc: encryptSecret(base32Encode(crypto.randomBytes(20))), mfaRecoveryHashes: JSON.stringify(hashes) }, { where: { id: ids[key] } });
}
const su = (key) => ({ password: PW, code: codes[key].shift() });
const as = (key) => (route, method = "GET", body) => raw(route, method, body, cookies[key]);
const SA = as("sa"), SA2 = as("sa2"), AD = as("ad"), MEM = as("mem");
const R = "a long enough reason";
const lastAudit = (action, subjectId) => AuditLog.findOne({ where: { action, subjectId }, order: [["createdAt", "DESC"]] });
const mkMember = async (key) => {
  const u = await User.create({ name: "M " + key, email: `${key}@example.test`, username: key.replace(/[^a-z0-9_]/g, "_").slice(0, 30), passwordHash: "!x", status: "active" });
  return u.id;
};

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, role] of [["sa", "super_admin"], ["sa2", "super_admin"], ["ad", "admin"], ["ad2", "admin"], ["mod", "moderator"], ["mem", "member"], ["t1", "member"], ["t2", "member"], ["t3", "member"], ["t4", "member"]]) await mk(k, role);
  for (const k of ["sa", "sa2", "ad", "ad2"]) await enrolMfa(k);
  await Plan.findOrCreate({ where: { code: "free" }, defaults: { nameAr: "مجاني", nameEn: "Free", monthlyEgp: 0, yearlyEgp: 0 } });
  await Plan.findOrCreate({ where: { code: "pro" }, defaults: { nameAr: "برو", nameEn: "Pro", monthlyEgp: 100, yearlyEgp: 1000 } });
  await Community.findOrCreate({ where: { slug: "launchpad" }, defaults: { nameEn: "Launchpad", nameAr: "لونش باد" } });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("permissions: anonymous 401, member and moderator 403, admin cannot touch staff", async () => {
  const t = ids.t1;
  const routes = [
    ["POST", `/admin/users/${t}/reset-mfa`], ["POST", `/admin/users/${t}/ban`], ["POST", `/admin/users/${t}/unban`],
    ["POST", `/admin/users/${t}/soft-delete`], ["POST", `/admin/users/${t}/restore`], ["POST", `/admin/users/${t}/purge`],
    ["POST", `/admin/users/${t}/impersonate`], ["POST", "/admin/users/bulk", {}], ["POST", "/admin/users/import?dryRun=true", {}], ["POST", "/admin/users/export", {}],
  ];
  for (const [m, p, b] of routes) {
    assert.equal((await raw(p, m, b || {})).status, 401, `anon ${p}`);
    assert.equal((await MEM(p, m, b || {})).status, 403, `member ${p}`);
    assert.equal((await as("mod")(p, m, b || {})).status, 403, `moderator ${p}`);
  }
  // reset MFA and purge are super_admin only
  assert.equal((await AD(`/admin/users/${t}/reset-mfa`, "POST", { reason: R, ...su("ad") })).status, 403);
  assert.equal((await AD(`/admin/users/${t}/purge`, "POST", { reason: R, ...su("ad") })).status, 403);
  // an admin cannot act on an admin or super_admin account
  for (const target of [ids.ad2, ids.sa2]) for (const act of ["ban", "soft-delete", "impersonate"])
    assert.equal((await AD(`/admin/users/${target}/${act}`, "POST", { reason: R, ...su("ad") })).status, 403, `${act} ${target}`);
  const guardTag = await Tag.create({ name: "Guard", nameKey: "guard", color: "gray" });
  assert.equal((await AD("/admin/users/bulk", "POST", { action: "tag", ids: [ids.sa2], confirmCount: 1, reason: R, tagId: guardTag.id })).status, 403);
});

test("step-up is required for reset MFA, ban, delete and impersonate", async () => {
  const t = ids.t1;
  for (const act of ["ban", "soft-delete", "impersonate"]) {
    assert.equal((await AD(`/admin/users/${t}/${act}`, "POST", { reason: R })).status, 401, `${act} without credentials`);
    assert.equal((await AD(`/admin/users/${t}/${act}`, "POST", { reason: R, password: "wrong-password", code: codes.ad[0] })).status, 401, `${act} wrong password`);
    assert.equal((await AD(`/admin/users/${t}/${act}`, "POST", { reason: R, password: PW, code: "000000" })).status, 401, `${act} wrong code`);
  }
  assert.equal((await SA(`/admin/users/${t}/reset-mfa`, "POST", { reason: R })).status, 401);
  // staff without two-factor enrolled cannot step up
  await User.update({ mfaEnabledAt: null }, { where: { id: ids.ad2 } });
  assert.equal((await as("ad2")(`/admin/users/${t}/ban`, "POST", { reason: R, password: PW, code: "000000" })).status, 409);
  await enrolMfa("ad2");
  assert.equal((await User.findByPk(t)).status, "active");
  // a reason is required too
  assert.equal((await AD(`/admin/users/${t}/ban`, "POST", { reason: "short", ...su("ad") })).status, 400);
});

test("reset MFA clears the factor, revokes sessions and is audited", async () => {
  await enrolMfa("t2");
  const target = ids.t2;
  assert.equal((await SA(`/admin/users/${target}/reset-mfa`, "POST", { reason: R, ...su("sa") })).status, 200);
  const u = await User.findByPk(target);
  assert.equal(u.mfaEnabledAt, null);
  assert.equal(u.mfaSecretEnc, null);
  assert.equal(await Session.count({ where: { UserId: target } }), 0);
  const a = await lastAudit("admin_user_reset_mfa", target);
  const d = JSON.parse(a.details);
  assert.deepEqual(d.diff.mfaEnabled, { from: true, to: false });
  assert.ok(d.ip !== undefined && d.requestId);
  assert.equal((await SA(`/admin/users/${target}/reset-mfa`, "POST", { reason: R, ...su("sa") })).status, 409, "no second factor left");
  assert.equal((await SA(`/admin/users/${ids.sa}/reset-mfa`, "POST", { reason: R, ...su("sa") })).status, 400, "not self");
});

test("ban, unban and soft delete audit before and after and end sessions", async () => {
  await mk("b1", "member");
  const t = ids.b1;
  assert.equal((await AD(`/admin/users/${t}/ban`, "POST", { reason: R, ...su("ad") })).status, 200);
  const u = await User.findByPk(t);
  assert.equal(u.status, "suspended");
  assert.ok(u.bannedAt);
  assert.equal(await Session.count({ where: { UserId: t } }), 0);
  const d = JSON.parse((await lastAudit("admin_user_ban", t)).details);
  assert.equal(d.diff.status.from, "active");
  assert.equal(d.diff.status.to, "suspended");
  assert.equal((await AD(`/admin/users/${t}/ban`, "POST", { reason: R, ...su("ad") })).status, 409);
  assert.equal((await raw("/auth/login", "POST", { email: "b1@example.test", password: PW })).status === 200, false, "banned account cannot sign in");
  assert.equal((await AD(`/admin/users/${t}/unban`, "POST", { reason: R })).status, 200);
  assert.equal((await User.findByPk(t)).bannedAt, null);
  assert.equal((await AD(`/admin/users/${t}/soft-delete`, "POST", { reason: R, ...su("ad") })).status, 200);
  const del = await User.findByPk(t);
  assert.equal(del.isDeleted, true);
  assert.equal(del.status, "deleted");
  assert.ok(await lastAudit("admin_user_soft_delete", t));
});

test("restore and purge need a different super_admin to approve (two-person)", async () => {
  await mk("p1", "member");
  const t = ids.p1;
  // purge needs a soft-deleted account first
  assert.equal((await SA(`/admin/users/${t}/purge`, "POST", { reason: R, ...su("sa") })).status, 409);
  assert.equal((await AD(`/admin/users/${t}/soft-delete`, "POST", { reason: R, ...su("ad") })).status, 200);

  // restore: request -> same person cannot approve -> other person approves -> requester executes once
  const rq = await AD(`/admin/users/${t}/restore`, "POST", { reason: R, ...su("ad") });
  assert.equal(rq.status, 201);
  assert.equal((await User.findByPk(t)).isDeleted, true, "nothing happens before approval");
  assert.equal((await AD(`/admin/users/${t}/restore`, "POST", { reason: R, approvalId: rq.body.id, ...su("ad") })).status, 409, "pending grant is not usable");
  assert.equal((await AD(`/admin/approvals/${rq.body.id}/approve`, "POST", {})).status, 403, "requester is not a super_admin approver");
  assert.equal((await SA(`/admin/approvals/${rq.body.id}/approve`, "POST", {})).status, 200, "a different super_admin approves");
  assert.equal((await AD(`/admin/users/${t}/restore`, "POST", { reason: R, approvalId: crypto.randomUUID(), ...su("ad") })).status, 404);
  assert.equal((await AD(`/admin/users/${t}/restore`, "POST", { reason: R, approvalId: rq.body.id, ...su("ad") })).status, 200);
  assert.equal((await User.findByPk(t)).isDeleted, false);
  assert.equal((await AD(`/admin/users/${t}/restore`, "POST", { reason: R, approvalId: rq.body.id, ...su("ad") })).status, 409, "restore of an active account / used grant");

  // purge: the requesting super_admin cannot approve their own request
  assert.equal((await SA(`/admin/users/${t}/soft-delete`, "POST", { reason: R, ...su("sa") })).status, 200);
  const pq = await SA(`/admin/users/${t}/purge`, "POST", { reason: R, ...su("sa") });
  assert.equal(pq.status, 201);
  assert.equal((await SA(`/admin/approvals/${pq.body.id}/approve`, "POST", {})).status, 403, "same person cannot approve");
  assert.equal((await User.findByPk(t)).purgedAt, null);
  assert.equal((await SA2(`/admin/approvals/${pq.body.id}/approve`, "POST", {})).status, 200);
  // a grant for one account cannot purge another
  await mk("p2", "member");
  await SA(`/admin/users/${ids.p2}/soft-delete`, "POST", { reason: R, ...su("sa") });
  assert.equal((await SA(`/admin/users/${ids.p2}/purge`, "POST", { reason: R, approvalId: pq.body.id, ...su("sa") })).status, 404);
  assert.equal((await SA(`/admin/users/${t}/purge`, "POST", { reason: R, approvalId: pq.body.id, ...su("sa") })).status, 200);
  const gone = await User.findByPk(t);
  assert.ok(gone.purgedAt);
  assert.equal(gone.name, "Deleted user");
  assert.match(gone.email, /@deleted\.invalid$/);
  assert.equal(gone.phone, null);
  assert.equal(await VerificationToken.count({ where: { UserId: t } }), 0);
  assert.equal((await SA(`/admin/users/${t}/purge`, "POST", { reason: R, approvalId: pq.body.id, ...su("sa") })).status, 409, "already purged");
  const d = JSON.parse((await lastAudit("admin_user_purge", t)).details);
  assert.equal(d.diff.name.to, "Deleted user");
  assert.ok(!JSON.stringify(d).includes("p1@example.test"), "audit does not hold the plain email");
});

test("the last super_admin can never be demoted, banned or deleted", async () => {
  // helper: counts what would remain
  assert.equal(await superAdminsLeft(User, Op, [ids.sa, ids.sa2]), 0);
  assert.equal(await superAdminsLeft(User, Op, [ids.sa2]), 1);
  await User.update({ status: "suspended" }, { where: { id: ids.sa2 } });
  // sa is now the only active super_admin: even sa on sa is refused as "last", not allowed
  assert.equal((await SA(`/admin/users/${ids.sa}/ban`, "POST", { reason: R, ...su("sa") })).status, 409);
  assert.equal((await SA(`/admin/users/${ids.sa}/soft-delete`, "POST", { reason: R, ...su("sa") })).status, 409);
  assert.equal((await SA("/admin/users/bulk", "POST", { action: "role", role: "member", ids: [ids.sa], confirmCount: 1, reason: R, ...su("sa") })).body.error, "last_super_admin");
  assert.equal((await SA("/admin/users/bulk", "POST", { action: "suspend", ids: [ids.sa], confirmCount: 1, reason: R, ...su("sa") })).body.error, "last_super_admin");
  assert.equal((await User.findByPk(ids.sa)).role, "super_admin");
  await User.update({ status: "active" }, { where: { id: ids.sa2 } });
  // two super_admins: sa may act on sa2 but never on itself
  assert.equal((await SA("/admin/users/bulk", "POST", { action: "suspend", ids: [ids.sa], confirmCount: 1, reason: R, ...su("sa") })).status, 400);
});

test("impersonation: read-only, 15 minutes, audited as admin X as user Y, banner flag in /me", async () => {
  const t = ids.t3;
  const start = await raw(`/admin/users/${t}/impersonate`, "POST", { reason: R, ...su("ad") }, cookies.ad);
  assert.equal(start.status, 200);
  assert.equal(start.body.readOnly, true);
  const setCookies = start.headers.getSetCookie();
  const imp = setCookies.find((c) => c.startsWith("usam_session=")).split(";")[0];
  const ret = setCookies.find((c) => c.startsWith("usam_imp_return=")).split(";")[0];
  assert.ok(ret);
  const sess = await Session.findOne({ where: { UserId: t, impersonatedById: ids.ad } });
  assert.ok(sess);
  const ttl = new Date(sess.expiresAt).getTime() - Date.now();
  assert.ok(ttl > 14 * 60_000 && ttl <= 15 * 60_000, `ttl ${ttl}`);

  const me = await raw("/me", "GET", undefined, imp);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, t);
  assert.equal(me.body.impersonation.active, true);
  assert.equal(me.body.impersonation.by.id, ids.ad);
  assert.equal((await raw("/me", "GET", undefined, cookies.t3)).body.impersonation, undefined, "own session has no flag");

  // every write method is refused
  for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
    const r = await raw("/me", m, { name: "Hacked" }, imp);
    assert.equal(r.status, 403, m);
    assert.equal(r.body.error, "impersonation_read_only");
  }
  assert.equal((await raw("/auth/logout", "POST", {}, imp)).status, 403);
  assert.equal((await raw(`/admin/users/${t}/impersonate`, "POST", { reason: R, ...su("ad") }, imp)).status, 403);
  assert.notEqual((await User.findByPk(t)).name, "Hacked");

  // audit: GET and refused writes, actor is the admin
  const rows = await AuditLog.findAll({ where: { UserId: ids.ad, subjectId: t, action: { [Op.in]: ["impersonated_request", "impersonation_write_refused"] } } });
  assert.ok(rows.length >= 7);
  const refused = rows.filter((r) => r.action === "impersonation_write_refused");
  assert.equal(refused.length, 6);
  const d = JSON.parse(rows[0].details);
  assert.match(d.summary, /^admin User ad as user User t3$/);
  assert.ok(d.requestId);
  assert.ok(await lastAudit("admin_user_impersonate_start", t));

  // ending is the one allowed write, and returns to the admin session
  const end = await raw("/admin/impersonation/end", "POST", {}, `${imp}; ${ret}`);
  assert.equal(end.status, 200);
  assert.equal(end.body.returnedToAdmin, true);
  assert.equal(await Session.count({ where: { UserId: t, impersonatedById: ids.ad } }), 0);
  assert.equal((await raw("/me", "GET", undefined, imp)).body.user, null, "impersonation session is gone");
  assert.ok(await lastAudit("admin_user_impersonate_end", t));
  assert.equal((await raw("/admin/impersonation/end", "POST", {}, cookies.ad)).status, 409);
});

test("impersonating staff needs a super_admin and a second super_admin's approval", async () => {
  const t = ids.ad2;
  assert.equal((await AD(`/admin/users/${t}/impersonate`, "POST", { reason: R, ...su("ad") })).status, 403);
  const rq = await SA(`/admin/users/${t}/impersonate`, "POST", { reason: R, ...su("sa") });
  assert.equal(rq.status, 201);
  assert.equal(await Session.count({ where: { UserId: t, impersonatedById: ids.sa } }), 0, "no session before approval");
  assert.equal((await SA(`/admin/approvals/${rq.body.id}/approve`, "POST", {})).status, 403, "same person cannot approve");
  assert.equal((await SA2(`/admin/approvals/${rq.body.id}/approve`, "POST", {})).status, 200);
  const go = await SA(`/admin/users/${t}/impersonate`, "POST", { reason: R, approvalId: rq.body.id, ...su("sa") });
  assert.equal(go.status, 200);
  assert.equal((await SA(`/admin/users/${t}/impersonate`, "POST", { reason: R, approvalId: rq.body.id, ...su("sa") })).status, 409, "grant is single use");
  await Session.destroy({ where: { UserId: t, impersonatedById: ids.sa } });
});

test("bulk: confirmCount must equal the real number of ids", async () => {
  const bulk = (b) => AD("/admin/users/bulk", "POST", { reason: R, ...b });
  const list = [ids.t1, ids.t2];
  assert.equal((await bulk({ action: "suspend", ids: list, confirmCount: 3, ...su("ad") })).body.error, "confirm_count_mismatch");
  assert.equal((await bulk({ action: "suspend", ids: list, ...su("ad") })).body.error, "confirm_count_mismatch");
  assert.equal((await bulk({ action: "suspend", ids: list, confirmCount: "2", ...su("ad") })).body.error, "confirm_count_mismatch");
  assert.equal((await bulk({ action: "suspend", ids: [ids.t1, ids.t1], confirmCount: 2, ...su("ad") })).body.error, "duplicate_ids");
  assert.equal((await User.findByPk(ids.t1)).status, "active", "a mismatch changes nothing");
  // step-up required for suspend
  assert.equal((await bulk({ action: "suspend", ids: list, confirmCount: 2 })).status, 401);
  const ok = await bulk({ action: "suspend", ids: list, confirmCount: 2, ...su("ad") });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.changed, 2);
  assert.equal((await User.findByPk(ids.t1)).status, "suspended");
  assert.ok(await lastAudit("admin_user_bulk_suspend", ids.t1));
  await User.update({ status: "active", suspendedAt: null }, { where: { id: { [Op.in]: list } } });
  // tag, plan and role
  const tag = await Tag.create({ name: "VIP", nameKey: "vip", color: "gray" });
  assert.equal((await bulk({ action: "tag", ids: list, confirmCount: 2, tagId: tag.id })).body.changed, 2);
  assert.equal(await UserTag.count({ where: { TagId: tag.id } }), 2);
  assert.equal((await bulk({ action: "tag", ids: list, confirmCount: 2, tagId: tag.id })).body.changed, 0, "idempotent");
  assert.equal((await bulk({ action: "plan", ids: list, confirmCount: 2, plan: "pro", ...su("ad") })).body.error, "paid_plan_requires_comp_approval");
  assert.equal((await bulk({ action: "plan", ids: list, confirmCount: 2, plan: "free", ...su("ad") })).body.changed, 2);
  assert.equal(await Subscription.count({ where: { UserId: list[0], provider: "admin" } }), 1);
  assert.equal((await bulk({ action: "role", role: "admin", ids: list, confirmCount: 2, ...su("ad") })).status, 403, "staff roles are super_admin only");
  assert.equal((await SA("/admin/users/bulk", "POST", { action: "role", role: "moderator", ids: [ids.t4], confirmCount: 1, reason: R, ...su("sa") })).status, 200);
  assert.equal((await User.findByPk(ids.t4)).role, "moderator");
  await User.update({ role: "member" }, { where: { id: ids.t4 } });
  // export of the selection
  const ex = await bulk({ action: "export", ids: list, confirmCount: 2 });
  assert.equal(ex.status, 200);
  assert.match(ex.headers.get("content-type"), /text\/csv/);
  assert.equal(ex.text.trim().split("\r\n").length, 3);
});

test("bulk above 50 users needs two-person approval", async () => {
  const many = [];
  for (let i = 0; i < 51; i++) many.push(await mkMember(`bulk_${i}`));
  const tag = await Tag.create({ name: "Big", nameKey: "big", color: "gray" });
  const req = { action: "tag", ids: many, confirmCount: 51, reason: R, tagId: tag.id };
  const rq = await AD("/admin/users/bulk", "POST", req);
  assert.equal(rq.status, 201, "asks for approval");
  assert.equal(await UserTag.count({ where: { TagId: tag.id } }), 0, "nothing applied yet");
  assert.equal((await AD("/admin/users/bulk", "POST", { ...req, approvalId: rq.body.id })).status, 409, "still pending");
  assert.equal((await SA(`/admin/approvals/${rq.body.id}/approve`, "POST", {})).status, 200);
  // a changed selection does not match the grant
  assert.equal((await AD("/admin/users/bulk", "POST", { ...req, ids: many.slice(0, 50).concat(ids.t1), approvalId: rq.body.id })).status, 404, "a different selection has no grant");
  // 50 or fewer users never need approval
  assert.equal((await AD("/admin/users/bulk", "POST", { ...req, ids: many.slice(0, 50), confirmCount: 50 })).status, 200);
  const go = await AD("/admin/users/bulk", "POST", { ...req, approvalId: rq.body.id });
  assert.equal(go.status, 200);
  assert.equal(await UserTag.count({ where: { TagId: tag.id } }), 51);
  assert.equal((await AD("/admin/users/bulk", "POST", { ...req, approvalId: rq.body.id })).status, 409, "grant is single use");
  const row = await ApprovalRequest.findByPk(rq.body.id);
  assert.equal(row.action, "bulk_users");
});

const csvReq = (key, query, text) => raw(`/admin/users/import${query}`, "POST", text, cookies[key], { "Content-Type": "text/csv" });

test("CSV import: dry run reports per row and writes nothing; real run needs the dry-run id", async () => {
  const csv = "name,email,username,phone,persona,language,communities,plan\r\n" +
    'Good One,good1@import.test,good_one,+201001234567,launchpad,en,launchpad,free\r\n' +
    '"Quoted, Name",good2@import.test,,,,,,\r\n' +
    "B,bad-email,,,,,,\r\n" +
    "Dup,good1@import.test,,,,,,\r\n" +
    "Taken,t1@example.test,,,,,,\r\n" +
    "Nope,x@import.test,,,,,nosuchcommunity,\r\n";
  const users = await User.count();
  const mail = await OutboxMessage.count();
  const subs = await Subscription.count();
  const dry = await csvReq("ad", "?dryRun=true", csv);
  assert.equal(dry.status, 200);
  assert.equal(dry.body.dryRun, true);
  assert.equal(dry.body.total, 6);
  assert.equal(dry.body.valid, 2);
  assert.equal(dry.body.invalid, 4);
  assert.deepEqual(dry.body.rows.map((r) => r.ok), [true, true, false, false, false, false]);
  assert.ok(dry.body.rows[2].errors.includes("invalid_email"));
  assert.ok(dry.body.rows[3].errors.includes("duplicate_email_in_file"));
  assert.ok(dry.body.rows[4].errors.includes("email_taken"));
  assert.ok(dry.body.rows[5].errors.includes("unknown_community"));
  assert.equal(await User.count(), users, "dry run creates no users");
  assert.equal(await OutboxMessage.count(), mail, "dry run sends no mail");
  assert.equal(await Subscription.count(), subs);

  assert.equal((await csvReq("ad", "", csv)).body.error, "dry_run_required");
  assert.equal((await csvReq("ad", "?dryRunId=1.abc", csv)).body.error, "dry_run_invalid");
  assert.equal((await csvReq("ad", `?dryRunId=${dry.body.dryRunId}`, csv + "Extra,e@import.test\r\n")).body.error, "dry_run_invalid", "file changed after the dry run");
  assert.equal((await csvReq("sa", `?dryRunId=${dry.body.dryRunId}`, csv)).body.error, "dry_run_invalid", "another person cannot use it");
  assert.equal(await User.count(), users);

  const real = await csvReq("ad", `?dryRunId=${dry.body.dryRunId}`, csv);
  assert.equal(real.status, 201);
  assert.equal(real.body.created, 2);
  assert.equal(real.body.failed, 4);
  assert.equal(await User.count(), users + 2);
  const u = await User.findOne({ where: { email: "good1@import.test" } });
  assert.equal(u.role, "member");
  assert.ok(u.passwordHash && u.passwordHash.length > 20, "random unusable hash, never set from the file");
  assert.equal(u.emailVerified, false);
  const invite = (await OutboxMessage.findAll({ where: { kind: "email" } })).map((m) => JSON.parse(m.payload)).find((p) => p.to === "good1@import.test");
  assert.equal(invite.template, "adminInvite");
  assert.ok(new URL(invite.args.link).searchParams.get("token"));
  assert.ok(await lastAudit("admin_user_import_create", u.id));
});

test("CSV import caps: columns, 500 rows, 1 MB", async () => {
  assert.equal((await csvReq("ad", "?dryRun=true", "name,email,password\r\nA B,a@import.test,secret\r\n")).body.error, "invalid_header", "no password column");
  assert.equal((await csvReq("ad", "?dryRun=true", "name,email\r\n")).body.total, 0);
  let rows = "name,email\r\n";
  for (let i = 0; i < 501; i++) rows += `User ${i},cap${i}@import.test\r\n`;
  assert.equal((await csvReq("ad", "?dryRun=true", rows)).body.error, "too_many_rows");
  const ok500 = rows.split("\r\n").slice(0, 501).join("\r\n") + "\r\n";
  assert.equal((await csvReq("ad", "?dryRun=true", ok500)).body.total, 500);
  const big = "name,email\r\n" + "x".repeat(1024 * 1024 + 10);
  assert.equal((await csvReq("ad", "?dryRun=true", big)).status, 413);
  assert.equal((await csvReq("ad", "?dryRun=true", 'name,email\r\n"unterminated,a@b.test')).body.error, "malformed_csv");
});

test("CSV export: reason required, formulas neutralised, PII masked, audited", async () => {
  assert.equal((await AD("/admin/users/export", "POST", {})).body.error, "reason_required");
  await User.update({ name: "=HYPERLINK(\"http://evil\")", phone: "+201005550000" }, { where: { id: ids.t2 } });
  await User.update({ name: "@SUM(1+1)" }, { where: { id: ids.t3 } });
  await User.update({ name: "-2+3" }, { where: { id: ids.t4 } });
  const ex = await AD("/admin/users/export", "POST", { reason: "monthly partner report", role: "member" });
  assert.equal(ex.status, 200);
  assert.match(ex.headers.get("content-disposition"), /attachment/);
  const lines = parseCsv(ex.text);
  const nameCol = lines[0].indexOf("name");
  for (const row of lines.slice(1)) assert.ok(!/^[=+\-@]/.test(row[nameCol]), `unsafe cell ${row[nameCol]}`);
  assert.ok(lines.some((r) => r[nameCol].startsWith("'=HYPERLINK")));
  assert.ok(lines.some((r) => r[nameCol] === "'@SUM(1+1)"));
  assert.ok(lines.some((r) => r[nameCol] === "'-2+3"));
  const emailCol = lines[0].indexOf("email");
  assert.ok(lines.slice(1).every((r) => r[emailCol].includes("***")), "admin sees masked emails");
  const full = await SA("/admin/users/export", "POST", { reason: "audit for legal", role: "member" });
  assert.ok(full.text.includes("t2@example.test"));
  const a = await AuditLog.findOne({ where: { action: "admin_user_export", UserId: ids.ad }, order: [["createdAt", "DESC"]] });
  const d = JSON.parse(a.details);
  assert.equal(d.reason, "monthly partner report");
  assert.ok(d.count > 3);
  assert.equal(d.piiMasked, true);
  // an admin cannot export staff accounts
  assert.equal((await AD("/admin/users/export", "POST", { reason: R, role: "admin" })).status, 403);
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell(" =1"), "' =1");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell("plain"), "plain");
});

test("migration 0022 is additive and re-runnable", async () => {
  const m = await import("./migrations/0022_admin_user_actions.js");
  assert.equal(m.name, "0022_admin_user_actions");
  const qi = sequelize.getQueryInterface();
  await m.up(qi, (await import("sequelize")).Sequelize, null);
  const users = await qi.describeTable("Users");
  const sessions = await qi.describeTable("Sessions");
  assert.ok(users.bannedAt && sessions.impersonatedById);
});
