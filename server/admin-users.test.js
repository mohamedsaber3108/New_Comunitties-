// Admin user management (spec 7 "Users (P0)" items 1, 2 and the non-destructive
// part of 3; migration 0019_admin_users): permissions per role, create/invite
// with a one-time hashed set-password link, last super_admin rule, audit diff,
// PII masking, email re-verify, force logout, unlock, notes, rate limit.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-admusers-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Session, VerificationToken, OutboxMessage, AuditLog, UserNote, Membership, UserTag, Tag, Community, Plan, Subscription } = await import("./db.js");
const { default: app } = await import("./index.js");
const { maskEmail, maskPhone } = await import("./routes/admin-users.js");

let server, base;
const cookies = {};
const ids = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function mk(key, role) {
  const email = `${key}@example.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  if (role !== "member") await User.update({ role }, { where: { email } });
  const u = await User.findOne({ where: { email } });
  cookies[key] = r.cookie;
  ids[key] = u.id;
}
const as = (key) => (route, method = "GET", body) => req(route, method, body, cookies[key]);
const SA = as("sa"), AD = as("ad");

// The newest outbox mail to an address, with the raw token from its link.
async function lastMail(to, template) {
  const rows = await OutboxMessage.findAll({ where: { kind: "email" }, order: [["createdAt", "DESC"]] });
  for (const r of rows) {
    const p = JSON.parse(r.payload);
    if (p.to === to && (!template || p.template === template)) return { ...p, token: new URL(p.args.link).searchParams.get("token") };
  }
  return null;
}
const lastAudit = (action, subjectId) => AuditLog.findOne({ where: { action, subjectId }, order: [["createdAt", "DESC"]] });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await mk("sa", "super_admin");
  await mk("sa2", "super_admin");
  await mk("ad", "admin");
  await mk("ad2", "admin");
  await mk("mod", "moderator");
  await mk("mem", "member");
  await mk("target", "member");
  await Community.findOrCreate({ where: { slug: "launchpad" }, defaults: { nameEn: "Launchpad", nameAr: "لونش باد" } });
  await Plan.findOrCreate({ where: { code: "free" }, defaults: { nameAr: "مجاني", nameEn: "Free", monthlyEgp: 0, yearlyEgp: 0 } });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

const newUser = (over = {}) => ({ name: "New Person", email: `n${crypto.randomBytes(4).toString("hex")}@example.test`, ...over });

test("permissions per role: member and moderator refused, admin allowed", async () => {
  const routes = [
    ["GET", `/admin/users/${ids.target}`],
    ["POST", "/admin/users", newUser()],
    ["PATCH", `/admin/users/${ids.target}`, { bio: "x" }],
    ["POST", `/admin/users/${ids.target}/verify-email`],
    ["POST", `/admin/users/${ids.target}/resend-verification`],
    ["POST", `/admin/users/${ids.target}/send-reset-link`],
    ["POST", `/admin/users/${ids.target}/force-logout`],
    ["POST", `/admin/users/${ids.target}/unlock`],
    ["GET", `/admin/users/${ids.target}/notes`],
    ["POST", `/admin/users/${ids.target}/notes`, { body: "n" }],
  ];
  for (const [m, p, b] of routes) {
    assert.equal((await req(p, m, b)).status, 401, `anon ${m} ${p}`);
    assert.equal((await as("mem")(p, m, b)).status, 403, `member ${m} ${p}`);
    assert.equal((await as("mod")(p, m, b)).status, 403, `moderator ${m} ${p}`);
  }
  assert.equal((await AD(`/admin/users/${ids.target}`)).status, 200);
  assert.equal((await AD("/admin/users", "POST", newUser())).status, 201);
});

test("create: validation and uniqueness", async () => {
  const bad = [
    [{ name: "x" }, "invalid_name"],
    [{ email: "nope" }, "invalid_email"],
    [{ username: "A B" }, "invalid_username"],
    [{ phone: "abc" }, "invalid_phone"],
    [{ role: "owner" }, "invalid_role"],
    [{ persona: "x" }, "invalid_persona"],
    [{ language: "fr" }, "invalid_language"],
    [{ status: "deleted" }, "invalid_status"],
    [{ communities: ["nope"] }, "unknown_community"],
    [{ tags: ["nope"] }, "invalid_tags"],
    [{ plan: "nope" }, "unknown_plan"],
    [{ emailVerified: "yes" }, "invalid_email_verified"],
  ];
  for (const [over, code] of bad) {
    const r = await AD("/admin/users", "POST", newUser(over));
    assert.equal(r.status, 400, code);
    assert.equal(r.body.error, code);
  }
  const ok = await AD("/admin/users", "POST", newUser({ username: "dupe_name" }));
  assert.equal(ok.status, 201);
  const sameEmail = await AD("/admin/users", "POST", { name: "Other", email: "TARGET@example.test" });
  assert.equal(sameEmail.status, 409);
  assert.equal(sameEmail.body.error, "email_taken");
  const sameName = await AD("/admin/users", "POST", newUser({ username: "dupe_name" }));
  assert.equal(sameName.status, 409);
  assert.equal(sameName.body.error, "username_taken");
});

test("create: full invite, no password typed, community, plan, tag, note, audit", async () => {
  const tag = await Tag.create({ name: "VIP", nameKey: "vip", color: "gray" });
  const email = "invitee@example.test";
  const r = await SA("/admin/users", "POST", {
    name: "Invitee", username: "invitee", email, phone: "+20 100 123 4567", role: "member", persona: "studentzone", language: "en",
    communities: ["launchpad"], plan: "free", emailVerified: false, status: "active", note: "met at event", tags: [tag.id], password: "ignored-1234",
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.inviteSent, true);
  assert.equal(JSON.stringify(r.body).includes("token"), false);
  const u = await User.findOne({ where: { email } });
  assert.equal(u.persona, "studentzone");
  assert.equal(u.language, "en");
  assert.equal(await Membership.count({ where: { UserId: u.id } }), 1);
  assert.equal(await UserTag.count({ where: { UserId: u.id } }), 1);
  assert.equal(await Subscription.count({ where: { UserId: u.id } }), 1);
  assert.equal((await UserNote.findOne({ where: { UserId: u.id } })).body, "met at event");
  // The typed "password" was ignored: logging in with it fails.
  assert.equal((await req("/auth/login", "POST", { email, password: "ignored-1234" })).status === 200, false);
  // The audit row has the diff, IP and request id.
  const a = JSON.parse((await lastAudit("admin_user_create", u.id)).details);
  assert.equal(a.diff.email.to, email);
  assert.equal(a.diff.role.to, "member");
  assert.ok(a.ip);
  assert.ok(a.requestId);
  assert.equal(JSON.stringify(a).includes("passwordHash"), false);
});

test("set-password link: hash only, single use, 24 h expiry, completes the account", async () => {
  const email = "linkuser@example.test";
  assert.equal((await SA("/admin/users", "POST", { name: "Link User", email })).status, 201);
  const mail = await lastMail(email, "adminInvite");
  assert.ok(mail, "invite mail queued in the outbox");
  const u = await User.findOne({ where: { email } });
  const row = await VerificationToken.findOne({ where: { UserId: u.id, purpose: "password_reset", consumedAt: null } });
  // Only the SHA-256 hash is stored, never the raw token.
  assert.equal(row.tokenHash, crypto.createHash("sha256").update(mail.token).digest("hex"));
  assert.notEqual(row.tokenHash, mail.token);
  const ttl = row.expiresAt.getTime() - Date.now();
  assert.ok(ttl > 23.9 * 3600e3 && ttl <= 24 * 3600e3, `ttl ${ttl}`);
  // Expired link is refused.
  await row.update({ expiresAt: new Date(Date.now() - 1000) });
  assert.equal((await req("/auth/password/reset", "POST", { token: mail.token, password: "Passw0rd-new1" })).status, 400);
  await row.update({ expiresAt: new Date(Date.now() + 3600e3) });
  // Valid once, then refused.
  assert.equal((await req("/auth/password/reset", "POST", { token: mail.token, password: "Passw0rd-new1" })).status, 200);
  assert.equal((await req("/auth/password/reset", "POST", { token: mail.token, password: "Passw0rd-new2" })).status, 400);
  assert.equal((await req("/auth/login", "POST", { email, password: "Passw0rd-new1" })).status, 200);
  assert.equal((await User.findOne({ where: { email } })).emailVerified, true);
});

test("staff roles: create and role change are super_admin only", async () => {
  for (const role of ["moderator", "admin", "super_admin"]) {
    assert.equal((await AD("/admin/users", "POST", newUser({ role }))).status, 403, `admin creates ${role}`);
    assert.equal((await SA("/admin/users", "POST", newUser({ role }))).status, 201, `super_admin creates ${role}`);
  }
  assert.equal((await AD(`/admin/users/${ids.target}`, "PATCH", { role: "moderator" })).status, 403);
  assert.equal((await AD(`/admin/users/${ids.mod}`, "PATCH", { role: "member" })).status, 403);
  assert.equal((await AD(`/admin/users/${ids.ad2}`, "PATCH", { name: "Renamed" })).status, 403, "admin cannot touch another admin");
  assert.equal((await AD(`/admin/users/${ids.sa2}`, "GET")).status, 200, "admin may view");
  const ok = await SA(`/admin/users/${ids.target}`, "PATCH", { role: "moderator" });
  assert.equal(ok.status, 200);
  assert.equal((await User.findByPk(ids.target)).role, "moderator");
  assert.equal((await SA(`/admin/users/${ids.target}`, "PATCH", { role: "member" })).status, 200);
});

test("last super_admin can never be demoted or suspended", async () => {
  await User.update({ status: "suspended" }, { where: { role: "super_admin", id: { [(await import("sequelize")).Op.ne]: ids.sa } } });
  // sa is now the only active super_admin: even the account itself is refused (not "cannot_modify_self").
  for (const body of [{ role: "admin" }, { status: "suspended" }]) {
    const r = await SA(`/admin/users/${ids.sa}`, "PATCH", body);
    assert.equal(r.status, 409);
    assert.equal(r.body.error, "last_super_admin");
  }
  assert.equal((await User.findByPk(ids.sa)).role, "super_admin");
  // Restore the others: a second active super_admin exists, so sa2 can be demoted by sa.
  await User.update({ status: "active" }, { where: { role: "super_admin" } });
  assert.equal((await SA(`/admin/users/${ids.sa2}`, "PATCH", { role: "admin" })).status, 200);
  await User.update({ role: "super_admin" }, { where: { id: ids.sa2 } });
  // Self change is otherwise refused.
  assert.equal((await SA(`/admin/users/${ids.sa}`, "PATCH", { role: "admin" })).status, 400);
});

test("edit: allow-list, unknown field, diff in audit, old action API still works", async () => {
  const r = await AD(`/admin/users/${ids.target}`, "PATCH", { name: "Target Renamed", phone: "+20 111 222 3333", language: "en", bio: "hello", reason: "support ticket 7" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.changed.sort(), ["bio", "language", "name", "phone"]);
  const a = JSON.parse((await lastAudit("admin_user_update", ids.target)).details);
  assert.deepEqual(a.diff.name, { from: "User target", to: "Target Renamed" });
  assert.equal(a.diff.language.to, "en");
  assert.equal(a.reason, "support ticket 7");
  assert.ok(a.requestId && a.ip);
  const unk = await AD(`/admin/users/${ids.target}`, "PATCH", { passwordHash: "x", role: "member" });
  assert.equal(unk.status, 400);
  assert.equal(unk.body.error, "unknown_field");
  assert.equal((await AD(`/admin/users/${ids.target}`, "PATCH", {})).status, 400);
  assert.equal((await AD(`/admin/users/${ids.target}`, "PATCH", { username: "u" })).status, 400);
  assert.equal((await AD(`/admin/users/${ids.target}`, "PATCH", { email: "mem@example.test" })).status, 409);
  assert.equal((await AD(`/admin/users/not-a-uuid`, "PATCH", { bio: "x" })).status, 404);
  // Older action API (account.js) is untouched.
  assert.equal((await AD(`/admin/users/${ids.target}`, "PATCH", { action: "suspend", reason: "r" })).status, 200);
  assert.equal((await User.findByPk(ids.target)).status, "suspended");
  assert.equal((await AD(`/admin/users/${ids.target}`, "PATCH", { action: "reinstate" })).status, 200);
  assert.equal((await AD("/admin/users?role=member&status=active&q=Target")).status, 200);
});

test("email change forces re-verification and mails the new address", async () => {
  await User.update({ emailVerified: true, emailVerifiedAt: new Date() }, { where: { id: ids.target } });
  const r = await AD(`/admin/users/${ids.target}`, "PATCH", { email: "Target.New@example.test" });
  assert.equal(r.status, 200);
  assert.equal(r.body.verificationSent, true);
  const u = await User.findByPk(ids.target);
  assert.equal(u.email, "target.new@example.test");
  assert.equal(u.emailVerified, false);
  assert.equal(u.emailVerifiedAt, null);
  const mail = await lastMail("target.new@example.test", "verifyEmail");
  assert.ok(mail?.token);
  const a = JSON.parse((await lastAudit("admin_user_update", ids.target)).details);
  assert.equal(a.diff.email.to, "target.new@example.test");
  assert.equal(a.diff.emailVerified.to, false);
  // Admin-asserted verification in the same request is respected and sends no mail.
  const before = await OutboxMessage.count();
  assert.equal((await AD(`/admin/users/${ids.target}`, "PATCH", { email: "target2@example.test", emailVerified: true })).status, 200);
  assert.equal((await User.findByPk(ids.target)).emailVerified, true);
  assert.equal(await OutboxMessage.count(), before);
  await User.update({ email: "target@example.test" }, { where: { id: ids.target } });
});

test("verify-email, resend-verification, send-reset-link", async () => {
  await User.update({ emailVerified: false, emailVerifiedAt: null }, { where: { id: ids.target } });
  assert.equal((await AD(`/admin/users/${ids.target}/resend-verification`, "POST")).status, 200);
  assert.ok(await lastMail("target@example.test", "verifyEmail"));
  assert.equal((await AD(`/admin/users/${ids.target}/verify-email`, "POST")).status, 200);
  const u = await User.findByPk(ids.target);
  assert.equal(u.emailVerified, true);
  assert.ok(u.emailVerifiedAt);
  const a = JSON.parse((await lastAudit("admin_user_verify_email", ids.target)).details);
  assert.deepEqual(a.diff.emailVerified, { from: false, to: true });
  assert.equal((await AD(`/admin/users/${ids.target}/resend-verification`, "POST")).body.error, "already_verified");
  assert.equal((await AD(`/admin/users/${ids.target}/send-reset-link`, "POST")).status, 200);
  const mail = await lastMail("target@example.test", "passwordReset");
  const row = await VerificationToken.findOne({ where: { UserId: ids.target, purpose: "password_reset", consumedAt: null } });
  assert.equal(row.tokenHash, crypto.createHash("sha256").update(mail.token).digest("hex"));
  assert.ok(await lastAudit("admin_user_send_reset_link", ids.target));
  // Admin cannot act on a staff account; super_admin can.
  assert.equal((await AD(`/admin/users/${ids.ad2}/send-reset-link`, "POST")).status, 403);
  assert.equal((await SA(`/admin/users/${ids.ad2}/send-reset-link`, "POST")).status, 200);
  assert.equal((await AD(`/admin/users/${ids.ad}/force-logout`, "POST")).status, 400, "no self action");
});

test("force logout revokes every session and unlock clears the lock", async () => {
  const email = "target@example.test";
  const l1 = await req("/auth/login", "POST", { email, password: "abcdef1234" });
  const l2 = await req("/auth/login", "POST", { email, password: "abcdef1234" });
  assert.equal(l1.status, 200);
  assert.equal((await req("/me", "GET", undefined, l1.cookie)).body.user?.id, ids.target);
  assert.ok((await Session.count({ where: { UserId: ids.target } })) >= 2);
  const detail = await AD(`/admin/users/${ids.target}`);
  assert.ok(detail.body.sessions.length >= 2);
  assert.equal(JSON.stringify(detail.body).includes("tokenHash"), false);
  const r = await AD(`/admin/users/${ids.target}/force-logout`, "POST");
  assert.equal(r.status, 200);
  assert.ok(r.body.sessionsRevoked >= 2);
  assert.equal(await Session.count({ where: { UserId: ids.target } }), 0);
  for (const c of [l1.cookie, l2.cookie]) assert.equal((await req("/me", "GET", undefined, c)).body.user ?? null, null);
  assert.ok(await lastAudit("admin_user_force_logout", ids.target));

  await User.update({ failedLoginCount: 7, lockedUntil: new Date(Date.now() + 3600e3) }, { where: { id: ids.target } });
  assert.equal((await req("/auth/login", "POST", { email, password: "abcdef1234" })).status === 200, false, "locked");
  assert.equal((await AD(`/admin/users/${ids.target}/unlock`, "POST")).status, 200);
  const u = await User.findByPk(ids.target);
  assert.equal(u.failedLoginCount, 0);
  assert.equal(u.lockedUntil, null);
  const a = JSON.parse((await lastAudit("admin_user_unlock", ids.target)).details);
  assert.equal(a.diff.failedLoginCount.from, 7);
  assert.equal(a.diff.failedLoginCount.to, 0);
  assert.equal((await req("/auth/login", "POST", { email, password: "abcdef1234" })).status, 200);
});

test("suspend or role change through PATCH ends the sessions", async () => {
  await req("/auth/login", "POST", { email: "mem@example.test", password: "abcdef1234" });
  assert.ok((await Session.count({ where: { UserId: ids.mem } })) >= 1);
  const r = await AD(`/admin/users/${ids.mem}`, "PATCH", { status: "suspended", reason: "spam" });
  assert.equal(r.status, 200);
  assert.equal(await Session.count({ where: { UserId: ids.mem } }), 0);
  const u = await User.findByPk(ids.mem);
  assert.equal(u.suspensionReason, "spam");
  assert.equal((await AD(`/admin/users/${ids.mem}`, "PATCH", { status: "active" })).status, 200);
});

test("PII masked for admin, visible for super_admin; masks in audit trail too", async () => {
  await User.update({ phone: "+201001234567" }, { where: { id: ids.target } });
  await SA(`/admin/users/${ids.target}`, "PATCH", { phone: "+201009998877" });
  const a = await AD(`/admin/users/${ids.target}`);
  assert.equal(a.body.piiMasked, true);
  assert.equal(a.body.profile.email, maskEmail("target@example.test"));
  assert.notEqual(a.body.profile.email, "target@example.test");
  assert.equal(a.body.profile.phone, maskPhone("+201009998877"));
  assert.equal(a.body.profile.phone.endsWith("77"), true);
  const text = JSON.stringify(a.body);
  assert.equal(text.includes("target@example.test"), false);
  assert.equal(text.includes("201009998877"), false);
  assert.equal(text.includes("201001234567"), false);
  const s = await SA(`/admin/users/${ids.target}`);
  assert.equal(s.body.piiMasked, false);
  assert.equal(s.body.profile.email, "target@example.test");
  assert.equal(s.body.profile.phone, "+201009998877");
  assert.ok(s.body.auditTrail.some((x) => x.details.includes("201009998877")));
  // PATCH and create responses are masked for admin too.
  const p = await AD(`/admin/users/${ids.target}`, "PATCH", { bio: "again" });
  assert.equal(p.body.user.email, maskEmail("target@example.test"));
  // The old list is unchanged (existing behavior).
  assert.equal((await AD("/admin/users")).status, 200);
});

test("detail includes memberships, subscriptions, payments, reports, moderation, audit, notes, tags", async () => {
  const d = await SA(`/admin/users/${ids.target}`);
  assert.equal(d.status, 200);
  for (const k of ["profile", "memberships", "sessions", "subscriptions", "payments", "reports", "moderation", "auditTrail", "notes", "tags"])
    assert.ok(k in d.body, k);
  assert.ok(Array.isArray(d.body.reports.about) && Array.isArray(d.body.reports.by));
  assert.ok(d.body.auditTrail.some((x) => x.action === "admin_user_update"));
  assert.equal((await SA("/admin/users/00000000-0000-4000-8000-000000000000")).status, 404);
  assert.equal((await SA("/admin/users/nope")).status, 404);
});

test("notes: add, list, audited without the note text", async () => {
  assert.equal((await AD(`/admin/users/${ids.target}/notes`, "POST", { body: "" })).status, 400);
  const r = await AD(`/admin/users/${ids.target}/notes`, "POST", { body: "called, wants a refund" });
  assert.equal(r.status, 201);
  const l = await AD(`/admin/users/${ids.target}/notes`);
  assert.equal(l.body.items[0].body, "called, wants a refund");
  assert.equal(l.body.items[0].authorName, "User ad");
  const a = (await lastAudit("admin_user_note_add", ids.target)).details;
  assert.equal(a.includes("refund"), false);
  assert.equal(JSON.parse(a).noteId, r.body.id);
});

test("old audit callers still store a plain string", async () => {
  const r = await AD("/admin/tags", "POST", { name: "plain-audit" });
  assert.equal(r.status, 201);
  const row = await AuditLog.findOne({ where: { action: "create_tag" }, order: [["createdAt", "DESC"]] });
  assert.equal(row.details, "plain-audit");
});

test("rate limit: writes are capped per staff member", async () => {
  await mk("rl", "admin");
  process.env.RATE_LIMIT_DISABLED = "false";
  try {
    let limited = 0;
    for (let i = 0; i < 65; i++) {
      const r = await as("rl")(`/admin/users/${ids.target}/unlock`, "POST");
      if (r.status === 429) limited++;
    }
    assert.ok(limited >= 1, "429 after the cap");
    assert.equal((await as("rl")(`/admin/users/${ids.target}`)).status, 200, "reads are not limited");
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
  }
});

test("migration 0019 is named and idempotent", async () => {
  const m = await import("./migrations/0019_admin_users.js");
  assert.equal(m.name, "0019_admin_users");
  const { Sequelize } = await import("sequelize");
  await m.up(sequelize.getQueryInterface(), Sequelize, undefined);
  assert.ok((await sequelize.getQueryInterface().describeTable("Users")).phone);
});
