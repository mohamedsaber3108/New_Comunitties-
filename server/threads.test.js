// Threaded comments, comment reactions, rich bodies and drafts (features 2, 7, 4; migration 0030).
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-threads-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Notification, NotificationPreference, Comment, CommentReaction, Draft, Post } = await import("./db.js");
const { default: app } = await import("./index.js");
const { config } = await import("./config.js");
const { threadView, encodeCursor, decodeCursor } = await import("./routes/engagement.js");

let server, base;
const u = {};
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
  for (const [key, name, username] of [
    ["author", "Author", "author1"],
    ["ann", "Ann", "ann1"],
    ["bob", "Bob", "bob1"],
    ["cat", "Cat", "cat1"],
    ["mod", "Mod", "mod1"],
  ]) {
    const email = `${key}@example.test`;
    const s = await signupLogin(req, { name, email, password: "abcdef1234", persona: "launchpad" });
    assert.equal(s.status, 200, key);
    await User.update({ username, ...(key === "mod" ? { role: "moderator" } : {}) }, { where: { email } });
    u[key] = { cookie: s.cookie, row: await User.findOne({ where: { email } }) };
    await req("/communities/launchpad/join", "POST", null, s.cookie);
  }
});
after(async () => {
  server?.close();
  await sequelize.close();
  await dropTestDb();
});

const newPost = async (body = "A post to discuss") => (await req("/posts", "POST", { community: "launchpad", body }, u.author.cookie)).body.id;
const say = async (postId, who, body, parentCommentId) => {
  const r = await req(`/posts/${postId}/comments`, "POST", { body, ...(parentCommentId ? { parentCommentId } : {}) }, u[who].cookie);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
};
const page = (postId, qs = "", who = "ann") => req(`/posts/${postId}/comments${qs}`, "GET", undefined, u[who].cookie);
const notes = (who) => Notification.findAll({ where: { UserId: u[who].row.id, kind: "comment" } });

test("migration 0030 is additive and idempotent; old comments are top-level", async () => {
  const mig = await import("./migrations/0030_engagement.js");
  const { Sequelize } = await import("sequelize");
  const qi = sequelize.getQueryInterface();
  await mig.up(qi, Sequelize, null);
  await mig.up(qi, Sequelize, null);
  assert.equal(mig.name, "0030_engagement");
  const cols = await qi.describeTable("Comments");
  assert.ok(cols.parentCommentId && cols.depth && cols.bodyRich);
  assert.ok((await qi.describeTable("Posts")).bodyRich);
  assert.ok(await qi.describeTable("CommentReactions"));
  assert.ok(await qi.describeTable("Drafts"));
  const id = await newPost();
  const legacy = await Comment.findByPk((await Comment.create({ body: "legacy", PostId: id, UserId: u.ann.row.id })).id);
  assert.equal(legacy.parentCommentId, null);
  assert.equal(legacy.depth, 1);
});

test("replies nest to depth 3; deeper replies attach to depth 3 and the answered member is notified", async () => {
  const id = await newPost();
  const a = await say(id, "ann", "top");
  const b = await say(id, "bob", "reply 1", a.id);
  assert.equal(b.depth, 2);
  assert.equal(b.parentCommentId, a.id);
  const c = await say(id, "cat", "reply 2", b.id);
  assert.equal(c.depth, 3);
  const d = await say(id, "ann", "reply 3 to depth 3", c.id);
  assert.equal(d.depth, 3);
  assert.equal(d.parentCommentId, b.id, "attached to the depth-2 parent");
  assert.equal((await notes("cat")).filter((n) => n.text.includes("replied")).length, 1, "cat is who ann answered");
  const root = (await page(id)).body;
  assert.deepEqual(root.items.map((x) => x.id), [a.id]);
  assert.equal(root.items[0].replyCount, 3);
  const lvl2 = (await page(id, `?parent=${a.id}`)).body;
  assert.equal(lvl2.items[0].replyCount, 2);
  assert.equal((await page(id, `?parent=${b.id}`)).body.items.length, 2);
  assert.equal(root.count, 4);
  assert.equal((await req(`/posts/${id}`)).body.item.commentsCount, 4);
});

test("a reply needs a visible parent on the same post", async () => {
  const id = await newPost();
  const other = await newPost("another post");
  const a = await say(other, "ann", "elsewhere");
  const r = await req(`/posts/${id}/comments`, "POST", { body: "x", parentCommentId: a.id }, u.bob.cookie);
  assert.equal(r.status, 404);
  assert.equal((await req(`/posts/${id}/comments`, "POST", { body: "x", parentCommentId: "not-a-uuid" }, u.bob.cookie)).status, 400);
});

