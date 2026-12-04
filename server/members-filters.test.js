// COM-NF-02 (NF-03): member directory filters. q, community, persona and
// sort are ANDed; unknown values are 400 invalid_filter; opted-out, deleted,
// suspended and blocked members never show; keyset paging keeps the filter.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-members-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Community, Membership, Block } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base;
async function req(route, cookie) {
  const r = await fetch(base + "/api/v1" + route, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const names = (r) => r.body.items.map((u) => u.name);
let seq = 0;
async function member(name, extra = {}) {
  seq++;
  return User.create({
    name,
    username: `dirf${seq}`,
    email: `dirf${seq}@example.test`,
    passwordHash: "x",
    discoverable: true,
    ...extra,
  });
}
let comA, comB;
before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  [comA] = await Community.findOrCreate({ where: { slug: "launchpad" }, defaults: { nameEn: "Launchpad", nameAr: "لانش باد" } });
  [comB] = await Community.findOrCreate({ where: { slug: "studentzone" }, defaults: { nameEn: "Student", nameAr: "طالب" } });
  const amal = await member("Amal Filter", { persona: "launchpad" });
  const bassem = await member("Bassem Filter", { persona: "studentzone" });
  const carla = await member("Carla Filter", { persona: "launchpad" });
  await member("Hidden Filter", { discoverable: false });
  await member("Gone Filter", { isDeleted: true, status: "deleted" });
  await member("Suspended Filter", { status: "suspended" });
  await Membership.create({ UserId: amal.id, CommunityId: comA.id });
  await Membership.create({ UserId: bassem.id, CommunityId: comB.id });
  await Membership.create({ UserId: carla.id, CommunityId: comB.id });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("q matches name or username, case-insensitively", async () => {
  assert.deepEqual(names(await req("/members?q=bassem")), ["Bassem Filter"]);
  const byUser = await User.findOne({ where: { name: "Carla Filter" } });
  assert.deepEqual(names(await req(`/members?q=${byUser.username}`)), ["Carla Filter"]);
});

test("q with percent or underscore is not a wildcard", async () => {
  assert.equal((await req("/members?q=%25")).body.items.length, 0);
  assert.equal((await req("/members?q=_")).body.items.length, 0);
});

test("community filter", async () => {
  assert.deepEqual(names(await req("/members?community=launchpad")), ["Amal Filter"]);
  assert.deepEqual(names(await req("/members?community=studentzone&sort=name")), ["Bassem Filter", "Carla Filter"]);
});

test("persona filter", async () => {
  assert.deepEqual(names(await req("/members?persona=studentzone")), ["Bassem Filter"]);
});

test("filters combine with AND", async () => {
  assert.deepEqual(names(await req("/members?community=studentzone&persona=launchpad")), ["Carla Filter"]);
  assert.equal((await req("/members?community=launchpad&persona=studentzone")).body.items.length, 0);
  assert.deepEqual(names(await req("/members?community=studentzone&q=bass")), ["Bassem Filter"]);
});

test("sort: name is A to Z, newest is the default", async () => {
  const byName = names(await req("/members?q=Filter&sort=name"));
  assert.deepEqual(byName, ["Amal Filter", "Bassem Filter", "Carla Filter"]);
  const newest = names(await req("/members?q=Filter"));
  assert.equal(newest.length, 3);
  assert.deepEqual(newest, names(await req("/members?q=Filter&sort=newest")));
});

test("paging keeps the filter, for both sorts, with no repeats", async () => {
  for (const sort of ["newest", "name"]) {
    const seen = [];
    let cursor = "";
    for (let i = 0; i < 5; i++) {
      const r = await req(`/members?q=Filter&sort=${sort}&limit=1${cursor}`);
      assert.equal(r.status, 200);
      seen.push(...names(r));
      if (!r.body.hasMore) break;
      cursor = `&cursor=${encodeURIComponent(r.body.nextCursor)}`;
    }
    assert.equal(new Set(seen).size, 3, sort);
    assert.ok(seen.every((n) => n.endsWith("Filter")));
  }
});

test("opted-out, deleted and suspended members never appear", async () => {
  const all = names(await req("/members?q=Filter&limit=100"));
  for (const hidden of ["Hidden Filter", "Gone Filter", "Suspended Filter"]) assert.ok(!all.includes(hidden), hidden);
});

test("the response has only card fields: no email, phone or last seen", async () => {
  const [item] = (await req("/members?q=Amal")).body.items;
  for (const k of ["email", "phone", "lastSeenAt", "lastLoginAt", "role", "passwordHash"]) assert.ok(!(k in item), k);
});

test("unknown values are 400 invalid_filter", async () => {
  for (const qs of ["persona=admin", "sort=email", "community=nope", "community=../x", "persona=a&persona=b", `q=${"x".repeat(81)}`]) {
    const r = await req("/members?" + qs);
    assert.equal(r.status, 400, qs);
    assert.equal(r.body.error, "invalid_filter", qs);
  }
  assert.equal((await req(`/members?q=${"x".repeat(80)}`)).status, 200);
  assert.equal((await req("/members?cursor=garbage")).body.error, "invalid_cursor");
});

test("name sort ignores case", async () => {
  await member("zed Lower", { persona: "hrconnect" });
  await member("Yan Upper", { persona: "hrconnect" });
  assert.deepEqual(names(await req("/members?persona=hrconnect&sort=name")), ["Yan Upper", "zed Lower"]);
  const first = await req("/members?persona=hrconnect&sort=name&limit=1");
  const second = await req(`/members?persona=hrconnect&sort=name&limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`);
  assert.deepEqual([...names(first), ...names(second)], ["Yan Upper", "zed Lower"]);
});

test("newest is ordered by createdAt, latest first", async () => {
  const when = (d) => new Date(Date.now() - d * 86400000);
  await member("Old Order", { persona: "freelancespace", createdAt: when(3) });
  await member("Mid Order", { persona: "freelancespace", createdAt: when(2) });
  await member("New Order", { persona: "freelancespace", createdAt: when(1) });
  assert.deepEqual(names(await req("/members?persona=freelancespace")), ["New Order", "Mid Order", "Old Order"]);
});

test("a forged cursor, or one from the other sort, is 400 with a filter", async () => {
  const enc = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const id = "00000000-0000-4000-8000-000000000000";
  for (const bad of [enc(["x"]), enc(["x", "not-a-uuid"]), enc(["not a date", id])]) {
    const r = await req(`/members?community=studentzone&sort=newest&cursor=${bad}`);
    assert.equal(r.status, 400, bad);
    assert.equal(r.body.error, "invalid_cursor");
  }
  const byName = await req("/members?community=studentzone&sort=name&limit=1");
  const r = await req(`/members?community=studentzone&sort=newest&cursor=${encodeURIComponent(byName.body.nextCursor)}`);
  assert.equal(r.status, 400);
});

test("old ?page= is a 400, and a backslash in q is not an escape", async () => {
  assert.equal((await req("/members?page=2")).status, 400);
  assert.equal((await req("/members?q=%5C")).body.items.length, 0);
  assert.deepEqual(names(await req("/members?q=Amal%5C")), ["Amal Filter"]);
});

test("signed-out callers get the same directory", async () => {
  const r = await req("/members?q=Amal");
  assert.equal(r.status, 200);
  assert.deepEqual(names(r), ["Amal Filter"]);
});

test("members blocked either way are hidden for the signed-in caller", async () => {
  const s = await signupLogin(
    (route, method, body) =>
      fetch(base + "/api/v1" + route, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({
        status: r.status,
        body: await r.json().catch(() => ({})),
        cookie: r.headers.get("set-cookie")?.split(";")[0],
      })),
    { name: "Viewer", email: "viewer-dirf@example.test", password: "abcdef1234", persona: "launchpad" },
  );
  const me = await User.findOne({ where: { email: "viewer-dirf@example.test" } });
  const amal = await User.findOne({ where: { name: "Amal Filter" } });
  const bassem = await User.findOne({ where: { name: "Bassem Filter" } });
  await Block.create({ UserId: me.id, BlockedUserId: amal.id });
  await Block.create({ UserId: bassem.id, BlockedUserId: me.id });
  assert.deepEqual(names(await req("/members?q=Filter&sort=name", s.cookie)), ["Carla Filter"]);
});
