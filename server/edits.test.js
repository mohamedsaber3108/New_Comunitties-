// Editing: a comment can be edited by its author only, and edited posts and
// comments say so (editedAt).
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
process.env.SQLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "usam-edits-")), "db.sqlite");
const { initDb, sequelize, ContentRule } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base, mona, omar, postId, commentId;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
const join = async (email, name) => {
  const m = await signupLogin(req, { name, email, password: "abcdef1234", persona: "launchpad" });
  await req("/communities/launchpad/join", "POST", {}, m.cookie);
  return m;
};
const comment = async (cookie) => (await req(`/posts/${postId}/comments`, "GET", null, cookie)).body.items.find((c) => c.id === commentId);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  mona = await join("mona@example.test", "Mona");
  omar = await join("omar@example.test", "Omar");
  postId = (await req("/posts", "POST", { community: "launchpad", body: "My first idea" }, mona.cookie)).body.id;
  commentId = (await req(`/posts/${postId}/comments`, "POST", { body: "Nice idea" }, omar.cookie)).body.id;
  assert.ok(postId && commentId);
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
});

test("a post says it was edited, only after a real change", async () => {
  const get = async () => (await req(`/posts/${postId}`, "GET", null, mona.cookie)).body.item;
  assert.equal((await get()).editedAt, null);
  await req(`/posts/${postId}`, "PATCH", { body: "My first idea" }, mona.cookie);
  assert.equal((await get()).editedAt, null);
  await req(`/posts/${postId}`, "PATCH", { body: "My better idea" }, mona.cookie);
  assert.ok((await get()).editedAt);
});

test("only the author edits a comment, and it is marked", async () => {
  const url = `/posts/${postId}/comments/${commentId}`;
  assert.equal((await comment(omar.cookie)).editedAt, null);
  assert.equal((await req(url, "PATCH", { body: "Hacked" }, mona.cookie)).status, 403);
  assert.equal((await req(url, "PATCH", { body: "  " }, omar.cookie)).status, 400);
  assert.equal((await req(url, "PATCH", { body: "Line one\nLine two" }, omar.cookie)).status, 200);
  const c = await comment(omar.cookie);
  assert.equal(c.body, "Line one\nLine two");
  assert.ok(c.editedAt);
});

test("an edit that matches a hold rule goes to review", async () => {
  await ContentRule.create({ kind: "word", pattern: "spamword", action: "hold", language: "any" });
  const r = await req(`/posts/${postId}/comments/${commentId}`, "PATCH", { body: "buy spamword now" }, omar.cookie);
  assert.equal(r.body.pendingReview, true);
  assert.equal(await comment(mona.cookie), undefined);
});