test("reply notification: parent author once, no self alert, no double alert for the post author", async () => {
  const id = await newPost();
  const before = (await notes("author")).length;
  const a = await say(id, "author", "my own comment");
  assert.equal((await notes("author")).length, before, "own comment: nothing");
  await say(id, "ann", "answering the author comment", a.id);
  const got = (await notes("author")).slice(before);
  assert.equal(got.length, 1, "post author who is also the parent author gets exactly one alert");
  assert.match(got[0].text, /replied to your comment/);
  const mine = await say(id, "ann", "ann top");
  const n0 = (await notes("ann")).length;
  await say(id, "ann", "reply to myself", mine.id);
  assert.equal((await notes("ann")).length, n0, "no alert for answering yourself");
  const n1 = (await Notification.findAll({ where: { UserId: u.ann.row.id, kind: "mention" } })).length;
  await say(id, "bob", "hey @ann1 you", mine.id);
  assert.equal((await notes("ann")).length, n0 + 1);
  assert.equal((await Notification.findAll({ where: { UserId: u.ann.row.id, kind: "mention" } })).length, n1, "reply alert plus a mention is not a second alert");
});

test("blocks and notification preferences are respected", async () => {
  const id = await newPost();
  const a = await say(id, "cat", "cat top");
  await NotificationPreference.upsert({ UserId: u.cat.row.id, inApp: false, email: false, digest: "off", kinds: "[]" });
  const n0 = (await notes("cat")).length;
  await say(id, "bob", "quiet reply", a.id);
  assert.equal((await notes("cat")).length, n0, "in-app alerts are off");
  await NotificationPreference.upsert({ UserId: u.cat.row.id, inApp: true, email: false, digest: "off", kinds: JSON.stringify(["mention"]) });
  await say(id, "bob", "filtered reply", a.id);
  assert.equal((await notes("cat")).length, n0, "kind allow-list without comment");
  assert.equal((await req(`/members/${u.cat.row.id}/block`, "PUT", null, u.bob.cookie)).status, 200);
  const r = await req(`/posts/${id}/comments`, "POST", { body: "blocked", parentCommentId: a.id }, u.bob.cookie);
  assert.equal(r.status, 404, "cannot reply to a member you blocked");
  await req(`/members/${u.cat.row.id}/block`, "DELETE", null, u.bob.cookie);
});

test("hiding a comment hides its replies from view but keeps them; counts follow", async () => {
  const id = await newPost();
  const a = await say(id, "ann", "parent");
  const b = await say(id, "bob", "child", a.id);
  await say(id, "cat", "grandchild", b.id);
  const other = await say(id, "cat", "unrelated top");
  assert.equal((await req(`/posts/${id}`)).body.item.commentsCount, 4);
  await Comment.update({ status: "hidden" }, { where: { id: a.id } });
  const view = (await page(id)).body;
  assert.deepEqual(view.items.map((x) => x.id), [other.id]);
  assert.equal((await page(id, `?parent=${a.id}`)).status, 404, "a hidden thread is not browsable");
  assert.equal(view.count, 1);
  assert.equal((await req(`/posts/${id}`)).body.item.commentsCount, 1);
  const flat = (await req(`/posts/${id}`)).body.item.comments;
  assert.deepEqual(flat.map((x) => x.id), [other.id]);
  assert.equal(await Comment.count({ where: { PostId: id } }), 4, "nothing was removed");
  const list = (await req("/posts?limit=50")).body.items.find((x) => x.id === id);
  assert.equal(list.commentsCount, 1);
  await Comment.update({ status: "published" }, { where: { id: a.id } });
  assert.equal((await page(id)).body.count, 4);
  assert.equal((await page(id)).body.items.find((x) => x.id === a.id).replyCount, 2);
});

