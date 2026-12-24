// Admin broadcasts (spec 7 item 12): segment counting, plain-text templates with
// one placeholder, idempotent and resumable delivery, preferences and blocked
// members, the per-day cap, two-person approval above 500, scheduling and the
// email flag. No real email is sent: the email channel only writes outbox rows.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { Op } from "sequelize";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
process.env.BROADCAST_BATCH_DELAY_MS = "0";
process.env.RATE_LIMIT_ADMIN_BROADCAST_READ_PER_MIN = "4";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-bcast-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const {
  initDb, sequelize, User, Community, Membership, Tag, UserTag, Plan, Subscription, Block, Notification, NotificationPreference,
  Broadcast, BroadcastRecipient, BroadcastTemplate, AuditLog, OutboxMessage, ApprovalRequest,
} = await import("./db.js");
const { config } = await import("./config.js");
const { cleanText, renderText, normalizeSegment, processBroadcasts, countSegment, runBatch } = await import("./broadcasts.js");
const { resetLimiters } = await import("./ratelimit.js");
const { templates } = await import("./email.js");
const { default: app } = await import("./index.js");

let server, base;
const cookies = {};
const ids = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: method === "GET" || body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function signup(email, role) {
  const r = await signupLogin(req, { name: "User " + email.split("@")[0], email, password: "abcdef1234", persona: "launchpad" });
  if (role) await User.update({ role }, { where: { email } });
  return r.cookie;
}
const A = (route, method = "GET", body) => req(route, method, body, cookies.admin);
const B = (route, method = "GET", body) => req(route, method, body, cookies.admin2);
const M = (route, method = "GET", body) => req(route, method, body, cookies.member);
const originalCfg = { ...config.broadcast };
const resetCfg = () => Object.assign(config.broadcast, originalCfg);

let seq = 0;
// A fresh community with n active members; returns { slug, users }.
async function group(n, over = {}) {
  const tag = `g${++seq}${Math.random().toString(36).slice(2, 6)}`;
  const c = await Community.create({ slug: `bc-${tag}`, nameAr: tag, nameEn: tag });
  const users = [];
  for (let i = 0; i < n; i++) {
    const u = await User.create({ name: `Member ${tag} ${i}`, username: `m${tag}${i}`, email: `${tag}-${i}@example.test`, passwordHash: "x", emailVerified: true, language: "en", ...over });
    await Membership.create({ UserId: u.id, CommunityId: c.id });
    users.push(u);
  }
  return { slug: c.slug, community: c, users };
}
const draft = async (segment, over = {}) =>
  (await A("/admin/broadcasts", "POST", { segment, bodyEn: "Hello {{name}}", bodyAr: "مرحبا {{name}}", subjectEn: "News", subjectAr: "خبر", ...over })).body;
const sendNow = (id, count, extra = {}) => A(`/admin/broadcasts/${id}/send`, "POST", { confirmCount: count, ...extra });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  cookies.member = await signup("bc-member@example.test");
  cookies.admin = await signup("bc-admin@example.test", "admin");
  cookies.admin2 = await signup("bc-admin2@example.test", "admin");
  cookies.mod = await signup("bc-mod@example.test", "moderator");
  for (const [k, e] of [["member", "bc-member"], ["admin", "bc-admin"], ["admin2", "bc-admin2"]]) ids[k] = (await User.findOne({ where: { email: `${e}@example.test` } })).id;
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("only admin and super_admin reach the routes", async () => {
  assert.equal((await req("/admin/broadcasts")).status, 401);
  assert.equal((await M("/admin/broadcasts")).status, 403);
  assert.equal((await req("/admin/broadcasts", "GET", undefined, cookies.mod)).status, 403);
  assert.equal((await M("/admin/broadcasts", "POST", { segment: {}, bodyEn: "x" })).status, 403);
  assert.equal((await M("/admin/broadcast-templates")).status, 403);
  assert.equal((await A("/admin/broadcasts")).status, 200);
});

test("segment counting: filters combine, only active accounts match", async () => {
  const g = await group(6);
  const [a, b, c, d, e, f] = g.users;
  await b.update({ persona: "hrconnect" });
  await c.update({ role: "moderator" });
  await d.update({ status: "suspended" });
  await e.update({ isDeleted: true, status: "deleted" });
  await f.update({ bannedAt: new Date(), status: "suspended" });
  await a.update({ emailVerified: false });
  const tag = await Tag.create({ name: `t${seq}`, nameKey: `t${seq}` });
  await UserTag.create({ UserId: b.id, TagId: tag.id });
  const plan = await Plan.create({ code: `pl${seq}`, nameAr: "خ", nameEn: "P", monthlyEgp: 1, yearlyEgp: 10, active: true });
  await Subscription.create({ UserId: b.id, PlanId: plan.id, billingCycle: "monthly", status: "active", amountEgp: 1 });
  const count = async (seg) => (await A("/admin/broadcasts/segment/count", "POST", { segment: { community: g.slug, ...seg } })).body.count;
  assert.equal(await count({}), 3); // a, b, c (d suspended, e deleted, f banned)
  assert.equal(await count({ persona: "hrconnect" }), 1);
  assert.equal(await count({ role: "moderator" }), 1);
  assert.equal(await count({ verified: false }), 1);
  assert.equal(await count({ verified: true }), 2);
  assert.equal(await count({ tags: [tag.id] }), 1);
  assert.equal(await count({ plan: plan.code }), 1);
  assert.equal(await count({ plan: "nope" }), 0);
  assert.equal(await count({ joinFrom: "2999-01-01" }), 0);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(await count({ joinFrom: today, joinTo: today }), 3);
  assert.equal((await A("/admin/broadcasts/segment/count", "POST", { segment: { community: "no-such-community" } })).body.count, 0);
  assert.equal((await A("/admin/broadcasts/segment/count", "POST", { segment: { role: "root" } })).status, 400);
  assert.equal((await A("/admin/broadcasts/segment/count", "POST", { segment: { email: "x@y.z" } })).status, 400);
  assert.equal((await A("/admin/broadcasts/segment/count", "POST", { segment: { tags: ["nope"] } })).status, 400);
});

test("preview shows at most 20 members and no personal data", async () => {
  const g = await group(25);
  const r = await A("/admin/broadcasts/segment/preview", "POST", { segment: { community: g.slug } });
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 25);
  assert.equal(r.body.items.length, 20);
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes("example.test") && !text.includes("Member ") && !text.includes(g.users[0].id));
  assert.deepEqual(Object.keys(r.body.items[0]).sort(), ["joinedMonth", "language", "persona", "ref", "role"]);
  assert.equal(r.body.tooFew, false);
});

