// COM-SHC-05 (matrix SHC-11): first-party product events. Off by default,
// allow-list of 17 names and their props, consent decides UserId, retention,
// admin summary roles, no personal data in props, a failed write never
// breaks the user action, migration 0012 up, down, up.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-evt-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { Sequelize } = await import("sequelize");
const { initDb, sequelize, User, ProductEvent, Community } = await import("./db.js");
const { config } = await import("./config.js");
const { track, deleteOldEvents, EVENTS, SCHEMA_VERSION } = await import("./events.js");
const { runHousekeeping } = await import("./housekeeping.js");
const migration = await import("./migrations/0012_product_events.js");
const { default: app } = await import("./index.js");

let server, base;
const cookies = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: method === "GET" ? undefined : JSON.stringify(body || {}),
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function signup(key, role) {
  const email = `${key}@evt.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  if (role) await User.update({ role }, { where: { email } });
  cookies[key] = r.cookie;
  return User.findOne({ where: { email } });
}
// Routes write without waiting, so wait for the row to show up.
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
}
const rows = (name) => ProductEvent.findAll({ where: name ? { name } : {}, raw: true });
const reset = () => ProductEvent.destroy({ where: {} });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await signup("member");
  await signup("moderator", "moderator");
  await signup("admin", "admin");
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("EVENTS_ENABLED is off by default and track() writes nothing", async () => {
  assert.equal(config.events.enabled, false);
  const u = await User.findOne({ where: { email: "member@evt.test" } });
  assert.equal(await track("login", u, { method: "password" }), false);
  assert.equal((await rows()).length, 0);
});

test("the list has the 17 names", () => {
  assert.equal(Object.keys(EVENTS).length, 17);
});

test("when on: unknown names are dropped, unknown props and free text are dropped", async () => {
  config.events.enabled = true;
  try {
    await reset();
    assert.equal(await track("not_an_event", null, {}), false);
    assert.equal(await track("signup", null, { persona: "launchpad", email: "a@b.co", note: "hello" }), true);
    assert.equal(await track("community_join", null, { community: "has space" }), true);
    assert.equal(await track("community_leave", null, { community: "a@b.co" }), true);
    assert.equal(await track("member_search", null, { results: 3, q: "secret words" }), true);
    const all = await rows();
    assert.equal(all.length, 4);
    const byName = Object.fromEntries(all.map((r) => [r.name, JSON.parse(r.props)]));
    assert.deepEqual(byName.signup, { persona: "launchpad" });
    assert.deepEqual(byName.community_join, {});
    assert.deepEqual(byName.community_leave, {});
    assert.deepEqual(byName.member_search, { results: 3 });
    for (const r of all) {
      assert.equal(r.schemaVersion, SCHEMA_VERSION);
      assert.equal(r.schemaVersion, 1);
      assert.equal(r.product, "communities");
    }
  } finally {
    config.events.enabled = false;
  }
});

test("consent off stores no UserId; consent on stores it; the value is kept on the row", async () => {
  config.events.enabled = true;
  try {
    await reset();
    const u = await User.findOne({ where: { email: "member@evt.test" } });
    assert.equal(u.analyticsConsent, false);
    await track("login", u, { method: "password" });
    const off = await rows("login");
    assert.equal(off[0].UserId, null);
    assert.equal(!!off[0].consent, false);
    // The member switches it on through the real route.
    const patch = await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
    assert.equal(patch.status, 200);
    assert.equal(patch.body.user.analyticsConsent, true);
    await reset();
    const on = await User.findOne({ where: { email: "member@evt.test" } });
    await track("login", on, { method: "password" });
    const kept = await rows("login");
    assert.equal(kept[0].UserId, on.id);
    assert.equal(!!kept[0].consent, true);
    // Own events are in the member's export.
    const exp = await req("/users/me/export", "GET", null, cookies.member);
    assert.equal(exp.body.analyticsConsent, true);
    assert.equal(exp.body.events.length, 1);
    assert.equal(exp.body.events[0].name, "login");
    assert.equal(exp.body.events[0].UserId, undefined);
    // Switch off again: new rows have no UserId.
    await req("/me", "PATCH", { analyticsConsent: false }, cookies.member);
    await track("login", await User.findOne({ where: { email: "member@evt.test" } }), { method: "password" });
    // The earlier row was unlinked on withdrawal, the new one has no UserId.
    assert.equal((await rows("login")).filter((r) => r.UserId === null).length, 2);
  } finally {
    config.events.enabled = false;
  }
});

test("tour_done is written only with consent", async () => {
  config.events.enabled = true;
  try {
    await reset();
    assert.equal((await req("/me/analytics/tour-done", "POST", {}, cookies.member)).status, 200);
    assert.equal((await rows("tour_done")).length, 0);
    assert.equal((await req("/me/analytics/tour-done", "POST", {})).status, 401);
    await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
    await req("/me/analytics/tour-done", "POST", {}, cookies.member);
    assert.equal((await rows("tour_done")).length, 1);
    await req("/me", "PATCH", { analyticsConsent: false }, cookies.member);
  } finally {
    config.events.enabled = false;
  }
});

test("retention: rows older than the limit are deleted, newer rows stay", async () => {
  config.events.enabled = true;
  try {
    await reset();
    await track("login", null, { method: "password" });
    const old = await ProductEvent.create({ name: "login", props: "{}" });
    await ProductEvent.update({ createdAt: new Date(Date.now() - 200 * 86400_000) }, { where: { id: old.id }, silent: true });
    const edge = await ProductEvent.create({ name: "login", props: "{}" });
    await ProductEvent.update({ createdAt: new Date(Date.now() - 100 * 86400_000) }, { where: { id: edge.id }, silent: true });
    assert.equal(config.events.retentionDays, 180);
    assert.equal(await deleteOldEvents(), 1);
    assert.equal((await rows()).length, 2);
    // Housekeeping runs it too, also while logging is off.
    config.events.enabled = false;
    await ProductEvent.update({ createdAt: new Date(Date.now() - 181 * 86400_000) }, { where: { id: edge.id }, silent: true });
    const done = await runHousekeeping({
      Session: sequelize.models.Session,
      VerificationToken: sequelize.models.VerificationToken,
      OutboxMessage: sequelize.models.OutboxMessage,
      WebhookEvent: sequelize.models.WebhookEvent,
      Notification: sequelize.models.Notification,
      MediaAsset: sequelize.models.MediaAsset,
      User,
      models: sequelize.models,
    });
    assert.equal(done.events, 1);
    assert.equal((await rows()).length, 1);
  } finally {
    config.events.enabled = false;
  }
});

test("admin summary: no sign-in 401, member 403, moderator 403, admin 200", async () => {
  assert.equal((await req("/admin/events/summary?days=7")).status, 401);
  assert.equal((await req("/admin/events/summary?days=7", "GET", null, cookies.member)).status, 403);
  assert.equal((await req("/admin/events/summary?days=7", "GET", null, cookies.moderator)).status, 403);
  const off = await req("/admin/events/summary?days=7", "GET", null, cookies.admin);
  assert.equal(off.status, 200);
  assert.equal(off.body.enabled, false);
  assert.equal(off.body.message, "Event logging is off");
  assert.deepEqual(off.body.items, []);
  assert.equal((await req("/admin/events/summary?days=5", "GET", null, cookies.admin)).status, 400);
});

test("admin summary counts per event per day, with no rows and no user ids", async () => {
  config.events.enabled = true;
  try {
    await reset();
    const u = await User.findOne({ where: { email: "member@evt.test" } });
    await User.update({ analyticsConsent: true }, { where: { id: u.id } });
    await track("post_create", await User.findByPk(u.id), { community: "launchpad" });
    await track("post_create", null, { community: "launchpad" });
    await track("login", null, { method: "password" });
    const r = await req("/admin/events/summary?days=7", "GET", null, cookies.admin);
    assert.equal(r.status, 200);
    assert.equal(r.body.enabled, true);
    assert.equal(r.body.items.length, 17);
    const post = r.body.items.find((i) => i.name === "post_create");
    assert.equal(post.total, 2);
    assert.equal(post.byDay.length, 7);
    assert.equal(post.byDay.at(-1).count, 2);
    assert.equal(r.body.items.find((i) => i.name === "login").total, 1);
    assert.ok(!JSON.stringify(r.body).includes(u.id), "no user id in the summary");
    assert.equal((await req("/admin/events/summary?days=30", "GET", null, cookies.admin)).body.periodDays, 30);
    await User.update({ analyticsConsent: false }, { where: { id: u.id } });
  } finally {
    config.events.enabled = false;
  }
});

test("real routes write events and no personal data lands in props", async () => {
  config.events.enabled = true;
  try {
    await reset();
    const slug = (await Community.findOne()).slug;
    assert.equal((await req(`/communities/${slug}/join`, "POST", {}, cookies.member)).status, 200);
    await until(async () => (await rows("community_join")).length === 1);
    await User.update({ discoverable: true }, { where: { email: "admin@evt.test" } });
    const search = await req("/members?q=User%20admin", "GET", null, cookies.member);
    assert.equal(search.status, 200);
    await until(async () => (await rows("member_search")).length === 1);
    const post = await req("/posts", "POST", { community: slug, body: "A private sentence about nothing" }, cookies.member);
    assert.equal(post.status, 201);
    await until(async () => (await rows("post_create")).length === 1);
    const all = await rows();
    const text = JSON.stringify(all);
    for (const bad of ["member@evt.test", "User member", "private sentence", "User admin", "usam_session"]) assert.ok(!text.includes(bad), bad);
    assert.ok(all.every((r) => r.UserId === null), "consent is off, so no UserId");
    assert.deepEqual(JSON.parse(all.find((r) => r.name === "member_search").props), { results: 1 });
  } finally {
    config.events.enabled = false;
  }
});

test("a failing insert does not break the user action", async () => {
  config.events.enabled = true;
  const real = ProductEvent.create;
  ProductEvent.create = async () => {
    throw new Error("disk full secret-detail");
  };
  try {
    assert.equal(await track("login", null, { method: "password" }), false);
    const slug = (await Community.findOne()).slug;
    const r = await req(`/communities/${slug}/join`, "POST", {}, cookies.moderator);
    assert.equal(r.status, 200);
    assert.equal(r.body.joined, true);
  } finally {
    ProductEvent.create = real;
    config.events.enabled = false;
  }
});

// ---- COM-SHC-05b: rate limit, unlink on withdrawal, deletion ----------------
const { resetLimiters } = await import("./ratelimit.js");
const { AuditLog } = await import("./db.js");

test("tour_done: the 11th call in an hour gets 429 and writes no row", async () => {
  config.events.enabled = true;
  process.env.RATE_LIMIT_DISABLED = "false";
  resetLimiters();
  try {
    await reset();
    await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
    for (let i = 0; i < 10; i++) assert.equal((await req("/me/analytics/tour-done", "POST", {}, cookies.member)).status, 200);
    const before = (await rows("tour_done")).length;
    const r = await req("/me/analytics/tour-done", "POST", {}, cookies.member);
    assert.equal(r.status, 429);
    assert.equal((await rows("tour_done")).length, before);
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
    resetLimiters();
    config.events.enabled = false;
  }
});

test("tour_done: a second call on the same day writes no second row", async () => {
  config.events.enabled = true;
  try {
    await reset();
    await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
    assert.equal((await req("/me/analytics/tour-done", "POST", {}, cookies.member)).status, 200);
    assert.equal((await req("/me/analytics/tour-done", "POST", {}, cookies.member)).status, 200);
    assert.equal((await rows("tour_done")).length, 1);
    const old = new Date(Date.now() - 2 * 86400_000);
    await ProductEvent.update({ createdAt: old, dayKey: old.toISOString().slice(0, 10) }, { where: {}, silent: true });
    await req("/me/analytics/tour-done", "POST", {}, cookies.member);
    assert.equal((await rows("tour_done")).length, 2, "a new day writes a new row");
  } finally {
    config.events.enabled = false;
  }
});

test("tour_done: 5 posts at once leave exactly 1 row (unique day key)", async () => {
  config.events.enabled = true;
  try {
    await reset();
    await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
    const rs = await Promise.all(Array.from({ length: 5 }, () => req("/me/analytics/tour-done", "POST", {}, cookies.member)));
    assert.ok(rs.every((r) => r.status === 200));
    assert.equal((await rows("tour_done")).length, 1);
    // Direct calls race the same way.
    await reset();
    const me = await User.findOne({ where: { email: "member@evt.test" } });
    const out = await Promise.all(Array.from({ length: 5 }, () => track("tour_done", me, {}, { consentOnly: true })));
    assert.equal(out.filter(Boolean).length, 1);
    assert.equal((await rows("tour_done")).length, 1);
  } finally {
    config.events.enabled = false;
  }
});

test("migration 0013: up, down, up; the unique key is enforced", async () => {
  const qi = sequelize.getQueryInterface();
  const m13 = await import("./migrations/0013_product_events_day_key.js");
  const state = async () => ({
    column: !!(await qi.describeTable("ProductEvents")).dayKey,
    index: (await qi.showIndex("ProductEvents")).some((i) => i.name === "product_events_user_day" && i.unique),
  });
  assert.equal(m13.name, "0013_product_events_day_key");
  assert.deepEqual(await state(), { column: true, index: true });
  await m13.up(qi, Sequelize); // safe to run again
  assert.deepEqual(await state(), { column: true, index: true });
  await m13.down(qi, Sequelize);
  assert.deepEqual(await state(), { column: false, index: false });
  await m13.up(qi, Sequelize);
  assert.deepEqual(await state(), { column: true, index: true });
});

test("consent withdrawal unlinks only that member's rows, audits it, and the export is empty", async () => {
  config.events.enabled = true;
  try {
    const other = await signup("other");
    await reset();
    await req("/me", "PATCH", { analyticsConsent: true }, cookies.other);
    await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
    const me = await User.findOne({ where: { email: "member@evt.test" } });
    const o = await User.findByPk(other.id);
    await track("login", me, { method: "password" });
    await track("login", me, { method: "password" });
    await track("login", o, { method: "password" });
    const audits = () => AuditLog.count({ where: { action: "analytics_consent_withdrawn", UserId: me.id } });
    const auditBefore = await audits();
    const p = await req("/me", "PATCH", { analyticsConsent: false }, cookies.member);
    assert.equal(p.status, 200);
    const all = await rows("login");
    assert.equal(all.filter((r) => r.UserId === me.id).length, 0);
    assert.equal(all.filter((r) => r.UserId === other.id).length, 1);
    assert.ok(all.filter((r) => r.UserId === null).length >= 2, "rows stay as anonymous counts");
    assert.ok(all.filter((r) => r.UserId === null).every((r) => !r.consent));
    assert.equal(await audits(), auditBefore + 1);
    const last = await AuditLog.findOne({ where: { action: "analytics_consent_withdrawn", UserId: me.id }, order: [["createdAt", "DESC"]], raw: true });
    assert.equal(last.details, "consent withdrawn");
    const exp = await req("/users/me/export", "GET", null, cookies.member);
    assert.deepEqual(exp.body.events, []);
    // Turning it off again (already off) writes no second audit row.
    await req("/me", "PATCH", { analyticsConsent: false }, cookies.member);
    assert.equal(await audits(), auditBefore + 1);
  } finally {
    config.events.enabled = false;
  }
});

test("withdrawal is atomic: if the unlink fails, consent stays on and no audit row is written", async () => {
  await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
  const me = await User.findOne({ where: { email: "member@evt.test" } });
  const count = () => AuditLog.count({ where: { action: "analytics_consent_withdrawn", UserId: me.id } });
  const before = await count();
  const real = ProductEvent.update;
  ProductEvent.update = async () => {
    throw new Error("unlink failed");
  };
  try {
    const r = await req("/me", "PATCH", { analyticsConsent: false }, cookies.member);
    assert.equal(r.status, 500);
  } finally {
    ProductEvent.update = real;
  }
  assert.equal((await User.findByPk(me.id)).analyticsConsent, true);
  assert.equal(await count(), before);
});

test("withdrawal is atomic: if the audit write fails, the unlink and the consent change roll back too", async () => {
  config.events.enabled = true;
  const real = AuditLog.create;
  try {
    await reset();
    await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
    const me = await User.findOne({ where: { email: "member@evt.test" } });
    await track("login", me, { method: "password" });
    assert.equal((await rows("login")).filter((r) => r.UserId === me.id).length, 1);
    AuditLog.create = async () => {
      throw new Error("audit failed");
    };
    const r = await req("/me", "PATCH", { analyticsConsent: false }, cookies.member);
    assert.equal(r.status, 500);
    AuditLog.create = real;
    assert.equal((await User.findByPk(me.id)).analyticsConsent, true);
    const linked = (await rows("login")).filter((x) => x.UserId === me.id);
    assert.equal(linked.length, 1, "the row is still linked");
    assert.ok(linked[0].consent, "consent value on the row is kept");
  } finally {
    AuditLog.create = real;
    config.events.enabled = false;
  }
});

test("platform-config says whether logging is on, for both values", async () => {
  try {
    config.events.enabled = false;
    assert.equal((await req("/platform-config")).body.eventsEnabled, false);
    config.events.enabled = true;
    assert.equal((await req("/platform-config")).body.eventsEnabled, true);
  } finally {
    config.events.enabled = false;
  }
});

test("account deletion unlinks the member's rows and leaves other members' rows", async () => {
  config.events.enabled = true;
  try {
    const gone = await signup("leaver");
    await reset();
    await req("/me", "PATCH", { analyticsConsent: true }, cookies.leaver);
    const keep = await User.findOne({ where: { email: "other@evt.test" } });
    await track("login", await User.findByPk(gone.id), { method: "password" });
    await track("login", await User.findByPk(keep.id), { method: "password" });
    const d = await req("/users/me", "DELETE", { confirm: "DELETE", password: "abcdef1234" }, cookies.leaver);
    assert.equal(d.status, 200);
    const all = await rows("login");
    assert.equal(all.filter((r) => r.UserId === gone.id).length, 0);
    assert.equal(all.filter((r) => r.UserId === keep.id).length, 1);
    assert.ok(all.filter((r) => r.UserId === null).length >= 1, "the leaver's row stays as an anonymous count");
  } finally {
    config.events.enabled = false;
  }
});

test("with EVENTS_ENABLED off, the tour route writes no row", async () => {
  await reset();
  await req("/me", "PATCH", { analyticsConsent: true }, cookies.member);
  assert.equal((await req("/me/analytics/tour-done", "POST", {}, cookies.member)).status, 200);
  assert.equal((await rows()).length, 0);
  await req("/me", "PATCH", { analyticsConsent: false }, cookies.member);
});

test("migration 0012: up, down, up on this database", async () => {
  const qi = sequelize.getQueryInterface();
  const has = async () => ({
    table: (await qi.showAllTables()).map((t) => (typeof t === "string" ? t : t.tableName)).includes("ProductEvents"),
    column: !!(await qi.describeTable("Users")).analyticsConsent,
  });
  assert.deepEqual(await has(), { table: true, column: true });
  assert.equal(migration.name, "0012_product_events");
  await migration.up(qi, Sequelize); // safe to run again
  assert.deepEqual(await has(), { table: true, column: true });
  await migration.down(qi, Sequelize);
  assert.deepEqual(await has(), { table: false, column: false });
  await migration.up(qi, Sequelize);
  assert.deepEqual(await has(), { table: true, column: true });
  const col = (await qi.describeTable("Users")).analyticsConsent;
  assert.equal(col.allowNull, false);
});