test("deleting keeps the thread: a placeholder while replies exist, nothing when there are none", async () => {
  const id = await newPost();
  const a = await say(id, "ann", "will be deleted");
  const b = await say(id, "bob", "stays", a.id);
  const lonely = await say(id, "cat", "alone");
  assert.equal((await req(`/posts/${id}/comments/${a.id}`, "DELETE", null, u.bob.cookie)).status, 403, "not yours");
  assert.equal((await req(`/posts/${id}/comments/${a.id}`, "DELETE", null, u.ann.cookie)).status, 200);
  assert.equal((await req(`/posts/${id}/comments/${lonely.id}`, "DELETE", null, u.mod.cookie)).status, 200, "a moderator may");
  const root = (await page(id)).body;
  assert.deepEqual(root.items.map((x) => x.id), [a.id]);
  const ph = root.items[0];
  assert.equal(ph.deleted, true);
  assert.equal(ph.body, "");
  assert.equal(ph.author, null);
  assert.equal(ph.replyCount, 1);
  assert.deepEqual((await page(id, `?parent=${a.id}`)).body.items.map((x) => x.id), [b.id]);
  assert.equal(root.count, 1);
  assert.equal((await req(`/posts/${id}`)).body.item.commentsCount, 1);
  assert.equal((await req(`/posts/${id}/comments/${a.id}`, "DELETE", null, u.ann.cookie)).status, 404, "already deleted");
  assert.equal((await req(`/posts/${id}/comments`, "POST", { body: "x", parentCommentId: a.id }, u.bob.cookie)).status, 404, "no replies to a deleted comment");
  await Comment.update({ status: "deleted" }, { where: { id: b.id } });
  assert.equal((await page(id)).body.items.length, 0, "a deleted comment with only deleted replies disappears");
});

test("pagination is cursor based and stable while comments are added or removed", async () => {
  const id = await newPost();
  const made = [];
  for (let i = 0; i < 5; i++) made.push(await say(id, "ann", `c${i}`));
  const first = (await page(id, "?limit=2")).body;
  assert.equal(first.items.length, 2);
  assert.equal(first.hasMore, true);
  assert.equal(first.total, 5);
  // New comment and a removal of an already-seen one between pages.
  await say(id, "bob", "late");
  await req(`/posts/${id}/comments/${made[0].id}`, "DELETE", null, u.ann.cookie);
  const second = (await page(id, `?limit=2&after=${encodeURIComponent(first.nextAfter)}`)).body;
  assert.deepEqual(second.items.map((x) => x.id), [made[2].id, made[3].id]);
  const third = (await page(id, `?limit=2&after=${encodeURIComponent(second.nextAfter)}`)).body;
  assert.equal(third.items.length, 2);
  assert.equal(third.hasMore, false);
  assert.equal(third.nextAfter, null);
  assert.equal((await page(id, "?after=garbage")).status, 400);
  const row = { id: made[1].id, createdAt: new Date("2026-01-02T03:04:05.678Z") };
  assert.deepEqual(decodeCursor(encodeCursor(row)), { t: row.createdAt.getTime(), id: row.id });
});

test("threadView handles orphans, cycles and deep chains without looping", () => {
  const rows = [
    { id: "a", parentCommentId: "b", status: "published" },
    { id: "b", parentCommentId: "a", status: "published" },
    { id: "c", parentCommentId: "gone", status: "published" },
  ];
  const v = threadView(rows);
  assert.equal(v.live.size, 3);
});

test("comment reactions: like, unlike, counts, no double like, hidden comments cannot be liked", async () => {
  const id = await newPost();
  const a = await say(id, "ann", "likeable");
  assert.equal((await req(`/comments/${a.id}/reaction`, "PUT", null)).status, 401);
  const l1 = await req(`/comments/${a.id}/reaction`, "PUT", null, u.bob.cookie);
  assert.equal(l1.body.liked, true);
  await req(`/comments/${a.id}/reaction`, "PUT", null, u.bob.cookie);
  const l2 = await req(`/comments/${a.id}/reaction`, "PUT", null, u.cat.cookie);
  assert.equal(l2.body.reactionsCount, 2);
  assert.equal(await CommentReaction.count({ where: { CommentId: a.id } }), 2);
  const mine = (await page(id, "", "bob")).body.items[0];
  assert.equal(mine.liked, true);
  assert.equal(mine.reactionsCount, 2);
  assert.equal((await page(id, "", "ann")).body.items[0].liked, false);
  assert.equal((await req(`/comments/${a.id}/reaction`, "DELETE", null, u.bob.cookie)).body.reactionsCount, 1);
  await Comment.update({ status: "hidden" }, { where: { id: a.id } });
  assert.equal((await req(`/comments/${a.id}/reaction`, "PUT", null, u.ann.cookie)).status, 404);
  assert.equal((await req(`/comments/nope/reaction`, "PUT", null, u.ann.cookie)).status, 404);
});

test("the old flat list is still served: ids, bodies, authors, parentCommentId null for top level", async () => {
  const id = await newPost();
  const a = await say(id, "ann", "first");
  await say(id, "bob", "second", a.id);
  const item = (await req(`/posts/${id}`)).body.item;
  assert.equal(item.comments.length, 2);
  const [x, y] = item.comments;
  assert.deepEqual([x.body, x.author.username, x.parentCommentId], ["first", "ann1", null]);
  assert.equal(y.parentCommentId, a.id);
  assert.ok(x.createdAt && x.id);
});

