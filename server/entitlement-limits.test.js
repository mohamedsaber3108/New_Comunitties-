// Monthly limits and plan features: shadow counts, enforce blocks.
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
process.env.NEW_MEMBER_REVIEW_DAYS = "0";
process.env.SQLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "usam-lim-")), "db.sqlite");
const { initDb, sequelize, User, Plan, Post, Community, Room, Subscription, Conversation, UsageCounter, SiteSetting, ContentRule, Perk } = await import("./db.js");
const { default: app } = await import("./index.js");
const { invalidateSettingsCache } = await import("./site-settings.js");
const { periodKey, publishedVersionId } = await import("./entitlements.js");

let server, base, n = 0, admin;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function member() {
  const email = `limit${++n}@example.test`;
  const { cookie } = await signupLogin(req, { name: `Limit ${n}`, email, password: "abcdef1234", persona: "launchpad" });
  const user = await User.findOne({ where: { email } });
  await user.update({ discoverable: true, messagesEnabled: true });
  await req("/communities/launchpad/join", "POST", {}, cookie);
  return { user, cookie };
}
const mode = async (value) => {
  await SiteSetting.destroy({ where: { key: "entitlementsMode" } });
  if (value) await SiteSetting.create({ key: "entitlementsMode", value: JSON.stringify(value) });
  invalidateSettingsCache();
};
const post = (m, body = "A post about our product") => req("/posts", "POST", { community: "launchpad", body }, m.cookie);
const usage = async (m, featureKey = "posts.monthly") => (await UsageCounter.findOne({ where: { UserId: m.user.id, featureKey, periodKey: periodKey() } }))?.toJSON();
const subscribe = async (m, cycle) => {
  const plan = await Plan.findOne({ where: { code: "pro" } });
  return Subscription.create({ UserId: m.user.id, PlanId: plan.id, PlanVersionId: await publishedVersionId(plan.id), billingCycle: cycle, status: "active", amountEgp: 99, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 20 * 86400_000) });
};

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await member();
  await admin.user.update({ role: "super_admin" });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
});

test("shadow is the default: a Free member's fourth post works and is counted", async () => {
  await mode(null);
  const m = await member();
  for (let i = 0; i < 4; i++) assert.equal((await post(m)).status, 201);
  const u = await usage(m);
  assert.equal(u.used, 4);
  assert.equal(u.blocked, 1);
  const r = await req("/admin/entitlements/shadow", "GET", null, admin.cookie);
  assert.equal(r.body.mode, "shadow");
  assert.ok(r.body.items.find((x) => x.feature === "posts.monthly").members >= 1);
  assert.equal((await req("/admin/entitlements/shadow", "GET", null, m.cookie)).status, 403);
});

test("enforce: the fourth post is refused with the reset date; comments still work", async () => {
  await mode("enforce");
  const m = await member();
  let first;
  for (let i = 0; i < 3; i++) first = await post(m);
  const no = await post(m);
  assert.equal(no.status, 403);
  assert.equal(no.body.error, "limit_reached");
  assert.equal(no.body.feature, "posts.monthly");
  assert.equal(no.body.limit, 3);
  assert.ok(new Date(no.body.resetsAt) > new Date());
  assert.equal(await Post.count({ where: { UserId: m.user.id } }), 3);
  assert.equal((await req(`/posts/${first.body.id}/comments`, "POST", { body: "A comment is free" }, m.cookie)).status, 201);
  assert.equal((await usage(m)).used, 3);
});

test("enforce: 20 parallel posts with one use left create exactly one", async () => {
  await mode("enforce");
  const m = await member();
  await post(m);
  await post(m);
  const rs = await Promise.all(Array.from({ length: 20 }, () => post(m)));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal(await Post.count({ where: { UserId: m.user.id } }), 3);
});

test("a refused post does not use the limit, and Pro has none", async () => {
  await mode("enforce");
  const m = await member();
  assert.equal((await post(m, "x")).status, 400);
  assert.equal(await usage(m), undefined);
  await subscribe(m, "monthly");
  for (let i = 0; i < 5; i++) assert.equal((await post(m)).status, 201);
  assert.equal((await usage(m)).used, 5);
});

test("a held post refused by a moderator gives the use back; the author's own delete does not", async () => {
  await mode("enforce");
  const rule = await ContentRule.create({ kind: "keyword", pattern: "holdme", action: "hold" });
  const m = await member();
  const held = await post(m, "please holdme for review");
  assert.equal(held.body.pendingReview, true);
  assert.equal((await usage(m)).used, 1);
  const r = await req("/admin/content/bulk", "POST", { action: "hide", items: [{ type: "post", id: held.body.id }] }, admin.cookie);
  assert.equal(r.body.okCount, 1, JSON.stringify(r.body));
  assert.equal((await usage(m)).used, 0);
  const own = await post(m);
  await req(`/posts/${own.body.id}`, "DELETE", null, m.cookie);
  assert.equal((await usage(m)).used, 1);
  await rule.destroy();
});

test("new conversations: five for Free, an existing one is free", async () => {
  await mode("enforce");
  const m = await member();
  const others = [];
  for (let i = 0; i < 6; i++) others.push(await member());
  const start = (o) => req("/messages/start", "POST", { username: o.user.username }, m.cookie);
  for (const o of others.slice(0, 5)) assert.equal((await start(o)).status, 200);
  assert.equal((await start(others[0])).status, 200, "already open");
  const no = await start(others[5]);
  assert.equal(no.status, 403);
  assert.equal(no.body.error, "limit_reached");
  assert.equal(await Conversation.count({ where: { initiatorId: m.user.id } }), 5);
  assert.equal((await usage(m, "contacts.monthly")).used, 5);
});

test("curated rooms and perks follow the mode", async () => {
  const c = await Community.findOne({ where: { slug: "launchpad" } });
  const mk = () => Room.create({ CommunityId: c.id, title: "Room", status: "open" });
  const [a, b] = [await mk(), await mk()];
  const free = await member();
  const apply = (m, r) => req(`/curated-rooms/${r.id}/applications`, "POST", { motivation: "I want to join this room to learn" }, m.cookie);
  await mode("shadow");
  assert.equal((await apply(free, a)).status, 201);
  assert.equal((await usage(free, "rooms.curated_apply")).blocked, 1);
  const monthly = await member();
  await subscribe(monthly, "monthly");
  const yearly = await member();
  await subscribe(yearly, "yearly");
  const access = async (m) => (await req("/perks", "GET", null, m.cookie)).body.access;
  assert.equal((await access(monthly)).eligible, true, "nothing is taken away in shadow");
  await mode("enforce");
  const no = await apply(free, b);
  assert.equal(no.status, 403);
  assert.equal(no.body.error, "upgrade_required");
  assert.equal((await apply(monthly, b)).status, 201);
  assert.deepEqual([(await access(monthly)).eligible, (await access(monthly)).reason], [false, "annual_required"]);
  assert.equal((await access(yearly)).eligible, true);
  assert.equal((await access(free)).reason, "paid_membership_required");
  const perk = await Perk.findOne({ where: { status: "published" } });
  if (perk) assert.equal((await req(`/perks/${perk.id}/apply`, "POST", {}, monthly.cookie)).body.error, "annual_required");
});

test("off: nothing is counted or blocked; the setting accepts only known modes", async () => {
  await mode("off");
  const m = await member();
  for (let i = 0; i < 4; i++) assert.equal((await post(m)).status, 201);
  assert.equal(await usage(m), undefined);
  const bad = await req("/admin/settings", "PATCH", { entitlementsMode: "loud" }, admin.cookie);
  assert.equal(bad.status, 400);
});