test("preview of fewer than 5 members shows no sample (a small group could be identified)", async () => {
  const g4 = await group(4);
  const small = await A("/admin/broadcasts/segment/preview", "POST", { segment: { community: g4.slug } });
  assert.deepEqual(small.body, { count: 4, items: [], tooFew: true });
  const g5 = await group(5);
  const ok = await A("/admin/broadcasts/segment/preview", "POST", { segment: { community: g5.slug } });
  assert.equal(ok.body.items.length, 5);
  assert.equal(ok.body.tooFew, false);
});

test("placeholder rules and escaping", async () => {
  assert.equal(cleanText("Hi {{name}} and {{ name }}", 100), "Hi {{name}} and {{ name }}");
  assert.equal(cleanText("Hi {{email}}", 100), null);
  assert.equal(cleanText("<b>Hi</b>", 100), null);
  assert.equal(cleanText("<script>alert(1)</script>", 100), null);
  assert.equal(cleanText("x".repeat(101), 100), null);
  assert.equal(cleanText("5 < 6 and 7 > 3", 100), "5 < 6 and 7 > 3");
  assert.equal(renderText("Hi {{name}}!", "Sara"), "Hi Sara!");
  // "$&" and a name that holds the placeholder are plain text, not expanded.
  assert.equal(renderText("Hi {{name}}", "A$&B"), "Hi A$&B");
  assert.equal(renderText("Hi {{name}}", "{{name}}"), "Hi {{name}}");
  assert.equal(renderText("Hi {{name}}", "<img src=x>Bob"), "Hi img src=xBob");
  // The email template escapes whatever the text holds.
  const mail = templates.broadcast({ subject: 'A & "B"', body: "5 < 6 <script>x</script>\nline two" });
  assert.ok(!mail.html.includes("<script>"));
  assert.ok(mail.html.includes("&lt;script&gt;"));
  assert.ok(mail.html.includes("A &amp; &quot;B&quot;"));
  // The API refuses HTML and other placeholders.
  assert.equal((await A("/admin/broadcast-templates", "POST", { name: "Bad", bodyEn: "<b>x</b>" })).body.error, "invalid_body");
  assert.equal((await A("/admin/broadcast-templates", "POST", { name: "Bad", bodyEn: "{{email}}" })).body.error, "invalid_body");
  assert.equal((await A("/admin/broadcast-templates", "POST", { name: "Bad", bodyEn: "ok", subjectEn: "<i>x</i>" })).body.error, "invalid_subject");
  assert.equal(normalizeSegment({ role: "member" }).segment.role, "member");
});

test("template CRUD is audited", async () => {
  const made = await A("/admin/broadcast-templates", "POST", { name: "Welcome", subjectAr: "أهلا", subjectEn: "Welcome", bodyAr: "مرحبا {{name}}", bodyEn: "Welcome {{name}}" });
  assert.equal(made.status, 201);
  const id = made.body.id;
  assert.ok((await A("/admin/broadcast-templates")).body.items.some((t) => t.id === id));
  const upd = await A(`/admin/broadcast-templates/${id}`, "PATCH", { bodyEn: "Hello {{name}}" });
  assert.equal(upd.body.bodyEn, "Hello {{name}}");
  assert.equal((await A(`/admin/broadcast-templates/${id}`, "PATCH", { bodyEn: "", bodyAr: "" })).body.error, "invalid_body");
  assert.equal((await A(`/admin/broadcast-templates/${id}`, "DELETE")).status, 200);
  assert.equal(await BroadcastTemplate.count({ where: { id } }), 0);
  assert.equal((await A(`/admin/broadcast-templates/${id}`, "DELETE")).status, 404);
  for (const action of ["broadcast_template_create", "broadcast_template_update", "broadcast_template_delete"]) {
    const row = await AuditLog.findOne({ where: { action, subjectId: id } });
    assert.ok(row, action);
    assert.ok(JSON.parse(row.details).requestId !== undefined);
  }
  // A broadcast can start from a template; the text is copied.
  const t2 = (await A("/admin/broadcast-templates", "POST", { name: "T2", bodyEn: "From template {{name}}" })).body;
  const b = await A("/admin/broadcasts", "POST", { templateId: t2.id, segment: {} });
  assert.equal(b.status, 201);
  assert.equal(b.body.bodyEn, "From template {{name}}");
  assert.equal(b.body.templateId, t2.id);
});

test("send now: confirmation, in-app notification with the name, audit, no resend", async () => {
  const g = await group(3);
  const d = await draft({ community: g.slug });
  assert.equal(d.status, "draft");
  // The count must be named.
  const bad = await sendNow(d.id, 99);
  assert.equal(bad.status, 409);
  assert.equal(bad.body.error, "confirm_count_mismatch");
  assert.equal(bad.body.count, 3);
  assert.equal((await A(`/admin/broadcasts/${d.id}/send`, "POST", {})).status, 409);
  const ok = await sendNow(d.id, 3);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, "sent");
  assert.equal(ok.body.sentCount, 3);
  const n = await Notification.findOne({ where: { UserId: g.users[0].id, kind: "broadcast" } });
  assert.equal(n.text, `News - Hello ${g.users[0].name}`);
  assert.ok(n.href.includes(d.id));
  // Sent twice = refused; processing again changes nothing.
  assert.equal((await sendNow(d.id, 3)).body.error, "invalid_state");
  await processBroadcasts();
  assert.equal(await Notification.count({ where: { kind: "broadcast", href: n.href } }), 3);
  assert.equal(await BroadcastRecipient.count({ where: { BroadcastId: d.id } }), 3);
  const detail = (await A(`/admin/broadcasts/${d.id}`)).body;
  assert.equal(detail.progress.sent, 3);
  for (const action of ["broadcast_create", "broadcast_send", "broadcast_recipients_materialized", "broadcast_batch", "broadcast_completed"])
    assert.ok(await AuditLog.findOne({ where: { action, subjectId: d.id } }), action);
  // Arabic members get the Arabic text.
  const ar = await group(1, { language: "ar" });
  const d2 = await draft({ community: ar.slug });
  await sendNow(d2.id, 1);
  assert.match((await Notification.findOne({ where: { UserId: ar.users[0].id, kind: "broadcast" } })).text, /^خبر - مرحبا /);
});

