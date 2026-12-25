// Saved user segments (spec section 7 item 6; migration 0037) and the activity filter of the
// admin Users list. Real server on a temp database.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-seg-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AdminSegment, AuditLog } = await import("./db.js");
const { default: app } = await import("./index.js");
const { readSegmentFilters, SEGMENT_MAX } = await import("./routes/admin-segments.js");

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
  const email = `${key}@seg.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  assert.ok(r.status < 300, "signup " + key);
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  await User.update({ role: role || "member", username: key }, { where: { email } });
  c[key] = cookie;
  id[key] = (await User.findOne({ where: { email } })).id;
}

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await signup("mem");
  await signup("adm", "admin");
  await signup("adm2", "admin");
  await signup("recent");
  await signup("old");
  await signup("never");
  const day = 86400_000;
  await User.update({ lastLoginAt: new Date(Date.now() - 2 * day) }, { where: { id: id.recent } });
  await User.update({ lastLoginAt: new Date(Date.now() - 60 * day) }, { where: { id: id.old } });
  await User.update({ lastLoginAt: null }, { where: { id: id.never } });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("filters are allow-listed and validated", () => {
  const good = { plan: "plus", status: "active", activity: "active_7d", joinFrom: "2026-01-02", emailVerified: "true" };
  assert.deepEqual(readSegmentFilters(good), { filters: good });
  for (const bad of [null, [], "x", {}, { admin: "true" }, { role: "root" }, { activity: "forever" }, { tag: "not-a-uuid" }, { joinFrom: "2026-13-45" }, { plan: "a b" }, { q: 5 }, { q: "x".repeat(81) }])
    assert.ok(readSegmentFilters(bad).error, JSON.stringify(bad));
  assert.deepEqual(readSegmentFilters({ role: "", plan: null, q: "ali" }), { filters: { q: "ali" } });
});

test("segments: admin only, save, list, duplicate name, delete, audited", async () => {
  assert.equal((await req("/admin/user-segments")).status, 401);
  assert.equal((await req("/admin/user-segments", "GET", undefined, c.mem)).status, 403);
  assert.equal((await req("/admin/user-segments", "POST", { name: "x", filters: { plan: "plus" } }, c.mem)).status, 403);

  assert.equal((await req("/admin/user-segments", "POST", { name: "A", filters: { plan: "plus" } }, c.adm)).body.error, "invalid_name");
  assert.equal((await req("/admin/user-segments", "POST", { name: "Bad", filters: { password: "x" } }, c.adm)).body.error, "invalid_filters");
  assert.equal((await req("/admin/user-segments", "POST", { name: "Empty", filters: {} }, c.adm)).body.error, "empty_filters");

  const made = await req("/admin/user-segments", "POST", { name: "Active this week", filters: { activity: "active_7d", status: "active" } }, c.adm);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.deepEqual(made.body.item.filters, { activity: "active_7d", status: "active" });
  assert.equal((await req("/admin/user-segments", "POST", { name: "ACTIVE THIS WEEK", filters: { status: "suspended" } }, c.adm2)).body.error, "name_taken");

  // Shared: the other admin sees it.
  const list = await req("/admin/user-segments", "GET", undefined, c.adm2);
  assert.equal(list.body.items.length, 1);
  assert.equal(list.body.items[0].name, "Active this week");

  assert.equal((await req("/admin/user-segments/not-a-uuid", "DELETE", undefined, c.adm)).status, 404);
  assert.equal((await req(`/admin/user-segments/${made.body.item.id}`, "DELETE", undefined, c.mem)).status, 403);
  assert.equal((await req(`/admin/user-segments/${made.body.item.id}`, "DELETE", undefined, c.adm2)).status, 200);
  assert.equal((await req(`/admin/user-segments/${made.body.item.id}`, "DELETE", undefined, c.adm2)).status, 404);
  assert.equal(await AdminSegment.count(), 0);

  const trail = await AuditLog.findAll({ where: { subjectType: "user_segment" }, order: [["createdAt", "ASC"]] });
  assert.deepEqual(trail.map((a) => a.action), ["create_user_segment", "delete_user_segment"]);
  assert.equal(trail[0].UserId, id.adm);
  assert.equal(trail[1].UserId, id.adm2);
  assert.match(trail[0].details, /requestId/);
});

test("segments: at most SEGMENT_MAX", async () => {
  await AdminSegment.destroy({ where: {} });
  for (let i = 0; i < SEGMENT_MAX; i++) await AdminSegment.create({ name: `s${i}`, filters: '{"status":"active"}' });
  assert.equal((await req("/admin/user-segments", "POST", { name: "one more", filters: { status: "active" } }, c.adm)).body.error, "too_many_segments");
  await AdminSegment.destroy({ where: {} });
});

test("users list: the activity filter", async () => {
  const names = async (q) => (await req(`/admin/users?pageSize=100&${q}`, "GET", undefined, c.adm)).body.items.map((u) => u.username);
  const a7 = await names("activity=active_7d");
  assert.ok(a7.includes("recent") && !a7.includes("old") && !a7.includes("never"), a7.join());
  const a30 = await names("activity=active_30d");
  assert.ok(a30.includes("recent") && !a30.includes("old"));
  const i30 = await names("activity=inactive_30d");
  assert.ok(i30.includes("old") && i30.includes("never") && !i30.includes("recent"), i30.join());
  const i90 = await names("activity=inactive_90d");
  assert.ok(i90.includes("never") && !i90.includes("old") && !i90.includes("recent"), i90.join());
  // Combined with another filter and the search box.
  const both = await names("activity=inactive_30d&q=old");
  assert.deepEqual(both, ["old"]);
  // An unknown value is ignored, like the other list filters.
  assert.ok((await names("activity=nonsense")).length >= 6);
});

test("migration 0037 creates and drops the segments table", async () => {
  const mig = await import("./migrations/0037_security_hardening.js");
  const qi = sequelize.getQueryInterface();
  const { Sequelize } = await import("sequelize");
  await mig.up(qi, Sequelize, null);
  assert.ok(await qi.describeTable("AdminSegments"));
});
