// New-member review (NEW_MEMBER_REVIEW_DAYS): a new member's post waits
// hidden in the Reports queue until a moderator publishes it. Off at 0.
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
process.env.NEW_MEMBER_REVIEW_DAYS = "7";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-review-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Post } = await import("./db.js");
const { default: app } = await import("./index.js");
const { config } = await import("./config.js");

let server, base;
const c = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", Origin: base, ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = r.headers.get("set-cookie");
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: setCookie ? setCookie.split(";")[0] : null };
}

before(async () => {
  await initDb();
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  config.appOrigin = base;
  const m = await signupLogin(req, { name: "New Nour", email: "nour@example.test", password: "abcdef1234", persona: "launchpad" });
  c.member = m.cookie;
  const mod = await signupLogin(req, { name: "Mod Maha", email: "maha@example.test", password: "abcdef1234", persona: "launchpad" });
  c.mod = mod.cookie;
  await User.update({ role: "moderator" }, { where: { email: "maha@example.test" } });
  await req("/communities/launchpad/join", "POST", null, c.member);
  await req("/communities/launchpad/join", "POST", null, c.mod);
});
after(async () => {
  server?.close();
  await sequelize.close();
  await dropTestDb();
});

test("a new member's post is held, hidden from the feed, and queued for moderators", async () => {
  const r = await req("/posts", "POST", { community: "launchpad", body: "Hello, first post" }, c.member);
  assert.equal(r.status, 201);
  assert.equal(r.body.pendingReview, true);
  c.postId = r.body.id;
  const feed = await req("/posts?community=launchpad", "GET", null, c.member);
  assert.ok(!feed.body.items.some((p) => p.id === c.postId), "not in the feed");
  const q = await req("/admin/reports", "GET", null, c.mod);
  const item = q.body.items.find((x) => x.PostId === c.postId);
  assert.equal(item.reason, "new_member_review");
  assert.equal(item.postBody, "Hello, first post");
  c.reportId = item.id;
});

test("staff posts are never held", async () => {
  const r = await req("/posts", "POST", { community: "launchpad", body: "Moderator note" }, c.mod);
  assert.equal(r.status, 201);
  assert.equal(r.body.pendingReview, undefined);
});

test("a moderator publishes it; members cannot", async () => {
  assert.equal((await req(`/admin/reports/${c.reportId}`, "PATCH", { status: "resolved", publish: true }, c.member)).status, 403);
  const ok = await req(`/admin/reports/${c.reportId}`, "PATCH", { status: "resolved", publish: true }, c.mod);
  assert.equal(ok.status, 200);
  assert.equal((await Post.findByPk(c.postId)).status, "published");
  const feed = await req("/posts?community=launchpad", "GET", null, c.member);
  assert.ok(feed.body.items.some((p) => p.id === c.postId), "now in the feed");
});

test("with the window over, posts publish at once", async () => {
  await User.update({ createdAt: new Date(Date.now() - 8 * 86400_000) }, { where: { email: "nour@example.test" }, silent: true });
  const r = await req("/posts", "POST", { community: "launchpad", body: "Second post" }, c.member);
  assert.equal(r.status, 201);
  assert.equal(r.body.pendingReview, undefined);
});