test("idempotent per member and resumable after a restart", async () => {
  const g = await group(4);
  const d = await draft({ community: g.slug });
  // Start "sending" without running the job (as if the process died right after).
  await Broadcast.update({ status: "sending", scheduledAt: new Date(), startedAt: new Date(), recipientCount: 4 }, { where: { id: d.id } });
  // A crash after materializing: rows exist, one is stuck in "sending" with its
  // notification already written, another is stuck without one.
  await BroadcastRecipient.bulkCreate(g.users.map((u) => ({ BroadcastId: d.id, UserId: u.id })));
  await Broadcast.update({ materializedAt: new Date() }, { where: { id: d.id } });
  const href = `/notifications#broadcast-${d.id}`;
  await Notification.create({ UserId: g.users[0].id, kind: "broadcast", text: "done already", href });
  await BroadcastRecipient.update({ status: "sending" }, { where: { BroadcastId: d.id, UserId: g.users[0].id } });
  await BroadcastRecipient.update({ status: "sending" }, { where: { BroadcastId: d.id, UserId: g.users[1].id } });
  // Rows that a live runner could still own are left alone: only rows that have
  // sat in "sending" for a few minutes are recovered.
  await processBroadcasts();
  assert.equal((await Broadcast.findByPk(d.id)).status, "sending", "waits for the rows another runner may own");
  assert.equal(await BroadcastRecipient.count({ where: { BroadcastId: d.id, status: "sending" } }), 2);
  await sequelize.query('UPDATE "BroadcastRecipients" SET "updatedAt" = :old WHERE "BroadcastId" = :id AND "status" = \'sending\'', {
    replacements: { old: sequelize.getDialect() === "sqlite" ? new Date(Date.now() - 10 * 60_000).toISOString().replace("T", " ").replace("Z", " +00:00") : new Date(Date.now() - 10 * 60_000), id: d.id },
  });
  await processBroadcasts();
  await processBroadcasts(); // a second run is harmless
  assert.equal((await Broadcast.findByPk(d.id)).status, "sent");
  const per = async (u) => Notification.count({ where: { UserId: u.id, kind: "broadcast", href } });
  for (const u of g.users) assert.equal(await per(u), 1, "exactly one notification each");
  assert.equal(await BroadcastRecipient.count({ where: { BroadcastId: d.id, status: "sent" } }), 4);
  // Materializing again cannot add a second row for a member.
  await assert.rejects(BroadcastRecipient.create({ BroadcastId: d.id, UserId: g.users[0].id }));
});

test("batches of 200 and a canceled broadcast stops", async () => {
  const g = await group(0);
  const rows = [];
  for (let i = 0; i < 450; i++) rows.push({ name: `Bulk ${i}`, username: `bulk${seq}x${i}`, email: `bulk${seq}x${i}@example.test`, passwordHash: "x", emailVerified: true, language: "en" });
  const made = await User.bulkCreate(rows);
  await Membership.bulkCreate(made.map((u) => ({ UserId: u.id, CommunityId: g.community.id })));
  const d = await draft({ community: g.slug });
  const r = await sendNow(d.id, 450);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "sent");
  assert.equal(r.body.sentCount, 450);
  const batches = await AuditLog.findAll({ where: { action: "broadcast_batch", subjectId: d.id } });
  assert.deepEqual(batches.map((b) => JSON.parse(b.details).batch).sort((x, y) => y - x), [200, 200, 50]);
  // Free the day's allowance for the tests below.
  await Broadcast.update({ scheduledAt: new Date(Date.now() - 5 * 86400_000) }, { where: { id: d.id } });
});

test("cancel: a scheduled broadcast never sends, a sending one stops", async () => {
  const g = await group(2);
  const d = await draft({ community: g.slug });
  const when = new Date(Date.now() + 3600_000).toISOString();
  assert.equal((await A(`/admin/broadcasts/${d.id}/schedule`, "POST", { confirmCount: 2, scheduledAt: new Date(Date.now() - 1000).toISOString() })).body.error, "invalid_schedule");
  const s = await A(`/admin/broadcasts/${d.id}/schedule`, "POST", { confirmCount: 2, scheduledAt: when });
  assert.equal(s.status, 200);
  assert.equal(s.body.status, "scheduled");
  // Scheduled ones cannot be edited.
  assert.equal((await A(`/admin/broadcasts/${d.id}`, "PATCH", { bodyEn: "x" })).body.error, "invalid_state");
  const c = await A(`/admin/broadcasts/${d.id}/cancel`, "POST");
  assert.equal(c.body.status, "canceled");
  assert.equal((await A(`/admin/broadcasts/${d.id}/cancel`, "POST")).body.error, "invalid_state");
  await Broadcast.update({ scheduledAt: new Date(Date.now() - 1000) }, { where: { id: d.id } });
  await processBroadcasts();
  assert.equal(await Notification.count({ where: { href: `/notifications#broadcast-${d.id}` } }), 0);
  assert.ok(await AuditLog.findOne({ where: { action: "broadcast_cancel", subjectId: d.id } }));
});

test("scheduling: the job picks only due broadcasts", async () => {
  const g = await group(2);
  const due = await draft({ community: g.slug }, { bodyEn: "due {{name}}" });
  const later = await draft({ community: g.slug }, { bodyEn: "later {{name}}" });
  for (const d of [due, later]) {
    const r = await A(`/admin/broadcasts/${d.id}/schedule`, "POST", { confirmCount: 2, scheduledAt: new Date(Date.now() + 7200_000).toISOString() });
    assert.equal(r.status, 200);
  }
  await processBroadcasts();
  assert.equal((await Broadcast.findByPk(due.id)).status, "scheduled", "not due yet");
  await Broadcast.update({ scheduledAt: new Date(Date.now() - 5000) }, { where: { id: due.id } });
  const res = await processBroadcasts();
  assert.equal(res.started >= 1, true);
  assert.equal((await Broadcast.findByPk(due.id)).status, "sent");
  assert.equal((await Broadcast.findByPk(later.id)).status, "scheduled");
  assert.equal(await Notification.count({ where: { href: `/notifications#broadcast-${due.id}` } }), 2);
  assert.equal(await Notification.count({ where: { href: `/notifications#broadcast-${later.id}` } }), 0);
  assert.ok(await AuditLog.findOne({ where: { action: "broadcast_started", subjectId: due.id } }));
});

