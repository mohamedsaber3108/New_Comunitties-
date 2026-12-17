// Pinned posts (item 14): permission, limit of 3, ordering, unpin, paging.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-pin-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Post, Community, AuditLog } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base, memberCookie, modCookie, author;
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
let community, posts;

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  memberCookie = await signup("pm@example.test");
  modCookie = await signup("pmod@example.test");
  await signup("pauthor@example.test");
  await User.update({ role: "moderator" }, { where: { email: "pmod@example.test" } });
  author = await User.findOne({ where: { email: "pauthor@example.test" } });
  community = await Community.findOne();
  // Oldest first, so posts[5] is the newest.
  posts = [];
  for (let i = 0; i < 6; i++) {
    posts.push(
      await Post.create({
        UserId: author.id,
        CommunityId: community.id,
        body: "post number " + i,
        createdAt: new Date(Date.now() - (10 - i) * 60_000),
      }),
    );
  }
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
});

const feed = (qs = "") => req(`/posts?community=${community.slug}${qs}`);

test("a member cannot pin or unpin; a guest is refused", async () => {
  assert.equal((await req(`/posts/${posts[0].id}/pin`, "POST", null, memberCookie)).status, 403);
  assert.equal((await req(`/posts/${posts[0].id}/pin`, "DELETE", null, memberCookie)).status, 403);
  assert.equal((await req(`/posts/${posts[0].id}/pin`, "POST")).status, 401);
  assert.equal((await Post.findByPk(posts[0].id)).pinnedAt, null);
});

test("a moderator pins, ordering puts pinned first, audit row written", async () => {
  assert.equal((await req(`/posts/${posts[0].id}/pin`, "POST", null, modCookie)).status, 200);
  const r = await feed();
  assert.equal(r.body.items[0].id, posts[0].id);
  assert.equal(r.body.items[0].pinned, true);
  assert.equal(r.body.items[1].id, posts[5].id);
  assert.equal(r.body.items[1].pinned, false);
  const row = await AuditLog.findOne({ where: { action: "pin_post", subjectId: posts[0].id } });
  assert.ok(row);
  assert.ok((await Post.findByPk(posts[0].id)).pinnedBy);
  // Pinning again is a no-op.
  assert.equal((await req(`/posts/${posts[0].id}/pin`, "POST", null, modCookie)).status, 200);
});

test("at most 3 pinned per community", async () => {
  assert.equal((await req(`/posts/${posts[1].id}/pin`, "POST", null, modCookie)).status, 200);
  assert.equal((await req(`/posts/${posts[2].id}/pin`, "POST", null, modCookie)).status, 200);
  const r = await req(`/posts/${posts[3].id}/pin`, "POST", null, modCookie);
  assert.equal(r.status, 409);
  assert.equal(r.body.error, "pin_limit_reached");
  assert.equal((await Post.findByPk(posts[3].id)).pinnedAt, null);
});

test("pagination: pinned only on page one, no duplicates", async () => {
  const seen = [];
  let before_ = "";
  let pages = 0;
  for (;;) {
    const r = await feed(`&limit=2${before_}`);
    assert.equal(r.status, 200);
    const ids = r.body.items.map((i) => i.id);
    if (pages > 0) assert.ok(r.body.items.every((i) => !i.pinned));
    seen.push(...ids);
    pages++;
    if (!r.body.hasMore) break;
    before_ = "&before=" + encodeURIComponent(r.body.nextBefore);
    assert.ok(pages < 10);
  }
  assert.equal(new Set(seen).size, seen.length);
  assert.equal(seen.length, 6);
  assert.deepEqual(new Set(seen.slice(0, 3)), new Set([posts[0].id, posts[1].id, posts[2].id]));
});

test("unpin frees a slot and removes the badge", async () => {
  assert.equal((await req(`/posts/${posts[0].id}/pin`, "DELETE", null, modCookie)).status, 200);
  const p = await Post.findByPk(posts[0].id);
  assert.equal(p.pinnedAt, null);
  assert.equal(p.pinnedBy, null);
  assert.ok(await AuditLog.findOne({ where: { action: "unpin_post", subjectId: posts[0].id } }));
  assert.equal((await req(`/posts/${posts[3].id}/pin`, "POST", null, modCookie)).status, 200);
  const r = await feed();
  assert.equal(r.body.items.filter((i) => i.pinned).length, 3);
  assert.equal(r.body.items.find((i) => i.id === posts[0].id).pinned, false);
  assert.equal((await req(`/posts/nope/pin`, "POST", null, modCookie)).status, 404);
});
