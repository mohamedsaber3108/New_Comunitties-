// Item 11: admin-only member tags. Admin only, case-insensitive uniqueness,
// the tag filter on /admin/users, the bulk cap, privacy (no member-facing
// route returns tags), cascade on user delete, and the 0018 migration.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-tags-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Tag, UserTag, AuditLog } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base, adminCookie, memberCookie, memberId;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function signup(email) {
  const r = await signupLogin(req, { name: "User " + email, email, password: "abcdef1234", persona: "launchpad" });
  return r.cookie;
}
const A = (route, method = "GET", body) => req(route, method, body, adminCookie);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  memberCookie = await signup("tagmember@example.test");
  adminCookie = await signup("tagadmin@example.test");
  await User.update({ role: "admin" }, { where: { email: "tagadmin@example.test" } });
  memberId = (await User.findOne({ where: { email: "tagmember@example.test" } })).id;
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("tag endpoints are admin only", async () => {
  for (const [m, p, b] of [
    ["GET", "/admin/tags"],
    ["POST", "/admin/tags", { name: "x" }],
    ["PATCH", "/admin/tags/00000000-0000-4000-8000-000000000000", { name: "y" }],
    ["DELETE", "/admin/tags/00000000-0000-4000-8000-000000000000"],
    ["POST", "/admin/tags/00000000-0000-4000-8000-000000000000/bulk", { userIds: [memberId] }],
    ["POST", `/admin/users/${memberId}/tags`, { tagId: "00000000-0000-4000-8000-000000000000" }],
    ["DELETE", `/admin/users/${memberId}/tags/00000000-0000-4000-8000-000000000000`],
  ]) {
    assert.equal((await req(p, m, b, memberCookie)).status, 403, `${m} ${p} member`);
    assert.equal((await req(p, m, b)).status, 401, `${m} ${p} anonymous`);
  }
});

test("names are unique ignoring case, colours come from the fixed set, changes are audited", async () => {
  const ok = await A("/admin/tags", "POST", { name: "VIP", color: "blue" });
  assert.equal(ok.status, 201);
  assert.equal((await A("/admin/tags", "POST", { name: "vip" })).status, 409);
  assert.equal((await A("/admin/tags", "POST", { name: "  Vip  " })).status, 409);
  assert.equal((await A("/admin/tags", "POST", { name: "Bad", color: "hotpink" })).status, 400);
  assert.equal((await A("/admin/tags", "POST", { name: "   " })).status, 400);
  const other = await A("/admin/tags", "POST", { name: "Mentor", color: "green" });
  assert.equal(other.status, 201);
  assert.equal((await A(`/admin/tags/${other.body.id}`, "PATCH", { name: "vIp" })).status, 409);
  const renamed = await A(`/admin/tags/${other.body.id}`, "PATCH", { name: "Mentors", color: "teal" });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.name, "Mentors");
  const list = await A("/admin/tags");
  assert.deepEqual(list.body.items.map((t) => t.name).sort(), ["Mentors", "VIP"]);
  assert.ok(list.body.colors.includes("blue"));
  const rows = await AuditLog.findAll({ where: { subjectType: "tag" } });
  assert.deepEqual(rows.map((r) => r.action).sort(), ["create_tag", "create_tag", "update_tag"]);
});

test("add and remove a tag on a member, filter /admin/users by tag, audited", async () => {
  const vip = (await A("/admin/tags")).body.items.find((t) => t.name === "VIP");
  const add = await A(`/admin/users/${memberId}/tags`, "POST", { tagId: vip.id });
  assert.equal(add.status, 201);
  const again = await A(`/admin/users/${memberId}/tags`, "POST", { tagId: vip.id });
  assert.equal(again.status, 200);
  assert.equal(again.body.added, false);
  assert.equal(await UserTag.count({ where: { UserId: memberId, TagId: vip.id } }), 1);

  const all = await A("/admin/users");
  assert.equal(all.status, 200);
  const mine = all.body.items.find((u) => u.id === memberId);
  assert.deepEqual(mine.tags.map((t) => t.name), ["VIP"]);

  const filtered = await A(`/admin/users?tag=${vip.id}`);
  assert.deepEqual(filtered.body.items.map((u) => u.id), [memberId]);
  assert.equal(filtered.body.total, 1);
  assert.equal((await A("/admin/users?tag=not-a-uuid")).status, 400);
  assert.equal((await A("/admin/users?tag=00000000-0000-4000-8000-000000000000")).body.items.length, 0);

  const rem = await A(`/admin/users/${memberId}/tags/${vip.id}`, "DELETE");
  assert.equal(rem.body.removed, true);
  assert.equal((await A(`/admin/users?tag=${vip.id}`)).body.items.length, 0);
  const actions = (await AuditLog.findAll({ where: { subjectType: "user", subjectId: memberId } })).map((r) => r.action);
  assert.ok(actions.includes("add_member_tag") && actions.includes("remove_member_tag"));
});