test("preferences and blocked members are skipped", async () => {
  const g = await group(6);
  const [off, kinds, blockedByMember, blockedByAdmin, suspendedLater, normal] = g.users;
  await NotificationPreference.create({ UserId: off.id, inApp: false });
  await NotificationPreference.create({ UserId: kinds.id, kinds: JSON.stringify(["event_ticket"]) });
  await Block.create({ UserId: blockedByMember.id, BlockedUserId: ids.admin });
  await Block.create({ UserId: ids.admin, BlockedUserId: blockedByAdmin.id });
  const d = await draft({ community: g.slug });
  // A member suspended after the audience was counted is skipped too.
  await suspendedLater.update({ status: "suspended" });
  const ok = await sendNow(d.id, 5);
  assert.equal(ok.body.status, "sent");
  const got = async (u) => Notification.count({ where: { UserId: u.id, kind: "broadcast" } });
  assert.equal(await got(normal), 1);
  for (const u of [off, kinds, blockedByMember, blockedByAdmin]) assert.equal(await got(u), 0, u.name);
  const detail = (await A(`/admin/broadcasts/${d.id}`)).body;
  assert.equal(detail.sentCount, 1);
  assert.equal(detail.skippedCount, 4);
  assert.deepEqual(detail.skipReasons, { preference: 2, blocked: 2 });
});

test("daily cap", async () => {
  // Earlier tests used today's allowance: move them to a past day first.
  await Broadcast.update({ scheduledAt: new Date(Date.now() - 5 * 86400_000) }, { where: { status: { [Op.in]: ["scheduled", "sending", "sent"] } } });
  config.broadcast.maxPerDay = 5;
  try {
    const g = await group(4);
    const d1 = await draft({ community: g.slug });
    const d2 = await draft({ community: g.slug });
    const cfg = (await A("/admin/broadcasts/config")).body;
    assert.equal(cfg.maxPerDay, 5);
    const first = await sendNow(d1.id, 4);
    assert.equal(first.status, 200);
    const second = await sendNow(d2.id, 4);
    assert.equal(second.status, 409);
    assert.equal(second.body.error, "daily_cap_exceeded");
    assert.equal(second.body.cap, 5);
    assert.ok(second.body.used >= 4);
    // A canceled broadcast frees nothing that was already sent, but a draft never counts.
    assert.equal((await Broadcast.findByPk(d2.id)).status, "draft");
    // The next day has room.
    const tomorrow = new Date(Date.now() + 26 * 3600_000).toISOString();
    const sch = await A(`/admin/broadcasts/${d2.id}/schedule`, "POST", { confirmCount: 4, scheduledAt: tomorrow });
    assert.equal(sch.status, 200);
  } finally {
    resetCfg();
  }
});

test("more than 500 recipients needs a second admin; the grant is bound and single use", async () => {
  assert.equal(config.broadcast.approvalThreshold, 500);
  config.broadcast.approvalThreshold = 2; // same code path as 500, small data
  try {
    const g = await group(3);
    const d = await draft({ community: g.slug });
    // Needs a reason before a request exists.
    assert.equal((await sendNow(d.id, 3)).body.error, "reason_required");
    const asked = await sendNow(d.id, 3, { reason: "monthly update to the community" });
    assert.equal(asked.status, 201);
    assert.equal((await Broadcast.findByPk(d.id)).status, "draft", "nothing sent yet");
    const approvalId = asked.body.id;
    // Not approved yet; the requester cannot approve their own request.
    assert.equal((await sendNow(d.id, 3, { approvalId })).body.error, "approval_pending");
    assert.equal((await A(`/admin/approvals/${approvalId}/approve`, "POST", { note: "ok" })).body.error, "self_approval_forbidden");
    assert.equal((await M(`/admin/approvals/${approvalId}/approve`, "POST", {})).status, 403);
    const dec = await B(`/admin/approvals/${approvalId}/approve`, "POST", { note: "ok" });
    assert.equal(dec.status, 200);
    // Editing the text after approval voids the grant.
    await A(`/admin/broadcasts/${d.id}`, "PATCH", { bodyEn: "Changed {{name}}" });
    assert.equal((await sendNow(d.id, 3, { approvalId })).body.error, "approval_mismatch");
    // A new request for the edited content, approved, then sent once.
    const again = await sendNow(d.id, 3, { reason: "second request after the edit" });
    assert.equal(again.status, 201);
    assert.equal((await B(`/admin/approvals/${again.body.id}/approve`, "POST", {})).status, 200);
    assert.equal((await sendNow(d.id, 99, { approvalId: again.body.id })).body.error, "confirm_count_mismatch");
    const ok = await sendNow(d.id, 3, { approvalId: again.body.id });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.status, "sent");
    assert.equal(ok.body.sentCount, 3);
    // Single use: the same grant cannot start another broadcast copy of it.
    const row = await ApprovalRequest.findByPk(again.body.id);
    assert.ok(JSON.parse(row.payload).usedAt);
    assert.ok(await AuditLog.findOne({ where: { action: "approve_request", subjectId: d.id } }));
    assert.equal(JSON.parse((await AuditLog.findOne({ where: { action: "broadcast_send", subjectId: d.id } })).details).approvalId, again.body.id);
  } finally {
    resetCfg();
  }
  // At or below the threshold no approval is asked (default 500).
  const g2 = await group(3);
  const d2 = await draft({ community: g2.slug });
  assert.equal((await sendNow(d2.id, 3)).status, 200);
});

test("501 recipients really do need approval at the default threshold", async () => {
  const g = await group(0);
  const rows = [];
  for (let i = 0; i < 501; i++) rows.push({ name: `Big ${i}`, username: `big${seq}x${i}`, email: `big${seq}x${i}@example.test`, passwordHash: "x", emailVerified: true });
  const made = await User.bulkCreate(rows);
  await Membership.bulkCreate(made.map((u) => ({ UserId: u.id, CommunityId: g.community.id })));
  config.broadcast.maxPerDay = 100000;
  try {
    const d = await draft({ community: g.slug });
    assert.equal(await countSegment({ community: g.slug }), 501);
    const r = await sendNow(d.id, 501, { reason: "the whole community update" });
    assert.equal(r.status, 201);
    assert.equal((await Broadcast.findByPk(d.id)).status, "draft");
  } finally {
    resetCfg();
  }
});

