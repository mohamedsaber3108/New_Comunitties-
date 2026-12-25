// COM-ADM-06 (matrix ADM-06): mutes, community bans, rank rules, lifting,
// appeals and the member notice. Enforcement is checked on the real routes:
// join, post, comment, start a chat, send a message.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
// Small staff limit so the limit test needs only a few real writes.
process.env.RATE_LIMIT_MODERATION_PER_10MIN = "3";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-mod-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AuditLog, Notification, ModerationAction, ModerationAppeal, OutboxMessage, Community, Post, Group, NotificationPreference } = await import("./db.js");
const { Op } = await import("sequelize");
const { default: app } = await import("./index.js");

let server, base;
const c = {};
const id = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function signup(key, role) {
  const email = `${key}@mod.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  assert.ok(r.status < 300, "signup " + key);
  await User.update({ role: role || "member", username: key, discoverable: true, messagesEnabled: true }, { where: { email } });
  c[key] = cookie;
  id[key] = (await User.findOne({ where: { email } })).id;
}
const REASON = "Repeated spam links in the community feed";
const act = (who, body) => req("/admin/moderation", "POST", { reason: REASON, ...body }, c[who]);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const k of ["ali", "bea", "cal"]) await signup(k);
  await signup("mod", "moderator");
  await signup("mod2", "moderator");
  await signup("adm", "admin");
  await signup("sup", "super_admin");
  for (const k of ["ali", "bea", "cal"]) await req("/communities/launchpad/join", "POST", null, c[k]);
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("COM-ADM-06: rank rules: lower roles only, never yourself, never a super_admin", async () => {
  assert.equal((await act("mod", { userId: id.mod, kind: "mute", scope: "platform" })).body.error, "cannot_moderate_self");
  for (const target of ["mod2", "adm", "sup"]) {
    const r = await act("mod", { userId: id[target], kind: "mute", scope: "platform" });
    assert.equal(r.status, 403, target);
    assert.equal(r.body.error, "moderation_rank_required");
  }
  assert.equal((await act("adm", { userId: id.sup, kind: "mute", scope: "platform" })).status, 403);
  assert.equal((await act("sup", { userId: id.sup, kind: "mute", scope: "platform" })).status, 400);
  assert.equal((await act("mod", { userId: id.ali, kind: "ban", scope: "platform" })).body.error, "use_account_suspension");
  assert.equal((await act("mod", { userId: id.ali, kind: "mute", scope: "community", community: "nope" })).body.error, "invalid_community");
  assert.equal((await act("mod", { userId: id.ali, kind: "mute", scope: "platform", reason: "spam" })).body.error, "reason_required");
  assert.equal((await act("mod", { userId: id.ali, kind: "mute", scope: "platform", days: 0 })).body.error, "invalid_days");
  assert.equal((await act("mod", { userId: id.ali, kind: "warn", scope: "platform" })).body.error, "invalid_action");
  assert.equal((await act("mod", { userId: "00000000-0000-4000-8000-000000000000", kind: "mute", scope: "platform" })).status, 404);
  // An admin may act on a moderator; a moderator cannot lift it.
  const onMod = await act("adm", { userId: id.mod2, kind: "mute", scope: "platform", days: 1 });
  assert.equal(onMod.status, 201);
  const noLift = await req(`/admin/moderation/${onMod.body.item.id}/lift`, "POST", { note: "Not mine to lift" }, c.mod);
  assert.equal(noLift.body.error, "moderation_rank_required");
  assert.equal((await req(`/admin/moderation/${onMod.body.item.id}/lift`, "POST", { note: "Done with this" }, c.adm)).status, 200);
  assert.equal((await req("/admin/moderation", "POST", { userId: "not-a-uuid", kind: "mute", scope: "platform", reason: REASON }, c.mod)).status, 404);
  // Malformed route ids are a 404 (app.param guard), never a PostgreSQL 500.
  assert.equal((await req("/admin/moderation/not-a-uuid/lift", "POST", { note: "Ban served" }, c.mod)).status, 404);
  assert.equal((await req("/admin/appeals/not-a-uuid/decide", "POST", { decision: "lift", note: "Looks fine" }, c.mod)).status, 404);
  assert.equal((await req("/me/moderation/not-a-uuid/appeal", "POST", { message: "Please review this one again." }, c.ali)).status, 404);

  // An admin action on a member: a moderator can neither lift it nor decide its appeal.
  const byAdmin = await act("adm", { userId: id.cal, kind: "mute", scope: "platform", days: 1 });
  assert.equal((await req(`/admin/moderation/${byAdmin.body.item.id}/lift`, "POST", { note: "Not mine to lift" }, c.mod)).body.error, "moderation_rank_required");
  const ap = await req(`/me/moderation/${byAdmin.body.item.id}/appeal`, "POST", { message: "Please review this one again." }, c.cal);
  assert.equal((await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "lift", note: "Looks fine" }, c.mod)).body.error, "moderation_rank_required");
  const bySuper = await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "lift", note: "Looks fine" }, c.sup);
  assert.equal(bySuper.body.status, "lifted");
  assert.ok((await ModerationAction.findByPk(byAdmin.body.item.id)).liftedAt);
});

test("COM-ADM-06: a mute blocks posting, commenting and messaging, with the reason and the end", async () => {
  const post = await req("/posts", "POST", { community: "launchpad", body: "Hello from bea" }, c.bea);
  assert.equal(post.status, 201);
  const start = await req("/messages/start", "POST", { username: "bea" }, c.ali);
  assert.equal(start.status, 200);
  const m = await act("mod", { userId: id.ali, kind: "mute", scope: "platform", days: 3 });
  assert.equal(m.status, 201);
  assert.equal(m.body.item.active, true);
  const until = new Date(m.body.item.endsAt).getTime();
  assert.ok(Math.abs(until - (Date.now() + 3 * 86400_000)) < 60_000);

  const blocked = [
    await req("/posts", "POST", { community: "launchpad", body: "Buy now" }, c.ali),
    await req(`/posts/${post.body.id}/comments`, "POST", { body: "Buy now" }, c.ali),
    await req("/messages/start", "POST", { username: "bea" }, c.ali),
    await req(`/messages/${start.body.id}`, "POST", { body: "Buy now" }, c.ali),
  ];
  for (const r of blocked) {
    assert.equal(r.status, 403);
    assert.equal(r.body.error, "muted");
    assert.equal(r.body.reason, REASON);
    assert.equal(r.body.actionId, m.body.item.id);
    assert.ok(r.body.until && r.body.appeal);
  }
  // Joining is not blocked by a mute; others are not affected.
  assert.equal((await req("/communities/freelancespace/join", "POST", null, c.ali)).status, 200);
  assert.equal((await req(`/posts/${post.body.id}/comments`, "POST", { body: "Welcome" }, c.cal)).status, 201);

  const n = await Notification.findOne({ where: { UserId: id.ali, kind: "moderation" } });
  assert.match(n.text, /You were muted until/);
  assert.match(n.text, /Repeated spam/);
  const log = await AuditLog.findOne({ where: { action: "moderation_mute", subjectId: id.ali } });
  assert.ok(log);
  const mine = await req("/me/moderation", "GET", null, c.ali);
  assert.equal(mine.body.items[0].reason, REASON);
  assert.equal(mine.body.items[0].createdById, undefined);
  const list = await req("/admin/moderation?active=true", "GET", null, c.mod);
  assert.ok(list.body.items.some((x) => x.id === m.body.item.id && x.member.username === "ali"));
});

test("COM-ADM-06: appeal once; decided by another moderator; lifting restores posting", async () => {
  const a = (await req("/me/moderation", "GET", null, c.ali)).body.items.find((x) => x.active && x.kind === "mute");
  assert.equal((await req(`/me/moderation/${a.id}/appeal`, "POST", { message: "too short" }, c.ali)).body.error, "message_too_short");
  assert.equal((await req(`/me/moderation/${a.id}/appeal`, "POST", { message: "I posted the link once by mistake." }, c.bea)).status, 404);
  const ap = await req(`/me/moderation/${a.id}/appeal`, "POST", { message: "I posted the link once by mistake." }, c.ali);
  assert.equal(ap.status, 201);
  assert.equal((await req(`/me/moderation/${a.id}/appeal`, "POST", { message: "I posted the link once by mistake." }, c.ali)).body.error, "appeal_exists");

  const queue = await req("/admin/appeals", "GET", null, c.mod2);
  assert.ok(queue.body.items.some((x) => x.id === ap.body.id && x.action.reason === REASON));
  const self = await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "lift", note: "Fair enough" }, c.mod);
  assert.equal(self.body.error, "appeal_needs_another_moderator");
  assert.equal((await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "maybe", note: "Fair enough" }, c.mod2)).body.error, "invalid_decision");
  const ok = await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "lift", note: "Fair enough" }, c.mod2);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, "lifted");
  assert.equal((await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "uphold", note: "Changed my mind" }, c.adm)).body.error, "appeal_decided");

  assert.equal((await req("/posts", "POST", { community: "launchpad", body: "Sorry all" }, c.ali)).status, 201);
  const row = await ModerationAction.findByPk(a.id);
  assert.ok(row.liftedAt, "the row stays as history");
  assert.equal(row.liftedById, id.mod2);
  const n = await Notification.findAll({ where: { UserId: id.ali, kind: "moderation" }, order: [["createdAt", "ASC"]] });
  assert.match(n[n.length - 1].text, /lifted\. Appeal accepted/);
  assert.ok(await AuditLog.findOne({ where: { action: "appeal_decide", subjectId: ap.body.id } }));
  assert.ok(await AuditLog.findOne({ where: { action: "moderation_lift", subjectId: id.ali } }));
  assert.equal((await req(`/me/moderation/${a.id}/appeal`, "POST", { message: "Appeal again after the lift." }, c.ali)).body.error, "not_active");
  // The member never sees who acted, lifted or decided.
  const mine = JSON.stringify((await req("/me/moderation", "GET", null, c.ali)).body);
  for (const staff of [id.mod, id.mod2]) assert.ok(!mine.includes(staff));
  for (const x of n) assert.ok(!x.text.includes("User mod"));
});

test("COM-ADM-06: a community ban blocks join, post, edit, comment, react and group join there only; lift is once", async () => {
  const b = await act("mod", { userId: id.cal, kind: "ban", scope: "community", community: "freelancespace" });
  assert.equal(b.status, 201);
  assert.equal(b.body.item.endsAt, null);
  const join = await req("/communities/freelancespace/join", "POST", null, c.cal);
  assert.equal(join.status, 403);
  assert.equal(join.body.error, "banned_from_community");
  assert.equal(join.body.reason, REASON);
  assert.equal((await req("/posts", "POST", { community: "launchpad", body: "Still here" }, c.cal)).status, 201);

  // Already a member before the ban: posting and commenting there is blocked too.
  const free = await Community.findOne({ where: { slug: "freelancespace" } });
  const b2 = await act("mod", { userId: id.ali, kind: "ban", scope: "community", community: "freelancespace", days: 30 });
  assert.equal((await req("/posts", "POST", { community: "freelancespace", body: "Hello" }, c.ali)).body.error, "banned_from_community");
  // Two bans at once: the 403 names the one that ends last (no end), on every dialect.
  const forever = await ModerationAction.create({ UserId: id.ali, kind: "ban", scope: "community", CommunityId: (await Community.findOne({ where: { slug: "freelancespace" } })).id, reason: "Permanent ban for testing", createdById: id.mod });
  const both = await req("/posts", "POST", { community: "freelancespace", body: "Hello" }, c.ali);
  assert.equal(both.body.actionId, forever.id);
  assert.equal(both.body.until, null);
  await forever.update({ liftedAt: new Date(), liftedById: id.mod, liftNote: "test row" });
  const freePost = await Post.create({ UserId: id.ali, CommunityId: free.id, body: "Old post from before" });
  assert.equal((await req(`/posts/${freePost.id}`, "PATCH", { body: "Rewritten into spam" }, c.ali)).body.error, "banned_from_community");
  const other = await Post.create({ UserId: id.bea, CommunityId: free.id, body: "A post by bea" });
  assert.equal((await req(`/posts/${other.id}/comments`, "POST", { body: "Spam" }, c.ali)).body.error, "banned_from_community");
  assert.equal((await req(`/posts/${other.id}/reaction`, "PUT", {}, c.ali)).body.error, "banned_from_community");
  const group = await Group.create({ slug: "free-group", nameAr: "مجموعة", nameEn: "Free group", CommunityId: free.id, status: "published" });
  assert.equal((await req(`/groups/${group.id}/join`, "POST", null, c.ali)).body.error, "banned_from_community");
  const p = await req("/posts", "POST", { community: "launchpad", body: "In launchpad" }, c.ali);
  assert.equal(p.status, 201);
  assert.equal((await req(`/posts/${p.body.id}/reaction`, "PUT", {}, c.ali)).status, 200, "other communities are not affected");
  assert.equal((await req("/messages/start", "POST", { username: "bea" }, c.ali)).status, 200, "a ban does not stop messages");

  assert.equal((await req(`/admin/moderation/${b.body.item.id}/lift`, "POST", { note: "ok" }, c.mod)).body.error, "note_required");
  assert.equal((await req(`/admin/moderation/${b.body.item.id}/lift`, "POST", { note: "Ban served" }, c.mod)).status, 200);
  assert.equal((await req(`/admin/moderation/${b.body.item.id}/lift`, "POST", { note: "Ban served" }, c.mod)).body.error, "already_lifted");
  assert.equal((await req("/communities/freelancespace/join", "POST", null, c.cal)).status, 200);
  assert.equal((await req(`/admin/moderation/${b2.body.item.id}/lift`, "POST", { note: "Ban served" }, c.mod)).status, 200);
});

test("COM-ADM-06: an upheld appeal keeps the mute; an expired mute no longer blocks", async () => {
  const m = await act("mod", { userId: id.bea, kind: "mute", scope: "community", community: "launchpad", days: 2 });
  assert.equal((await req("/posts", "POST", { community: "launchpad", body: "Hi" }, c.bea)).body.error, "muted");
  assert.equal((await req("/messages/start", "POST", { username: "ali" }, c.bea)).status, 200, "a community mute does not stop messages");
  const ap = await req(`/me/moderation/${m.body.item.id}/appeal`, "POST", { message: "Please look again at the thread." }, c.bea);
  const up = await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "uphold", note: "The links were spam" }, c.adm);
  assert.equal(up.body.status, "upheld");
  assert.equal((await req("/posts", "POST", { community: "launchpad", body: "Hi" }, c.bea)).body.error, "muted");
  const n = await Notification.findAll({ where: { UserId: id.bea, kind: "moderation" }, order: [["createdAt", "ASC"]] });
  assert.match(n[n.length - 1].text, /stays/);

  await ModerationAction.update({ endsAt: new Date(Date.now() - 1000) }, { where: { id: m.body.item.id } });
  assert.equal((await req("/posts", "POST", { community: "launchpad", body: "Back again" }, c.bea)).status, 201);
  const active = await req("/admin/moderation?active=true", "GET", null, c.mod);
  assert.ok(!active.body.items.some((x) => x.id === m.body.item.id));
  const all = await req("/admin/moderation", "GET", null, c.mod);
  assert.ok(all.body.items.some((x) => x.id === m.body.item.id && x.active === false));
});

test("COM-ADM-06: a long reason is cut in the notice, kept in full on the action", async () => {
  const long = "Spam ".repeat(90).trim();
  const m = await act("mod", { userId: id.cal, kind: "mute", scope: "platform", days: 1, reason: long });
  assert.equal(m.status, 201);
  const n = await Notification.findAll({ where: { UserId: id.cal, kind: "moderation" }, order: [["createdAt", "ASC"]] });
  assert.ok(n[n.length - 1].text.length <= 240);
  assert.equal((await ModerationAction.findByPk(m.body.item.id)).reason, long);
});

// Judges follow-up (PR #24): the action, its audit row and its notice land
// together or not at all.
test("COM-ADM-06 follow-up: a failed audit write leaves no action and no notice; a failed lift leaves the action active", async () => {
  const before = await ModerationAction.count({ where: { UserId: id.bea } });
  const notesBefore = await Notification.count({ where: { UserId: id.bea, kind: "moderation" } });
  const orig = AuditLog.create;
  AuditLog.create = async () => {
    throw new Error("audit down");
  };
  try {
    const r = await act("mod", { userId: id.bea, kind: "mute", scope: "platform", days: 1 });
    assert.equal(r.status, 500);
  } finally {
    AuditLog.create = orig;
  }
  assert.equal(await ModerationAction.count({ where: { UserId: id.bea } }), before);
  assert.equal(await Notification.count({ where: { UserId: id.bea, kind: "moderation" } }), notesBefore);

  const m = await act("mod", { userId: id.bea, kind: "mute", scope: "platform", days: 1 });
  assert.equal(m.status, 201);
  AuditLog.create = async () => {
    throw new Error("audit down");
  };
  try {
    assert.equal((await req(`/admin/moderation/${m.body.item.id}/lift`, "POST", { note: "Lifting now" }, c.mod)).status, 500);
  } finally {
    AuditLog.create = orig;
  }
  assert.equal((await ModerationAction.findByPk(m.body.item.id)).liftedAt, null, "the lift rolled back");
  assert.equal(await AuditLog.count({ where: { action: "moderation_lift", details: { [Op.like]: `mute:${m.body.item.id}%` } } }), 0);
  assert.equal(await Notification.count({ where: { UserId: id.bea, kind: "moderation", text: { [Op.like]: "%was lifted%" } } }), 0);
  assert.equal((await req("/posts", "POST", { community: "launchpad", body: "Still muted" }, c.bea)).body.error, "muted");
  assert.equal((await req(`/admin/moderation/${m.body.item.id}/lift`, "POST", { note: "Lifting now" }, c.mod)).status, 200);
});

test("COM-ADM-06 follow-up: the moderation notice is written even when the member turned in-app notices off", async () => {
  await NotificationPreference.destroy({ where: { UserId: id.cal } });
  await NotificationPreference.create({ UserId: id.cal, inApp: false, kinds: JSON.stringify(["comment"]) });
  const m = await act("mod", { userId: id.cal, kind: "mute", scope: "community", community: "launchpad", days: 2 });
  assert.equal(m.status, 201);
  const n = await Notification.findAll({ where: { UserId: id.cal, kind: "moderation" }, order: [["createdAt", "ASC"]] });
  assert.match(n[n.length - 1].text, /You were muted \(LaunchPad\) until/);
  assert.ok(await AuditLog.findOne({ where: { action: "moderation_mute", subjectId: id.cal } }));
  assert.equal((await req(`/admin/moderation/${m.body.item.id}/lift`, "POST", { note: "Clean up after test" }, c.mod)).status, 200);
});

test("COM-ADM-06 follow-up: a member who chose instant email still gets the moderation email (as notify() did)", async () => {
  await NotificationPreference.destroy({ where: { UserId: id.ali } });
  await NotificationPreference.create({ UserId: id.ali, email: true, digest: "off" });
  await User.update({ language: "en" }, { where: { id: id.ali } }); // the email is written in the member's language
  const since = new Date();
  const m = await act("mod", { userId: id.ali, kind: "mute", scope: "platform", days: 1 });
  assert.equal(m.status, 201);
  const mails = await OutboxMessage.findAll({ where: { kind: "email", createdAt: { [Op.gte]: since } } });
  assert.ok(mails.some((x) => { const p = JSON.parse(x.payload); return p.to === "ali@mod.test" && /You were muted/.test(p.args.text); }));
  assert.equal((await req(`/admin/moderation/${m.body.item.id}/lift`, "POST", { note: "Clean up after test" }, c.mod)).status, 200);
  await NotificationPreference.destroy({ where: { UserId: id.ali } });
});

test("COM-ADM-06 follow-up: a failed notice write rolls back the action and its audit row", async () => {
  const before = await ModerationAction.count({ where: { UserId: id.bea } });
  const audits = await AuditLog.count({ where: { action: "moderation_mute", subjectId: id.bea } });
  const orig = Notification.create;
  Notification.create = async () => {
    throw new Error("notice down");
  };
  try {
    assert.equal((await act("mod", { userId: id.bea, kind: "mute", scope: "platform", days: 1 })).status, 500);
  } finally {
    Notification.create = orig;
  }
  assert.equal(await ModerationAction.count({ where: { UserId: id.bea } }), before);
  assert.equal(await AuditLog.count({ where: { action: "moderation_mute", subjectId: id.bea } }), audits);
});

test("COM-ADM-06 follow-up: a failed appeal decision rolls back the decision, the lift and the notice", async () => {
  const m = await act("mod", { userId: id.bea, kind: "mute", scope: "platform", days: 1 });
  const ap = await req(`/me/moderation/${m.body.item.id}/appeal`, "POST", { message: "Please look at this again, thank you." }, c.bea);
  assert.equal(ap.status, 201);
  const notes = await Notification.count({ where: { UserId: id.bea, kind: "moderation" } });
  // Let the first audit (appeal_decide) through, fail the second (moderation_lift).
  const orig = AuditLog.create;
  let calls = 0;
  AuditLog.create = async (...args) => {
    calls += 1;
    if (calls === 2) throw new Error("audit down");
    return orig.apply(AuditLog, args);
  };
  try {
    assert.equal((await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "lift", note: "Fair enough" }, c.mod2)).status, 500);
  } finally {
    AuditLog.create = orig;
  }
  assert.equal((await ModerationAppeal.findByPk(ap.body.id)).status, "pending");
  assert.equal((await ModerationAction.findByPk(m.body.item.id)).liftedAt, null);
  assert.equal(await Notification.count({ where: { UserId: id.bea, kind: "moderation" } }), notes);
  assert.equal(await AuditLog.count({ where: { action: "appeal_decide", subjectId: ap.body.id } }), 0);
  // A retry then works.
  assert.equal((await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "lift", note: "Fair enough" }, c.mod2)).body.status, "lifted");
});

test("COM-ADM-07: the admin screen can name the member by username (with or without @)", async () => {
  const m = await req("/admin/moderation", "POST", { username: "@cal", kind: "mute", scope: "platform", days: 1, reason: REASON }, c.mod);
  assert.equal(m.status, 201);
  assert.equal(m.body.item.kind, "mute");
  assert.equal((await ModerationAction.findByPk(m.body.item.id)).UserId, id.cal);
  assert.equal((await req("/admin/moderation", "POST", { username: "nobody-here", kind: "mute", scope: "platform", reason: REASON }, c.mod)).status, 404);
  assert.equal((await req("/admin/moderation", "POST", { username: "", kind: "mute", scope: "platform", reason: REASON }, c.mod)).status, 404);
  assert.equal((await req("/admin/moderation", "POST", { username: "mod2", kind: "mute", scope: "platform", reason: REASON }, c.mod)).body.error, "moderation_rank_required");
  assert.equal((await req(`/admin/moderation/${m.body.item.id}/lift`, "POST", { note: "Clean up after test" }, c.mod)).status, 200);
});

test("COM-ADM-07b: audit rows carry the reason, the lift note and the decision note; no end reads no end", async () => {
  const b = await act("adm", { userId: id.cal, kind: "ban", scope: "community", community: "launchpad" });
  assert.equal(b.status, 201);
  const row = await AuditLog.findOne({ where: { action: "moderation_ban", subjectId: id.cal }, order: [["createdAt", "DESC"]] });
  assert.match(row.details, /^community:launchpad until:no end reason:Repeated spam links/);
  assert.equal((await req(`/admin/moderation/${b.body.item.id}/lift`, "POST", { note: "Ban lifted after a talk" }, c.adm)).status, 200);
  const lift = await AuditLog.findOne({ where: { action: "moderation_lift", details: { [Op.like]: `ban:${b.body.item.id}%` } } });
  assert.equal(lift.details, `ban:${b.body.item.id} note:Ban lifted after a talk`);
  // Its own appeal, with the longest reason and note the routes accept
  // (500 each): the audit rows keep them whole.
  const long = "r".repeat(500), longNote = "n".repeat(500);
  const m = await act("mod", { userId: id.cal, kind: "mute", scope: "platform", days: 2, reason: long });
  assert.equal(m.status, 201);
  const made = await AuditLog.findOne({ where: { action: "moderation_mute", subjectId: id.cal }, order: [["createdAt", "DESC"]] });
  assert.ok(made.details.endsWith(` reason:${long}`));
  const ap = await req(`/me/moderation/${m.body.item.id}/appeal`, "POST", { message: "Please look again at this mute today" }, c.cal);
  assert.equal(ap.status, 201);
  const d = await req(`/admin/appeals/${ap.body.id}/decide`, "POST", { decision: "lift", note: longNote }, c.mod2);
  assert.equal(d.body.status, "lifted");
  assert.ok(await AuditLog.findOne({ where: { action: "appeal_decide", subjectId: ap.body.id, details: `lift note:${longNote}` } }));
  const appealLift = await AuditLog.findOne({ where: { action: "moderation_lift", details: { [Op.like]: `mute:${m.body.item.id}%` } } });
  assert.equal(appealLift.details, `mute:${m.body.item.id} note:Appeal accepted: ${longNote}`);
});

test("COM-ADM-07b: moderation writes and member appeals have their own rate limits", async () => {
  const { resetLimiters } = await import("./ratelimit.js");
  resetLimiters();
  const wasDisabled = process.env.RATE_LIMIT_DISABLED;
  process.env.RATE_LIMIT_DISABLED = "false";
  try {
    // Appeals: 5 an hour per member, counted even for a wrong action id.
    const fake = "00000000-0000-4000-8000-000000000000";
    for (let i = 0; i < 5; i++)
      assert.equal((await req(`/me/moderation/${fake}/appeal`, "POST", { message: "x".repeat(25) }, c.bea)).status, 404);
    const sixth = await req(`/me/moderation/${fake}/appeal`, "POST", { message: "x".repeat(25) }, c.bea);
    assert.equal(sixth.status, 429);
    assert.equal(sixth.body.error, "too_many_requests");
    // Reading your own actions is not limited by it.
    assert.equal((await req("/me/moderation", "GET", null, c.bea)).status, 200);
    // Staff writes: RATE_LIMIT_MODERATION_PER_10MIN (3 in this file) per
    // staff member, across mute, ban, lift and decide.
    // A bad request (400) does not use up the count.
    for (let i = 0; i < 10; i++)
      assert.equal((await req("/admin/moderation", "POST", { userId: id.ali, kind: "nope", scope: "platform", reason: REASON }, c.mod2)).status, 400);
    // A member is refused by the route (403) and is not counted as staff.
    for (let i = 0; i < 5; i++)
      assert.equal((await req("/admin/moderation", "POST", { userId: id.cal, kind: "mute", scope: "platform", reason: REASON }, c.bea)).status, 403);
    // Three real writes go through: mute, lift, mute.
    const m1 = await req("/admin/moderation", "POST", { userId: id.ali, kind: "mute", scope: "platform", days: 1, reason: REASON }, c.mod2);
    assert.equal(m1.status, 201);
    assert.equal((await req(`/admin/moderation/${m1.body.item.id}/lift`, "POST", { note: "Limit test lift" }, c.mod2)).status, 200);
    const m2 = await req("/admin/moderation", "POST", { userId: id.bea, kind: "mute", scope: "platform", days: 1, reason: REASON }, c.mod2);
    assert.equal(m2.status, 201);
    // The fourth is refused, for every staff write route.
    const over = await req("/admin/moderation", "POST", { userId: id.cal, kind: "mute", scope: "platform", days: 1, reason: REASON }, c.mod2);
    assert.equal(over.status, 429);
    assert.equal(over.body.error, "too_many_requests");
    assert.equal((await req(`/admin/moderation/${m2.body.item.id}/lift`, "POST", { note: "Limit test lift" }, c.mod2)).status, 429);
    assert.equal((await req(`/admin/appeals/${fake}/decide`, "POST", { decision: "lift", note: "Fair enough" }, c.mod2)).status, 429);
    // Lists stay open, and another moderator has a separate count.
    assert.equal((await req("/admin/moderation", "GET", null, c.mod2)).status, 200);
    assert.equal((await req(`/admin/moderation/${m2.body.item.id}/lift`, "POST", { note: "Limit test lift" }, c.mod)).status, 200);
  } finally {
    if (wasDisabled === undefined) delete process.env.RATE_LIMIT_DISABLED;
    else process.env.RATE_LIMIT_DISABLED = wasDisabled;
    resetLimiters();
  }
});