test("bulk add is capped at 100 members", async () => {
  const tag = (await A("/admin/tags", "POST", { name: "Bulk", color: "red" })).body;
  const many = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const over = await A(`/admin/tags/${tag.id}/bulk`, "POST", { userIds: many });
  assert.equal(over.status, 400);
  assert.equal(over.body.error, "bulk_limit");
  assert.equal((await A(`/admin/tags/${tag.id}/bulk`, "POST", { userIds: [] })).status, 400);
  assert.equal((await A(`/admin/tags/${tag.id}/bulk`, "POST", { userIds: ["nope"] })).status, 400);
  const users = [];
  for (let i = 0; i < 100; i++)
    users.push(await User.create({ name: `Bulk ${i}`, username: `bulkt${i}`, email: `bulkt${i}@example.test`, passwordHash: "x" }));
  const ok = await A(`/admin/tags/${tag.id}/bulk`, "POST", { userIds: users.map((u) => u.id) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.added, 100);
  const dup = await A(`/admin/tags/${tag.id}/bulk`, "POST", { userIds: [users[0].id, memberId] });
  assert.equal(dup.body.added, 1);
  assert.equal(dup.body.alreadyTagged, 1);
});

test("deleting a tag in use needs confirm; the links go with it", async () => {
  const tag = (await A("/admin/tags", "POST", { name: "Temp" })).body;
  await A(`/admin/users/${memberId}/tags`, "POST", { tagId: tag.id });
  const refused = await A(`/admin/tags/${tag.id}`, "DELETE");
  assert.equal(refused.status, 409);
  assert.equal(refused.body.members, 1);
  const done = await A(`/admin/tags/${tag.id}?confirm=true`, "DELETE");
  assert.equal(done.status, 200);
  assert.equal(await UserTag.count({ where: { TagId: tag.id } }), 0);
  const unused = (await A("/admin/tags", "POST", { name: "Unused" })).body;
  assert.equal((await A(`/admin/tags/${unused.id}`, "DELETE")).status, 200);
});

test("privacy: no member-facing response contains tags", async () => {
  const tag = (await A("/admin/tags", "POST", { name: "Secret-Label" })).body;
  await A(`/admin/users/${memberId}/tags`, "POST", { tagId: tag.id });
  for (const route of ["/auth/me", "/users/me/export", "/members", `/members/${memberId}`, "/users/me"]) {
    const r = await fetch(base + "/api/v1" + route, { headers: { Cookie: memberCookie } });
    const text = await r.text();
    assert.ok(!/secret-label/i.test(text), `${route} leaked the tag name`);
    assert.ok(!/"tags"/.test(text), `${route} has a tags field`);
  }
  // A different member browsing the directory sees nothing either.
  const other = await signup("tagother@example.test");
  for (const route of ["/members", `/members/${memberId}`]) {
    const r = await fetch(base + "/api/v1" + route, { headers: { Cookie: other } });
    const text = await r.text();
    assert.ok(!/secret-label/i.test(text) && !/"tags"/.test(text), `${route} leaked tags to another member`);
  }
});

test("cascade: deleting a user removes their UserTag rows only", async () => {
  const tag = (await A("/admin/tags", "POST", { name: "Cascade" })).body;
  const u = await User.create({ name: "Gone", username: "gonetag", email: "gonetag@example.test", passwordHash: "x" });
  await UserTag.create({ UserId: u.id, TagId: tag.id });
  await UserTag.create({ UserId: memberId, TagId: tag.id });
  await u.destroy();
  assert.equal(await UserTag.count({ where: { UserId: u.id } }), 0);
  assert.equal(await UserTag.count({ where: { TagId: tag.id } }), 1);
  assert.ok(await Tag.findByPk(tag.id));
});

test("migration 0018 is named and creates both tables idempotently", async () => {
  const m = await import("./migrations/0018_member_tags.js");
  assert.equal(m.name, "0018_member_tags");
  await m.up();
  await m.up();
  const qi = sequelize.getQueryInterface();
  const t = await qi.showAllTables();
  const names = t.map((x) => (typeof x === "string" ? x : x.tableName));
  assert.ok(names.includes("Tags") && names.includes("UserTags"));
});