test("email channel is refused while BROADCAST_EMAIL_ENABLED is off", async () => {
  assert.equal(config.broadcast.emailEnabled, false, "off by default");
  const cfg = (await A("/admin/broadcasts/config")).body;
  assert.equal(cfg.emailEnabled, false);
  assert.ok(cfg.emailDisabledReason);
  const g = await group(2);
  const refused = await A("/admin/broadcasts", "POST", { segment: { community: g.slug }, bodyEn: "x", channel: "email" });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error, "email_channel_disabled");
  // Turn it on only to build the rows, then off again: send, schedule, test refused.
  config.broadcast.emailEnabled = true;
  const d = await draft({ community: g.slug }, { channel: "email" });
  assert.equal(d.channel, "email");
  config.broadcast.emailEnabled = false;
  assert.equal((await sendNow(d.id, 2)).body.error, "email_channel_disabled");
  assert.equal((await A(`/admin/broadcasts/${d.id}/schedule`, "POST", { confirmCount: 2, scheduledAt: new Date(Date.now() + 3600_000).toISOString() })).body.error, "email_channel_disabled");
  assert.equal((await A(`/admin/broadcasts/${d.id}/test`, "POST")).body.error, "email_channel_disabled");
  assert.equal((await A(`/admin/broadcasts/${d.id}`, "PATCH", { channel: "email" })).body.error, "email_channel_disabled");
  assert.equal((await Broadcast.findByPk(d.id)).status, "draft");
  assert.equal(await OutboxMessage.count({ where: { kind: "email", payload: { [Op.like]: "%\"broadcast\"%" } } }), 0);
});

test("email channel on: opted-in, verified members only, through the outbox", async () => {
  const g = await group(4);
  const [optedIn, , unverified, optedInAr] = g.users; // the second member never opted in
  await unverified.update({ emailVerified: false });
  await optedInAr.update({ language: "ar" });
  await NotificationPreference.create({ UserId: optedIn.id, email: true });
  await NotificationPreference.create({ UserId: unverified.id, email: true });
  await NotificationPreference.create({ UserId: optedInAr.id, email: true });
  config.broadcast.emailEnabled = true;
  try {
    const d = await draft({ community: g.slug }, { channel: "email" });
    const r = await sendNow(d.id, 4);
    assert.equal(r.body.status, "sent");
    assert.equal(r.body.sentCount, 2);
    assert.equal(r.body.skippedCount, 2);
    const rows = (await OutboxMessage.findAll({ where: { kind: "email" } })).map((x) => JSON.parse(x.payload)).filter((p) => p.template === "broadcast");
    const to = rows.map((p) => p.to).sort();
    assert.deepEqual(to, [optedIn.email, optedInAr.email].sort());
    const en = rows.find((p) => p.to === optedIn.email);
    assert.equal(en.args.body, `Hello ${optedIn.name}`);
    assert.equal(rows.find((p) => p.to === optedInAr.email).args.subject, "خبر");
    // The test mail goes to the caller only.
    const t = await A(`/admin/broadcasts/${d.id}/test`, "POST");
    assert.equal(t.status, 200);
    const mine = (await OutboxMessage.findAll({ where: { kind: "email" } })).map((x) => JSON.parse(x.payload)).filter((p) => p.to === "bc-admin@example.test" && p.template === "broadcast");
    assert.equal(mine.length, 1);
    assert.match(mine[0].args.subject, /^\[Test\]/);
  } finally {
    resetCfg();
  }
});

test("send a test to me (in-app) reaches only the caller and is audited", async () => {
  const g = await group(2);
  const d = await draft({ community: g.slug });
  const before = await Notification.count({ where: { kind: "broadcast_test" } });
  const t = await A(`/admin/broadcasts/${d.id}/test`, "POST");
  assert.equal(t.status, 200);
  assert.equal(await Notification.count({ where: { kind: "broadcast_test" } }), before + 1);
  const n = await Notification.findOne({ where: { kind: "broadcast_test", UserId: ids.admin }, order: [["createdAt", "DESC"]] });
  assert.match(n.text, /^\[Test\] خبر - مرحبا User bc-admin/);
  assert.equal(await Notification.count({ where: { UserId: g.users[0].id } }), 0);
  assert.ok(await AuditLog.findOne({ where: { action: "broadcast_test_send", subjectId: d.id } }));
  assert.equal((await Broadcast.findByPk(d.id)).status, "draft");
});

test("validation: bad ids, empty audience, edits only on drafts", async () => {
  assert.equal((await A("/admin/broadcasts/not-a-uuid")).status, 404);
  assert.equal((await A("/admin/broadcasts/00000000-0000-4000-8000-000000000000/send", "POST", { confirmCount: 1 })).status, 404);
  assert.equal((await A("/admin/broadcasts", "POST", { segment: {}, channel: "sms", bodyEn: "x" })).body.error, "invalid_channel");
  assert.equal((await A("/admin/broadcasts", "POST", { segment: {} })).body.error, "invalid_body");
  assert.equal((await A("/admin/broadcasts", "POST", { segment: {}, bodyEn: "x", templateId: "00000000-0000-4000-8000-000000000000" })).body.error, "unknown_template");
  const empty = await draft({ community: "no-such-community" });
  assert.equal((await sendNow(empty.id, 0)).body.error, "no_recipients");
  const g = await group(1);
  const d = await draft({ community: g.slug });
  const p = await A(`/admin/broadcasts/${d.id}`, "PATCH", { bodyEn: "Edited {{name}}", segment: { community: g.slug, persona: "launchpad" } });
  assert.equal(p.status, 200);
  assert.equal(p.body.segment.persona, "launchpad");
  assert.equal((await A(`/admin/broadcasts/${d.id}`, "DELETE")).status, 200);
  assert.equal((await A(`/admin/broadcasts/${d.id}`)).status, 404);
  const list = await A("/admin/broadcasts?status=sent");
  assert.ok(list.body.items.every((x) => x.status === "sent"));
});

// ===========================================================================
// Hardening round: claims, start-time re-checks, creator check, cap atomicity,
// approval edge cases, text rules, rate limits.
// ===========================================================================
const past = () => new Date(Date.now() - 5 * 86400_000);
const clearDay = () => Broadcast.update({ scheduledAt: past() }, { where: { status: { [Op.in]: ["scheduled", "sending", "sent", "canceled"] } } });
const inTwoHours = () => new Date(Date.now() + 7200_000).toISOString();
const schedule = (id, count, extra = {}, call = A) => call(`/admin/broadcasts/${id}/schedule`, "POST", { confirmCount: count, scheduledAt: inTwoHours(), ...extra });
const dueNow = (id) => Broadcast.update({ scheduledAt: new Date(Date.now() - 1000) }, { where: { id } });
let extra = 0;
async function addMembers(g, n) {
  for (let i = 0; i < n; i++) {
    const u = await User.create({ name: `Late ${seq} ${i}`, username: `late${seq}x${++extra}`, email: `late${seq}x${extra}@example.test`, passwordHash: "x", emailVerified: true, language: "en" });
    await Membership.create({ UserId: u.id, CommunityId: g.community.id });
  }
}
// A request for a second admin's approval, approved by admin2. Returns the grant id.
async function grantFor(d, count) {
  const asked = await sendNow(d.id, count, { reason: "approval for a test run of this broadcast" });
  assert.equal(asked.status, 201, JSON.stringify(asked.body));
  assert.equal((await B(`/admin/approvals/${asked.body.id}/approve`, "POST", { note: "ok" })).status, 200);
  return asked.body.id;
}
const refusal = async (id) => JSON.parse((await AuditLog.findOne({ where: { action: "broadcast_refused", subjectId: id } }))?.details || "{}");

