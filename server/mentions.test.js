// @mentions: parsing (pure) and delivery rules (through the real API).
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-mention-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Notification, NotificationPreference, Post, Block, Membership } = await import("./db.js");
const { default: app } = await import("./index.js");
const { config } = await import("./config.js");
const { extractMentions, notifyMentions, MENTION_PATTERN, MAX_MENTIONS } = await import("./mentions.js");
const { mentionParts, MENTION_SOURCE } = await import("../src/mentions.js");

test("parses Latin and Arabic handles", () => {
  assert.deepEqual(extractMentions("hi @sara and @سارة_علي!"), ["sara", "سارة_علي"]);
  assert.deepEqual(extractMentions("@sara.k, @omar-2; (@lina)"), ["sara.k", "omar-2", "lina"]);
});

test("does not match emails, urls or glued text; trims trailing punctuation", () => {
  assert.deepEqual(extractMentions("mail me: sara@example.com"), []);
  assert.deepEqual(extractMentions("see https://x.test/@sara and a@@b and +@c"), []);
  assert.deepEqual(extractMentions("thanks @sara."), ["sara"]);
  assert.deepEqual(extractMentions("@ alone and @! nothing"), []);
});

test("dedupes ignoring case and caps at five", () => {
  assert.deepEqual(extractMentions("@Sara @sara @a1 @b2"), ["Sara", "a1", "b2"]);
  const many = extractMentions("@a1 @a2 @a3 @a4 @a5 @a6 @a7");
  assert.equal(many.length, MAX_MENTIONS);
  assert.equal(many.at(-1), "a5");
});

test("client and server patterns agree", () => {
  assert.equal(MENTION_SOURCE, MENTION_PATTERN);
  const text = "x @سارة, mail a@b.com and @sara.";
  const fromClient = mentionParts(text).filter((p) => p.mention).map((p) => p.mention);
  assert.deepEqual(fromClient, extractMentions(text, 99));
  assert.equal(mentionParts(text).map((p) => p.text).join(""), text);
});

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
const mentions = (u) => Notification.findAll({ where: { UserId: u.id, kind: "mention" } });

before(async () => {
  await initDb();
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  config.appOrigin = base;
  c.u = {};
  for (const [key, name, username] of [
    ["writer", "Writer", "writer1"],
    ["sara", "Sara", "sara"],
    ["arabic", "Samar", "سمر"],
    ["blocker", "Blocker", "blocker"],
    ["quiet", "Quiet", "quiet"],
    ["outsider", "Outsider", "outsider"],
  ]) {
    const email = `${key}@example.test`;
    const s = await signupLogin(req, { name, email, password: "abcdef1234", persona: "launchpad" });
    assert.equal(s.status, 200, key);
    await User.update({ username }, { where: { email } });
    c.u[key] = { cookie: s.cookie, row: await User.findOne({ where: { email } }) };
    if (key !== "outsider") await req("/communities/launchpad/join", "POST", null, s.cookie);
  }
});
after(async () => {
  server?.close();
  await sequelize.close();
  await dropTestDb();
});

const post = (body) => req("/posts", "POST", { community: "launchpad", body }, c.u.writer.cookie);

test("a post notifies each mentioned member once, with a deep link", async () => {
  const r = await post("Hello @sara and @سمر and @sara again");
  assert.equal(r.status, 201);
  const [n] = await mentions(c.u.sara.row);
  assert.equal((await mentions(c.u.sara.row)).length, 1);
  assert.equal(n.href, `/posts/${r.body.id}`);
  assert.equal((await mentions(c.u.arabic.row)).length, 1);
});

test("self mentions and unknown handles do nothing", async () => {
  await post("note to @writer1 and @nobody_here");
  assert.equal((await mentions(c.u.writer.row)).length, 0);
});

test("a block in either direction suppresses the notification", async () => {
  assert.equal((await req(`/members/${c.u.writer.row.id}/block`, "PUT", null, c.u.blocker.cookie)).status, 200);
  await post("hey @blocker");
  assert.equal((await mentions(c.u.blocker.row)).length, 0);
});

test("a member who opted out of in-app notifications gets none", async () => {
  await NotificationPreference.upsert({ UserId: c.u.quiet.row.id, inApp: false, email: false, digest: "off", kinds: "[]" });
  await post("ping @quiet");
  assert.equal((await mentions(c.u.quiet.row)).length, 0);
});

test("a post held for review notifies nobody", async () => {
  const before = (await mentions(c.u.sara.row)).length;
  const held = await Post.create({ UserId: c.u.writer.row.id, CommunityId: (await Post.findOne()).CommunityId, body: "x", status: "hidden" });
  const ids = await notifyMentions({
    models: { User, Block, Membership },
    notify: async () => assert.fail("must not notify"),
    actor: c.u.writer.row,
    post: held,
    text: "@sara",
    kindLabel: "post",
  });
  assert.deepEqual(ids, []);
  assert.equal((await mentions(c.u.sara.row)).length, before);
});

test("a member outside the directory and outside the community is not pinged", async () => {
  await post("hello @outsider");
  assert.equal((await mentions(c.u.outsider.row)).length, 0);
});

test("comments notify too, but the post author is not alerted twice", async () => {
  const p = await post("plain post");
  const before = (await mentions(c.u.sara.row)).length;
  const r = await req(`/posts/${p.body.id}/comments`, "POST", { body: "cc @sara @writer1" }, c.u.sara.cookie);
  assert.equal(r.status, 201);
  assert.equal((await mentions(c.u.sara.row)).length, before, "self mention ignored");
  const r2 = await req(`/posts/${p.body.id}/comments`, "POST", { body: "cc @سمر @writer1" }, c.u.sara.cookie);
  assert.equal(r2.status, 201);
  assert.equal((await mentions(c.u.arabic.row)).length, 2);
  assert.equal((await mentions(c.u.writer.row)).length, 0);
});