test("rich bodies: sanitized on the server, plain-text projection stored, XSS never stored", async () => {
  const rich = {
    v: 1,
    blocks: [
      { type: "p", dir: "rtl", content: [{ text: "مرحبا ", marks: ["bold"] }, { text: "link", href: "javascript:alert(1)" }, { text: " ok", href: "https://example.com/x" }] },
      { type: "p", onclick: "x()", content: [{ text: "<img src=x onerror=alert(1)>" }] },
      { type: "html", html: "<script>alert(1)</script>" },
    ],
  };
  const r = await req("/posts", "POST", { community: "launchpad", bodyRich: rich }, u.author.cookie);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const row = await Post.findByPk(r.body.id);
  assert.equal(row.body, "مرحبا link ok\n<img src=x onerror=alert(1)>");
  assert.ok(!row.bodyRich.includes("javascript:"));
  assert.ok(!row.bodyRich.includes("onclick"));
  assert.ok(!row.bodyRich.includes("<script>"));
  const got = (await req(`/posts/${r.body.id}`)).body.item;
  assert.equal(got.bodyRich.blocks.length, 2);
  assert.equal(got.bodyRich.blocks[0].content[2].href, "https://example.com/x");
  assert.equal(got.bodyRich.blocks[0].content[1].href, undefined);
  assert.equal((await req("/posts", "POST", { community: "launchpad", bodyRich: { v: 9, blocks: [] } }, u.author.cookie)).status, 400);
  assert.equal((await req("/posts", "POST", { community: "launchpad", bodyRich: { v: 1, blocks: [] } }, u.author.cookie)).status, 400, "empty rich body");
  // Old plain-text posts still return bodyRich: null and their text.
  const plain = (await req(`/posts/${await newPost("just text")}`)).body.item;
  assert.equal(plain.bodyRich, null);
  assert.equal(plain.body, "just text");
  // A rich comment, and a rich reply notifies through its text projection.
  const id = await newPost();
  const c = await req(`/posts/${id}/comments`, "POST", { bodyRich: { v: 1, blocks: [{ type: "p", content: [{ text: "hi @ann1", marks: ["italic"] }] }] } }, u.bob.cookie);
  assert.equal(c.status, 201);
  assert.equal((await Notification.findAll({ where: { UserId: u.ann.row.id, kind: "mention" } })).length >= 1, true);
  const flat = (await req(`/posts/${id}`)).body.item.comments[0];
  assert.equal(flat.body, "hi @ann1");
  assert.equal(flat.bodyRich.blocks[0].content[0].marks[0], "italic");
  // Editing with plain text clears the rich body.
  await req(`/posts/${r.body.id}`, "PATCH", { body: "now plain" }, u.author.cookie);
  assert.equal((await Post.findByPk(r.body.id)).bodyRich, null);
});

test("drafts: save, read back, replace, discard, validate context, cap", async () => {
  const ctx = "post:launchpad";
  assert.equal((await req(`/drafts?context=${ctx}`)).status, 401);
  assert.equal((await req(`/drafts?context=${ctx}`, "GET", undefined, u.ann.cookie)).body.draft, null);
  assert.equal((await req("/drafts", "PUT", { context: ctx, body: JSON.stringify({ text: "half written" }) }, u.ann.cookie)).body.saved, true);
  assert.equal(JSON.parse((await req(`/drafts?context=${ctx}`, "GET", undefined, u.ann.cookie)).body.draft.body).text, "half written");
  await req("/drafts", "PUT", { context: ctx, body: JSON.stringify({ text: "v2" }) }, u.ann.cookie);
  assert.equal(await Draft.count({ where: { UserId: u.ann.row.id, context: ctx } }), 1);
  assert.equal((await req(`/drafts?context=${ctx}`, "GET", undefined, u.bob.cookie)).body.draft, null, "drafts are private");
  assert.equal((await req("/drafts", "PUT", { context: "../../etc", body: "x" }, u.ann.cookie)).status, 400);
  assert.equal((await req("/drafts?context=bad%20ctx", "GET", undefined, u.ann.cookie)).status, 400);
  assert.equal((await req(`/drafts?context=${ctx}`, "DELETE", null, u.ann.cookie)).body.ok, true);
  assert.equal((await req(`/drafts?context=${ctx}`, "GET", undefined, u.ann.cookie)).body.draft, null);
  await req("/drafts", "PUT", { context: ctx, body: "" }, u.ann.cookie);
  for (let i = 0; i < 35; i++) await req("/drafts", "PUT", { context: `post:s${i}`, body: "{}x" }, u.cat.cookie);
  assert.ok((await Draft.count({ where: { UserId: u.cat.row.id } })) <= 30);
});