test("a batch only delivers the rows it claimed (two runners, one winner)", async () => {
  const g = await group(6);
  const d = await draft({ community: g.slug });
  await Broadcast.update({ status: "sending", scheduledAt: new Date(), startedAt: new Date(), recipientCount: 6, materializedAt: new Date() }, { where: { id: d.id } });
  await BroadcastRecipient.bulkCreate(g.users.map((u) => ({ BroadcastId: d.id, UserId: u.id })));
  const b = await Broadcast.findByPk(d.id);
  const href = `/notifications#broadcast-${d.id}`;
  // Another runner claims all six rows between this runner's read and its claim.
  const orig = BroadcastRecipient.findAll;
  let once = true;
  BroadcastRecipient.findAll = async function (o) {
    const r = await orig.call(this, o);
    if (once && o?.where?.status === "pending") {
      once = false;
      await BroadcastRecipient.update({ status: "sending" }, { where: { id: { [Op.in]: r.map((x) => x.id) } } });
    }
    return r;
  };
  try {
    assert.ok((await runBatch(b)) > 0);
  } finally {
    BroadcastRecipient.findAll = orig;
  }
  assert.equal(await Notification.count({ where: { href } }), 0, "the losing runner delivers nothing");
  assert.equal(await BroadcastRecipient.count({ where: { BroadcastId: d.id, status: "sending" } }), 6, "and does not touch the winner's rows");
  // Two runners at the same moment: every member still gets exactly one.
  await BroadcastRecipient.update({ status: "pending" }, { where: { BroadcastId: d.id } });
  await Promise.all([runBatch(b), runBatch(b)]);
  for (const u of g.users) assert.equal(await Notification.count({ where: { UserId: u.id, href } }), 1);
  assert.equal(await BroadcastRecipient.count({ where: { BroadcastId: d.id, status: "sent" } }), 6);
});

test("start time re-check: an audience that grew past the approval threshold is refused", async () => {
  await clearDay();
  config.broadcast.approvalThreshold = 5;
  try {
    const g = await group(3);
    const d = await draft({ community: g.slug });
    assert.equal((await schedule(d.id, 3)).status, 200); // 3 is under the threshold: no approval needed
    await addMembers(g, 4); // 7 now
    await dueNow(d.id);
    await processBroadcasts();
    assert.equal((await Broadcast.findByPk(d.id)).status, "canceled");
    assert.equal(await BroadcastRecipient.count({ where: { BroadcastId: d.id } }), 0, "no rows were written");
    assert.equal(await Notification.count({ where: { href: `/notifications#broadcast-${d.id}` } }), 0);
    const why = await refusal(d.id);
    assert.equal(why.reason, "approval_required");
    assert.equal(why.total, 7);
  } finally {
    resetCfg();
  }
});

test("start time re-check: an audience that grew past the daily cap is refused", async () => {
  await clearDay();
  config.broadcast.maxPerDay = 5;
  try {
    const g = await group(3);
    const d = await draft({ community: g.slug });
    assert.equal((await schedule(d.id, 3)).status, 200);
    await addMembers(g, 4);
    await dueNow(d.id);
    await processBroadcasts();
    assert.equal((await Broadcast.findByPk(d.id)).status, "canceled");
    assert.equal((await refusal(d.id)).reason, "daily_cap_exceeded");
    assert.equal(await Notification.count({ where: { href: `/notifications#broadcast-${d.id}` } }), 0);
  } finally {
    resetCfg();
  }
});

test("start time re-check: an approved broadcast may not outgrow the approved count", async () => {
  await clearDay();
  config.broadcast.approvalThreshold = 2;
  try {
    // 3 approved, 1 more joins: over the 10% allowance, refused.
    const g = await group(3);
    const d = await draft({ community: g.slug });
    const grant = await grantFor(d, 3);
    assert.equal((await schedule(d.id, 3, { approvalId: grant })).status, 200);
    await addMembers(g, 1);
    await dueNow(d.id);
    await processBroadcasts();
    assert.equal((await Broadcast.findByPk(d.id)).status, "canceled");
    const why = await refusal(d.id);
    assert.equal(why.reason, "audience_grew_past_approval");
    assert.equal(why.approved, 3);
    // 10 approved, 1 more joins: within the allowance, goes out.
    const g2 = await group(10);
    const d2 = await draft({ community: g2.slug });
    const grant2 = await grantFor(d2, 10);
    assert.equal((await schedule(d2.id, 10, { approvalId: grant2 })).status, 200);
    await addMembers(g2, 1);
    await dueNow(d2.id);
    await processBroadcasts();
    const sent = await Broadcast.findByPk(d2.id);
    assert.equal(sent.status, "sent");
    assert.equal(sent.sentCount, 11);
  } finally {
    resetCfg();
  }
});

test("the approval is bound to the approved recipient count", async () => {
  await clearDay();
  config.broadcast.approvalThreshold = 2;
  try {
    const g = await group(3);
    const d = await draft({ community: g.slug });
    const grant = await grantFor(d, 3);
    await addMembers(g, 1); // now 4: the same text and segment, a different audience
    const r = await sendNow(d.id, 4, { approvalId: grant });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, "approval_mismatch");
    assert.equal((await Broadcast.findByPk(d.id)).status, "draft");
    assert.equal(JSON.parse((await ApprovalRequest.findByPk(grant)).payload).usedAt, undefined, "the grant was not spent");
  } finally {
    resetCfg();
  }
});

test("a scheduled broadcast does not start when its creator lost access", async () => {
  await clearDay();
  const cases = [
    ["demoted", { role: "member" }],
    ["banned", { bannedAt: new Date(), status: "suspended" }],
    ["suspended", { status: "suspended" }],
    ["deleted", { isDeleted: true, status: "deleted" }],
  ];
  for (const [name, patch] of cases) {
    const email = `bc-creator-${name}@example.test`;
    const cookie = await signup(email, "admin");
    const g = await group(2);
    const made = await req("/admin/broadcasts", "POST", { segment: { community: g.slug }, bodyEn: "Hi {{name}}" }, cookie);
    assert.equal(made.status, 201);
    assert.equal((await schedule(made.body.id, 2, {}, (r, m, b) => req(r, m, b, cookie))).status, 200);
    await User.update(patch, { where: { email } });
    await dueNow(made.body.id);
    await processBroadcasts();
    assert.equal((await Broadcast.findByPk(made.body.id)).status, "canceled", name);
    assert.equal(await Notification.count({ where: { href: `/notifications#broadcast-${made.body.id}` } }), 0, name);
    assert.equal((await refusal(made.body.id)).reason, "creator_not_allowed", name);
  }
});

