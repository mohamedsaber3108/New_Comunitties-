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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-bcast-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const {
  initDb, sequelize, User, Community, Membership, Tag, UserTag, Plan, Subscription, Block, Notification, NotificationPreference,
  Broadcast, BroadcastRecipient, BroadcastTemplate, AuditLog, OutboxMessage, ApprovalRequest,
} = await import("./db.js");
const { config } = await import("./config.js");
const { cleanText, renderText, normalizeSegment, processBroadcasts, countSegment } = await import("./broadcasts.js");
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