test("daily cap: two launches at the same moment cannot both fit", async () => {
  await clearDay();
  config.broadcast.maxPerDay = 5;
  try {
    const g = await group(4);
    const d1 = await draft({ community: g.slug });
    const d2 = await draft({ community: g.slug });
    const [r1, r2] = await Promise.all([sendNow(d1.id, 4), sendNow(d2.id, 4)]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
    assert.equal([r1, r2].find((r) => r.status === 409).body.error, "daily_cap_exceeded");
    assert.equal(await Broadcast.count({ where: { id: { [Op.in]: [d1.id, d2.id] }, status: "sent" } }), 1);
  } finally {
    resetCfg();
  }
});

test("approval is needed when the day's total passes the threshold, not only one broadcast", async () => {
  await clearDay();
  config.broadcast.approvalThreshold = 5;
  try {
    const g = await group(4);
    const d1 = await draft({ community: g.slug });
    const d2 = await draft({ community: g.slug });
    assert.equal((await sendNow(d1.id, 4)).status, 200); // 4 of 5
    const second = await sendNow(d2.id, 4, { reason: "a second send to the same members today" }); // 8 of 5
    assert.equal(second.status, 201);
    assert.equal((await Broadcast.findByPk(d2.id)).status, "draft");
    assert.equal(await Notification.count({ where: { href: `/notifications#broadcast-${d2.id}` } }), 0);
  } finally {
    resetCfg();
  }
});

test("the grant is consumed and the broadcast claimed in one transaction", async () => {
  await clearDay();
  config.broadcast.approvalThreshold = 2;
  try {
    const g = await group(3);
    const d = await draft({ community: g.slug });
    const grant = await grantFor(d, 3);
    // The claim fails (0 rows) after the grant was written: the grant must not stay spent.
    const orig = Broadcast.update;
    Broadcast.update = async function (values, opts) {
      if (values?.status === "sending") return [0];
      return orig.call(this, values, opts);
    };
    try {
      const r = await sendNow(d.id, 3, { approvalId: grant });
      assert.equal(r.status, 409);
      assert.equal(r.body.error, "invalid_state");
    } finally {
      Broadcast.update = orig;
    }
    assert.equal(JSON.parse((await ApprovalRequest.findByPk(grant)).payload).usedAt, undefined);
    const ok = await sendNow(d.id, 3, { approvalId: grant });
    assert.equal(ok.status, 200);
    assert.ok(JSON.parse((await ApprovalRequest.findByPk(grant)).payload).usedAt);
  } finally {
    resetCfg();
  }
});

test("approval edge cases: expired, rejected, replayed, used twice at once", async () => {
  await clearDay();
  config.broadcast.approvalThreshold = 2;
  try {
    const g = await group(3);
    const d = await draft({ community: g.slug });
    // Expired: decided more than an hour ago.
    const old = await grantFor(d, 3);
    await ApprovalRequest.update({ decidedAt: new Date(Date.now() - 2 * 3600_000) }, { where: { id: old } });
    assert.equal((await sendNow(d.id, 3, { approvalId: old })).body.error, "approval_expired");
    // Rejected by the second admin.
    const asked = await sendNow(d.id, 3, { reason: "asking again after the first one expired" });
    assert.equal(asked.status, 201);
    assert.equal((await B(`/admin/approvals/${asked.body.id}/reject`, "POST", { note: "not now" })).status, 200);
    const rej = await sendNow(d.id, 3, { approvalId: asked.body.id });
    assert.equal(rej.status, 409);
    assert.equal(rej.body.error, "approval_not_approved");
    // Someone else's or a made-up grant.
    assert.equal((await sendNow(d.id, 3, { approvalId: "00000000-0000-4000-8000-000000000000" })).body.error, "approval_not_found");
    // Replay of a grant that is already marked used.
    const used = await grantFor(d, 3);
    const row = await ApprovalRequest.findByPk(used);
    await row.update({ payload: JSON.stringify({ ...JSON.parse(row.payload), usedAt: new Date().toISOString() }) });
    assert.equal((await sendNow(d.id, 3, { approvalId: used })).body.error, "approval_used");
    // The same fresh grant sent twice at the same moment works exactly once.
    const fresh = await grantFor(d, 3);
    const [r1, r2] = await Promise.all([sendNow(d.id, 3, { approvalId: fresh }), sendNow(d.id, 3, { approvalId: fresh })]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
    assert.equal(await Notification.count({ where: { href: `/notifications#broadcast-${d.id}` } }), 3);
  } finally {
    resetCfg();
  }
});

test("boundary: exactly 500 recipients need no approval, 501 do", async () => {
  await clearDay();
  const g = await group(0);
  const rows = [];
  for (let i = 0; i < 500; i++) rows.push({ name: `Edge ${i}`, username: `edge${seq}x${i}`, email: `edge${seq}x${i}@example.test`, passwordHash: "x", emailVerified: true });
  const made = await User.bulkCreate(rows);
  await Membership.bulkCreate(made.map((u) => ({ UserId: u.id, CommunityId: g.community.id })));
  config.broadcast.maxPerDay = 100000;
  try {
    const d = await draft({ community: g.slug });
    assert.equal(await countSegment({ community: g.slug }), 500);
    const r = await sendNow(d.id, 500);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.sentCount, 500);
    assert.equal(await ApprovalRequest.count({ where: { targetId: d.id } }), 0);
    await clearDay();
    await addMembers(g, 1);
    const d2 = await draft({ community: g.slug });
    assert.equal((await sendNow(d2.id, 501, { reason: "one more than the limit of five hundred" })).status, 201);
  } finally {
    resetCfg();
  }
});

test("a canceled broadcast that already delivered still counts against the day", async () => {
  await clearDay();
  config.broadcast.maxPerDay = 5;
  try {
    const g = await group(5);
    const d = await draft({ community: g.slug });
    // Cancel while sending: 3 of 5 were delivered.
    await Broadcast.update({ status: "sending", scheduledAt: new Date(), startedAt: new Date(), recipientCount: 5, sentCount: 3 }, { where: { id: d.id } });
    assert.equal((await A("/admin/broadcasts/config")).body.usedToday, 5);
    const c = await A(`/admin/broadcasts/${d.id}/cancel`, "POST");
    assert.equal(c.body.status, "canceled");
    assert.equal((await A("/admin/broadcasts/config")).body.usedToday, 3, "what was sent still counts");
    const g2 = await group(3);
    const d2 = await draft({ community: g2.slug });
    const r = await sendNow(d2.id, 3);
    assert.equal(r.status, 409);
    assert.equal(r.body.error, "daily_cap_exceeded");
    assert.equal(r.body.used, 3);
    // One canceled before anything was sent frees its whole share.
    const d3 = await draft({ community: g2.slug });
    await Broadcast.update({ status: "canceled", scheduledAt: new Date(), recipientCount: 4, sentCount: 0 }, { where: { id: d3.id } });
    assert.equal((await A("/admin/broadcasts/config")).body.usedToday, 3);
  } finally {
    resetCfg();
  }
});

test("a plain admin cannot decide the super_admin-only grants; any admin can decide send_broadcast", async () => {
  // restore_backup is not part of this branch (it comes with the ops pages), so it is not listed.
  const superCookie = await signup("bc-super@example.test", "super_admin");
  for (const action of ["restore_user", "purge_user", "impersonate_staff", "bulk_users"]) {
    const row = await ApprovalRequest.create({
      action, targetType: "user", targetId: `grant-${action}`, payload: "{}", reason: "a reason that is long enough", requestedById: ids.admin, expiresAt: new Date(Date.now() + 3600_000),
    });
    const r = await B(`/admin/approvals/${row.id}/approve`, "POST", { note: "ok" });
    assert.equal(r.status, 403, action);
    assert.equal(r.body.error, "super_admin_required", action);
    assert.equal((await B(`/admin/approvals/${row.id}/reject`, "POST", { note: "no" })).status, 403, action);
    assert.equal((await ApprovalRequest.findByPk(row.id)).status, "pending", action);
    const ok = await req(`/admin/approvals/${row.id}/approve`, "POST", { note: "ok" }, superCookie);
    assert.equal(ok.status, 200, action);
    assert.equal(ok.body.grant, true);
  }
  const bc = await ApprovalRequest.create({
    action: "send_broadcast", targetType: "broadcast", targetId: "grant-send", payload: "{}", reason: "a reason that is long enough", requestedById: ids.admin, expiresAt: new Date(Date.now() + 3600_000),
  });
  assert.equal((await B(`/admin/approvals/${bc.id}/approve`, "POST", { note: "ok" })).status, 200);
});

test("scheduled email waits while the email flag is off, then goes out when it is on", async () => {
  await clearDay();
  const g = await group(2);
  for (const u of g.users) await NotificationPreference.create({ UserId: u.id, email: true });
  const mails = () => OutboxMessage.count({ where: { kind: "email", payload: { [Op.like]: "%\"broadcast\"%" } } });
  config.broadcast.emailEnabled = true;
  try {
    const d = await draft({ community: g.slug }, { channel: "email" });
    assert.equal((await schedule(d.id, 2)).status, 200);
    // A second one already in "sending", not yet materialized.
    const d2 = await draft({ community: g.slug }, { channel: "email" });
    await Broadcast.update({ status: "sending", scheduledAt: new Date(), startedAt: new Date(), recipientCount: 2 }, { where: { id: d2.id } });
    await dueNow(d.id);
    const before = await mails();
    config.broadcast.emailEnabled = false;
    await processBroadcasts();
    assert.equal((await Broadcast.findByPk(d.id)).status, "scheduled", "stays scheduled");
    assert.equal((await Broadcast.findByPk(d2.id)).status, "sending");
    assert.equal(await BroadcastRecipient.count({ where: { BroadcastId: { [Op.in]: [d.id, d2.id] } } }), 0);
    assert.equal(await mails(), before, "no mail while the flag is off");
    config.broadcast.emailEnabled = true;
    await processBroadcasts();
    assert.equal((await Broadcast.findByPk(d.id)).status, "sent");
    assert.equal((await Broadcast.findByPk(d2.id)).status, "sent");
    assert.equal(await mails(), before + 4);
  } finally {
    resetCfg();
  }
});

test("in-app sends enqueue no per-notification email", async () => {
  await clearDay();
  const g = await group(3);
  for (const u of g.users) await NotificationPreference.create({ UserId: u.id, email: true });
  const before = await OutboxMessage.count();
  const d = await draft({ community: g.slug });
  const r = await sendNow(d.id, 3);
  assert.equal(r.body.sentCount, 3);
  assert.equal(await OutboxMessage.count(), before);
});

test("subjects are one line and an unclosed tag is refused", async () => {
  assert.equal(cleanText("a\n b\t\tc", 50, { oneLine: true }), "a b c");
  assert.equal(cleanText("a\nb", 50), "a\nb", "bodies keep their line breaks");
  assert.equal(cleanText("<img src=x onerror=alert(1)", 100), null);
  assert.equal(cleanText("hello <b", 100), null);
  assert.equal(cleanText("</", 100), "</");
  assert.equal(cleanText("5 < 6 and 7 > 3", 100), "5 < 6 and 7 > 3");
  const d = await draft({}, { subjectEn: "Line one\r\nBcc: x@y.z\nLine three" });
  assert.equal(d.subjectEn, "Line one Bcc: x@y.z Line three");
  assert.equal((await A("/admin/broadcasts", "POST", { segment: {}, bodyEn: "x", subjectEn: "<img src=x onerror=1" })).body.error, "invalid_subject");
  assert.equal((await A("/admin/broadcasts", "POST", { segment: {}, bodyEn: "x\ny" })).body.bodyEn, "x\ny");
});

test("broadcast reads, segment count and preview are rate limited", async () => {
  process.env.RATE_LIMIT_DISABLED = "false";
  resetLimiters();
  try {
    const g = await group(1);
    const seg = { segment: { community: g.slug } };
    assert.equal((await A("/admin/broadcasts/config")).status, 200);
    assert.equal((await A("/admin/broadcasts/segment/count", "POST", seg)).status, 200);
    assert.equal((await A("/admin/broadcasts/segment/preview", "POST", seg)).status, 200);
    assert.equal((await A("/admin/broadcasts")).status, 200);
    for (const call of [() => A("/admin/broadcasts"), () => A("/admin/broadcasts/segment/count", "POST", seg), () => A("/admin/broadcasts/segment/preview", "POST", seg), () => A("/admin/broadcast-templates")]) {
      const r = await call();
      assert.equal(r.status, 429);
    }
    // Another staff member has a bucket of their own.
    assert.equal((await B("/admin/broadcasts/config")).status, 200);
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
    resetLimiters();
  }
});
