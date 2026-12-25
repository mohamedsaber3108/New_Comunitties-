// Messaging (spec section 10, features 22-24; migration 0029): message requests and dmPolicy,
// decline cooldown, rate limits, read receipts privacy, typing, SSE replay and de-duplication,
// content rules on the first message, blocked users, IDOR, DM images (access control) and the
// migration. Two-browser behaviour is covered by e2e/messaging-live.spec.js.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-msg-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");
process.env.MEDIA_ROOT = path.join(temp, "media");
process.env.STORAGE_LOCAL_DIR = path.join(temp, "media");

const db = await import("./db.js");
const { initDb, sequelize, User, Message, Conversation, Follow, Session, ModerationAction, ContentRule, AuditLog, MessageImage, MessageReport, Notification } = db;
const { default: app } = await import("./index.js");
const { messagingReplay, resetTypingLimiter, visibleConversationIds, TYPING_TTL_MS } = await import("./routes/messaging.js");
const { makePng, makeJpegWithExif, dataUrl } = await import("./test-images.js");
const { default: storage } = await import("./storage.js");
const live = await import("../src/pages/messages-live.js");
const { Op } = await import("sequelize");

let server, base, port;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0], headers: r.headers };
}
async function raw(route, cookie) {
  const r = await fetch(base + route, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: r.status, type: r.headers.get("content-type"), buf: Buffer.from(await r.arrayBuffer()), headers: r.headers };
}
let n = 0;
async function member(tag, patch = {}) {
  const email = `${tag}${++n}@example.test`;
  const r = await signupLogin(req, { name: "Msg " + tag, email, password: "abcdef1234", persona: "launchpad" });
  await User.update({ emailVerified: true }, { where: { email } });
  await req("/me", "PATCH", { messagesEnabled: true, discoverable: true, ...patch }, r.cookie);
  await req("/communities/launchpad/join", "POST", undefined, r.cookie);
  const user = await User.findOne({ where: { email } });
  return { cookie: r.cookie, user, id: user.id, username: user.username };
}
const start = (from, to) => req("/messages/start", "POST", { username: to.username }, from.cookie);
async function say(from, to, body, extra = {}) {
  const s = await start(from, to);
  assert.equal(s.status, 200, "start");
  const m = await req(`/messages/${s.body.id}`, "POST", { body, ...extra }, from.cookie);
  return { convId: s.body.id, ...m };
}
function openStream(cookie, lastEventId) {
  const events = [];
  let resolveReady;
  events.ready = new Promise((r) => (resolveReady = r));
  const reqH = http.get(
    { host: "127.0.0.1", port, path: "/api/v1/stream", headers: { Cookie: cookie, Accept: "text/event-stream", ...(lastEventId ? { "Last-Event-ID": lastEventId } : {}) } },
    (res) => {
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(frame)?.[1];
          const data = /^data: (.+)$/m.exec(frame)?.[1];
          const id = /^id: (.+)$/m.exec(frame)?.[1];
          if (ev) events.push({ event: ev, id, data: data ? JSON.parse(data) : null });
          if (ev === "ready") resolveReady();
        }
      });
    },
  );
  events.close = () => reqH.destroy();
  return events;
}
const waitFor = async (fn, ms = 2500) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};
const quiet = (ms = 150) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  await initDb();
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
});
after(async () => {
  const { closeAllStreams } = await import("./realtime.js");
  closeAllStreams();
  await new Promise((r) => server.close(r));
  await sequelize.close();
  await dropTestDb();
});

test("migration 0029 is additive, idempotent and keeps old conversations in the inbox", async () => {
  const mig = await import("./migrations/0029_messaging.js");
  const { Sequelize } = await import("sequelize");
  const qi = sequelize.getQueryInterface();
  await mig.up(qi, Sequelize, null);
  await mig.up(qi, Sequelize, null);
  assert.equal(mig.name, "0029_messaging");
  const users = await qi.describeTable("Users");
  assert.ok(users.dmPolicy && users.readReceiptsEnabled);
  const convs = await qi.describeTable("Conversations");
  assert.ok(convs.status && convs.initiatorId && convs.requestedAt && convs.declinedAt);
  const msgs = await qi.describeTable("Messages");
  assert.ok(msgs.clientId);
  assert.ok(await qi.describeTable("MessageImages"));
  assert.ok(await qi.describeTable("MessageReports"));
  assert.equal(Conversation.rawAttributes.status.defaultValue, "accepted");
  assert.equal(User.rawAttributes.dmPolicy.defaultValue, "followed-or-requests");
  assert.equal(User.rawAttributes.readReceiptsEnabled.defaultValue, true);
  // A legacy row (no initiator, default status) is visible in the inbox of both members.
  const [x, y] = [await member("legx"), await member("legy")];
  const c = await Conversation.create({ FirstUserId: x.id, SecondUserId: y.id, pairKey: [x.id, y.id].sort().join(":") });
  await Message.create({ ConversationId: c.id, SenderId: x.id, body: "old message" });
  assert.equal(c.status, "accepted");
  assert.ok((await req("/messages", "GET", undefined, y.cookie)).body.items.some((i) => i.id === c.id));
  assert.ok((await req("/messages", "GET", undefined, x.cookie)).body.items.some((i) => i.id === c.id));
  assert.equal((await req(`/messages/${c.id}`, "POST", { body: "reply" }, y.cookie)).status, 201);
});

test("settings: dmPolicy and readReceiptsEnabled are validated and returned on /me", async () => {
  const u = await member("setx");
  assert.equal((await req("/me", "GET", undefined, u.cookie)).body.user.dmPolicy, "followed-or-requests");
  assert.equal((await req("/me", "GET", undefined, u.cookie)).body.user.readReceiptsEnabled, true);
  const ok = await req("/me", "PATCH", { dmPolicy: "nobody", readReceiptsEnabled: false }, u.cookie);
  assert.equal(ok.body.user.dmPolicy, "nobody");
  assert.equal(ok.body.user.readReceiptsEnabled, false);
  const bad = await req("/me", "PATCH", { dmPolicy: "anyone-at-all", readReceiptsEnabled: "yes" }, u.cookie);
  assert.equal(bad.body.user.dmPolicy, "nobody", "an unknown policy is ignored");
  assert.equal(bad.body.user.readReceiptsEnabled, false, "a non-boolean is ignored");
  // Other members never see these private settings on a profile.
  const other = await member("setpeer");
  const prof = await req(`/members/${u.username}`, "GET", undefined, other.cookie);
  assert.ok(!JSON.stringify(prof.body).includes("dmPolicy"));
});

test("a first message from someone the recipient does not follow becomes a request: no badge, no notification, no live message", async () => {
  const [a, b] = [await member("rqa"), await member("rqb")];
  const sb = openStream(b.cookie);
  await sb.ready;
  const sent = await say(a, b, "Hello, can we talk?");
  assert.equal(sent.status, 201);
  const inbox = await req("/messages", "GET", undefined, b.cookie);
  assert.equal(inbox.body.items.length, 0, "not in the main inbox");
  assert.equal(inbox.body.requestCount, 1);
  const reqs = await req("/messages?tab=requests", "GET", undefined, b.cookie);
  assert.equal(reqs.body.items.length, 1);
  assert.equal(reqs.body.items[0].lastMessage.body, "Hello, can we talk?");
  const unread = await req("/me/unread", "GET", undefined, b.cookie);
  assert.equal(unread.body.messages, 0);
  assert.equal(unread.body.requests, 1);
  assert.equal(await Notification.count({ where: { UserId: b.id, kind: "message" } }), 0, "no notification for a request");
  assert.ok(await waitFor(() => sb.some((e) => e.event === "request")));
  assert.ok(!sb.some((e) => e.event === "message"), "no live message event for a request");
  sb.close();
  // One message only until the recipient answers.
  const again = await req(`/messages/${sent.convId}`, "POST", { body: "Hello??" }, a.cookie);
  assert.equal(again.status, 409);
  assert.equal(again.body.error, "request_pending");
  // The recipient can read it but that is not a read receipt.
  const view = await req(`/messages/${sent.convId}`, "GET", undefined, b.cookie);
  assert.equal(view.status, 200);
  assert.equal(view.body.isRequest, true);
  await req(`/messages/${sent.convId}/read`, "PATCH", undefined, b.cookie);
  assert.equal((await Message.findOne({ where: { ConversationId: sent.convId } })).readAt, null);
  // The sender sees it in their own list as a normal conversation.
  const mine = await req("/messages", "GET", undefined, a.cookie);
  assert.equal(mine.body.items[0].id, sent.convId);
});

test("accept moves the request to the inbox and later messages flow live with a badge", async () => {
  const [a, b] = [await member("aca"), await member("acb")];
  const first = await say(a, b, "Request body");
  const sb = openStream(b.cookie);
  await sb.ready;
  assert.equal((await req(`/messages/${first.convId}/accept`, "POST", undefined, a.cookie)).status, 409, "the sender cannot accept their own request");
  const acc = await req(`/messages/${first.convId}/accept`, "POST", undefined, b.cookie);
  assert.equal(acc.body.status, "accepted");
  assert.equal((await req(`/messages/${first.convId}/accept`, "POST", undefined, b.cookie)).status, 409, "not a request any more");
  const inbox = await req("/messages", "GET", undefined, b.cookie);
  assert.equal(inbox.body.items[0].id, first.convId);
  assert.equal(inbox.body.items[0].unread, 1);
  assert.equal(inbox.body.requestCount, 0);
  const next = await req(`/messages/${first.convId}`, "POST", { body: "Thanks!" }, a.cookie);
  assert.equal(next.status, 201);
  assert.ok(await waitFor(() => sb.some((e) => e.event === "message" && e.data.messageId === next.body.id)));
  assert.equal((await req("/me/unread", "GET", undefined, b.cookie)).body.messages, 2);
  sb.close();
});

test("a reply from the recipient accepts the request", async () => {
  const [a, b] = [await member("rpa"), await member("rpb")];
  const first = await say(a, b, "Hi there");
  const reply = await req(`/messages/${first.convId}`, "POST", { body: "Hi!" }, b.cookie);
  assert.equal(reply.status, 201);
  assert.equal((await Conversation.findByPk(first.convId)).status, "accepted");
  assert.equal((await req("/messages", "GET", undefined, b.cookie)).body.requestCount, 0);
});

test("decline is silent: the sender sees nothing, later messages are never delivered, a cooldown applies, then a new request is possible", async () => {
  const [a, b] = [await member("dca"), await member("dcb")];
  const first = await say(a, b, "Hello");
  const dec = await req(`/messages/${first.convId}/decline`, "POST", undefined, b.cookie);
  assert.equal(dec.body.status, "declined");
  assert.equal((await req("/messages?tab=requests", "GET", undefined, b.cookie)).body.items.length, 0);
  assert.equal((await req(`/messages/${first.convId}`, "GET", undefined, b.cookie)).status, 404, "the recipient no longer sees it");
  // The sender: still sees a normal conversation and can "send" (stored, never delivered).
  const mine = await req("/messages", "GET", undefined, a.cookie);
  assert.equal(mine.body.items[0].status, "accepted", "no hint of the decline");
  const sb = openStream(b.cookie);
  await sb.ready;
  const again = await req(`/messages/${first.convId}`, "POST", { body: "Please read" }, a.cookie);
  assert.equal(again.status, 201);
  await quiet();
  assert.equal(sb.filter((e) => e.event !== "ready").length, 0, "nothing reaches the recipient");
  sb.close();
  assert.equal((await req("/messages?tab=requests", "GET", undefined, b.cookie)).body.items.length, 0);
  assert.equal((await Conversation.findByPk(first.convId)).status, "declined");
  // After the cooldown a new request is possible.
  await Conversation.update({ declinedAt: new Date(Date.now() - 8 * 86400_000) }, { where: { id: first.convId } });
  const later = await req(`/messages/${first.convId}`, "POST", { body: "A fresh start" }, a.cookie);
  assert.equal(later.status, 201);
  assert.equal((await Conversation.findByPk(first.convId)).status, "request");
  assert.equal((await req("/messages?tab=requests", "GET", undefined, b.cookie)).body.items.length, 1);
});

test("dmPolicy: everyone goes to the inbox, nobody refuses, followed members skip the request step", async () => {
  const sender = await member("pol");
  const every = await member("poleve", { dmPolicy: "everyone" });
  const nobody = await member("polno", { dmPolicy: "nobody" });
  const follower = await member("polfol");
  const s1 = await say(sender, every, "Hello open inbox");
  assert.equal(s1.status, 201);
  assert.equal((await Conversation.findByPk(s1.convId)).status, "accepted");
  assert.equal((await req("/messages", "GET", undefined, every.cookie)).body.items.length, 1);
  assert.equal((await start(sender, nobody)).status, 403);
  assert.equal((await start(sender, nobody)).body.error, "messaging_unavailable");
  await Follow.create({ FollowerId: follower.id, FollowingId: sender.id });
  const s2 = await say(sender, follower, "You follow me");
  assert.equal((await Conversation.findByPk(s2.convId)).status, "accepted");
  // Switching to "nobody" afterwards stops further messages from the other side too.
  await req("/me", "PATCH", { dmPolicy: "nobody" }, every.cookie);
  assert.equal((await req(`/messages/${s1.convId}`, "POST", { body: "still there?" }, sender.cookie)).status, 403);
});

test("new conversation starts are capped per day (DM_NEW_CONVERSATIONS_PER_DAY)", async () => {
  process.env.DM_NEW_CONVERSATIONS_PER_DAY = "2";
  try {
    const a = await member("lim");
    const targets = [await member("limt1"), await member("limt2"), await member("limt3")];
    assert.equal((await start(a, targets[0])).status, 200);
    assert.equal((await start(a, targets[1])).status, 200);
    const third = await start(a, targets[2]);
    assert.equal(third.status, 429);
    assert.equal(third.body.error, "dm_new_conversation_limit");
    // An existing conversation can still be opened and written to.
    const again = await start(a, targets[0]);
    assert.equal(again.status, 200);
    assert.equal((await req(`/messages/${again.body.id}`, "POST", { body: "still fine" }, a.cookie)).status, 201);
  } finally {
    delete process.env.DM_NEW_CONVERSATIONS_PER_DAY;
  }
});

test("blocked pair: no start, no send, no read, no typing; block and report work from a thread", async () => {
  const [a, b] = [await member("bla", { dmPolicy: "everyone" }), await member("blb", { dmPolicy: "everyone" })];
  const first = await say(a, b, "Before the block");
  const sb = openStream(b.cookie);
  await sb.ready;
  const rep = await req(`/messages/${first.convId}/report`, "POST", { reason: "Unwanted contact", messageId: first.body.id }, b.cookie);
  assert.equal(rep.status, 201);
  assert.equal((await req(`/messages/${first.convId}/report`, "POST", { reason: "short" }, b.cookie)).status, 400);
  assert.equal((await req(`/messages/${first.convId}/report`, "POST", { reason: "Another long reason", messageId: "not-a-uuid" }, b.cookie)).status, 400);
  assert.equal(await MessageReport.count({ where: { ConversationId: first.convId } }), 1);
  assert.equal(await AuditLog.count({ where: { action: "dm_report", subjectId: first.convId } }), 1);
  assert.equal((await req(`/members/${a.id}/block`, "PUT", undefined, b.cookie)).body.blocked, true);
  assert.equal((await req(`/messages/${first.convId}`, "POST", { body: "after" }, a.cookie)).status, 403);
  assert.equal((await req(`/messages/${first.convId}`, "POST", { body: "after" }, b.cookie)).status, 403);
  assert.equal((await req(`/messages/${first.convId}`, "GET", undefined, a.cookie)).status, 403);
  assert.equal((await start(a, b)).status, 403);
  resetTypingLimiter();
  const before = sb.length;
  assert.equal((await req(`/messages/${first.convId}/typing`, "POST", undefined, a.cookie)).status, 403);
  await quiet();
  assert.equal(sb.length, before, "typing never reaches a blocked user");
  assert.equal((await req("/messages", "GET", undefined, b.cookie)).body.items.length, 0, "a blocked conversation leaves the list");
  // Reporting after blocking still works.
  assert.equal((await req(`/messages/${first.convId}/report`, "POST", { reason: "Reported after blocking" }, b.cookie)).status, 201);
  sb.close();
});

test("moderator lists DM reports; members cannot", async () => {
  const [a, b] = [await member("mra", { dmPolicy: "everyone" }), await member("mrb", { dmPolicy: "everyone" })];
  const mod = await member("mrmod");
  await User.update({ role: "moderator" }, { where: { id: mod.id } });
  const first = await say(a, b, "Abusive words");
  await req(`/messages/${first.convId}/report`, "POST", { reason: "Abusive language", messageId: first.body.id }, b.cookie);
  assert.equal((await req("/admin/message-reports", "GET", undefined, b.cookie)).status, 403);
  const list = await req("/admin/message-reports", "GET", undefined, mod.cookie);
  assert.equal(list.status, 200);
  assert.ok(list.body.items.some((r) => r.conversationId === first.convId && r.message === "Abusive words" && r.reportedUserId === a.id));
});

test("restrictions: muted or banned members, suspended recipients and impersonated sessions cannot send", async () => {
  const a = await member("rsa", { dmPolicy: "everyone" });
  const b = await member("rsb", { dmPolicy: "everyone" });
  const first = await say(a, b, "hi");
  const mod = await member("rsmod");
  await ModerationAction.create({ UserId: a.id, kind: "mute", scope: "platform", reason: "spam", createdById: mod.id });
  assert.equal((await req(`/messages/${first.convId}`, "POST", { body: "muted?" }, a.cookie)).status, 403);
  assert.equal((await start(a, b)).status, 403);
  await ModerationAction.update({ liftedAt: new Date() }, { where: { UserId: a.id } });
  await ModerationAction.create({ UserId: a.id, kind: "ban", scope: "platform", reason: "abuse", createdById: mod.id });
  assert.equal((await req(`/messages/${first.convId}`, "POST", { body: "banned?" }, a.cookie)).status, 403);
  await ModerationAction.update({ liftedAt: new Date() }, { where: { UserId: a.id } });
  assert.equal((await req(`/messages/${first.convId}`, "POST", { body: "free again" }, a.cookie)).status, 201);
  // Suspended recipient: unavailable.
  await User.update({ status: "suspended" }, { where: { id: b.id } });
  assert.equal((await req(`/messages/${first.convId}`, "POST", { body: "to suspended" }, a.cookie)).status, 403);
  assert.equal((await start(a, b)).status, 403);
  // Suspended sender: the session is refused outright.
  await User.update({ status: "suspended" }, { where: { id: a.id } });
  assert.ok([401, 403].includes((await req(`/messages/${first.convId}`, "POST", { body: "x" }, a.cookie)).status));
  await User.update({ status: "active" }, { where: { id: a.id } });
  await User.update({ status: "active" }, { where: { id: b.id } });
  // Impersonated session: read-only.
  await Session.update({ impersonatedById: mod.id }, { where: { UserId: a.id } });
  const imp = await req(`/messages/${first.convId}`, "POST", { body: "as admin" }, a.cookie);
  assert.equal(imp.status, 403);
  assert.equal(imp.body.error, "impersonation_read_only");
  assert.equal((await req(`/messages/${first.convId}/typing`, "POST", undefined, a.cookie)).status, 403);
  assert.equal((await req(`/messages/${first.convId}`, "GET", undefined, a.cookie)).status, 200, "reading is still allowed");
  await Session.update({ impersonatedById: null }, { where: { UserId: a.id } });
});

test("read receipts: 'Seen' needs both members to keep them on; the data never leaks otherwise", async () => {
  const a = await member("rra", { dmPolicy: "everyone" });
  const b = await member("rrb", { dmPolicy: "everyone" });
  const sent = await say(a, b, "Did you see this?");
  const sa = openStream(a.cookie);
  await sa.ready;
  await req(`/messages/${sent.convId}/read`, "PATCH", undefined, b.cookie);
  assert.ok(await waitFor(() => sa.some((e) => e.event === "read")), "sender gets the read event");
  const seen = await req(`/messages/${sent.convId}`, "GET", undefined, a.cookie);
  assert.equal(seen.body.receipts, true);
  assert.ok(seen.body.items[0].readAt, "Seen is shown");
  // The recipient turns receipts off: the sender sees no readAt, the badge logic still works.
  await req("/me", "PATCH", { readReceiptsEnabled: false }, b.cookie);
  const hidden = await req(`/messages/${sent.convId}`, "GET", undefined, a.cookie);
  assert.equal(hidden.body.receipts, false);
  assert.equal(hidden.body.items[0].readAt, null);
  const second = await req(`/messages/${sent.convId}`, "POST", { body: "and this?" }, a.cookie);
  const n0 = sa.filter((e) => e.event === "read").length;
  await req(`/messages/${sent.convId}/read`, "PATCH", undefined, b.cookie);
  await quiet();
  assert.equal(sa.filter((e) => e.event === "read").length, n0, "no read event when receipts are off");
  assert.equal((await req("/me/unread", "GET", undefined, b.cookie)).body.messages, 0, "the recipient's own unread count still clears");
  const mine = await req(`/messages/${sent.convId}`, "GET", undefined, b.cookie);
  assert.ok(mine.body.items.every((m) => m.SenderId !== a.id || m.readAt !== undefined));
  assert.ok(second.status === 201);
  // The sender turning them off hides it the other way too.
  await req("/me", "PATCH", { readReceiptsEnabled: true }, b.cookie);
  await req("/me", "PATCH", { readReceiptsEnabled: false }, a.cookie);
  await req(`/messages/${sent.convId}`, "POST", { body: "from b" }, b.cookie);
  await req(`/messages/${sent.convId}/read`, "PATCH", undefined, a.cookie);
  const bview = await req(`/messages/${sent.convId}`, "GET", undefined, b.cookie);
  assert.equal(bview.body.items.find((m) => m.body === "from b").readAt, null);
  sa.close();
});

test("typing: ephemeral, one per 2 s, expires after 6 s, never stored, only to the other participant", async () => {
  const a = await member("tya", { dmPolicy: "everyone" });
  const b = await member("tyb", { dmPolicy: "everyone" });
  const c = await member("tyc", { dmPolicy: "everyone" });
  const sent = await say(a, b, "hey");
  const sb = openStream(b.cookie);
  const sc = openStream(c.cookie);
  const sa = openStream(a.cookie);
  await Promise.all([sb.ready, sc.ready, sa.ready]);
  resetTypingLimiter();
  const t0 = Date.now();
  const r1 = await req(`/messages/${sent.convId}/typing`, "POST", undefined, a.cookie);
  assert.equal(r1.status, 204);
  assert.ok(await waitFor(() => sb.some((e) => e.event === "typing")));
  const ev = sb.find((e) => e.event === "typing");
  assert.equal(ev.data.userId, a.id);
  assert.equal(ev.data.conversationId, sent.convId);
  const ttl = new Date(ev.data.expiresAt).getTime() - t0;
  assert.ok(ttl >= TYPING_TTL_MS - 500 && ttl <= TYPING_TTL_MS + 1500, `ttl ${ttl}`);
  assert.equal(TYPING_TTL_MS, 6000);
  const r2 = await req(`/messages/${sent.convId}/typing`, "POST", undefined, a.cookie);
  assert.equal(r2.status, 429, "second signal inside 2 s is refused");
  assert.equal(sb.filter((e) => e.event === "typing").length, 1);
  assert.equal(sc.filter((e) => e.event !== "ready").length, 0, "a third member gets nothing");
  assert.equal(sa.filter((e) => e.event === "typing").length, 0, "the typist does not get their own signal");
  assert.equal((await req(`/messages/${sent.convId}/typing`, "POST", undefined, c.cookie)).status, 404, "an outsider cannot signal into the thread");
  assert.equal(await Message.count({ where: { ConversationId: sent.convId } }), 1, "typing stores nothing");
  // A typing signal into a pending request is dropped silently.
  const e = await member("tye");
  const f = await member("tyf");
  const sf = openStream(f.cookie);
  await sf.ready;
  const reqd = await say(e, f, "Request here");
  resetTypingLimiter();
  await quiet();
  const before = sf.length;
  assert.equal((await req(`/messages/${reqd.convId}/typing`, "POST", undefined, e.cookie)).status, 204);
  await quiet();
  assert.equal(sf.length, before);
  sf.close();
  // Client expiry rule.
  const now = Date.now();
  assert.equal(live.typingActive(new Date(now + 5000).toISOString(), now), true);
  assert.equal(live.typingActive(new Date(now + 6000).toISOString(), now + 6001), false);
  assert.equal(live.typingActive(null, now), false);
  sb.close();
  sc.close();
  sa.close();
});

test("SSE reconnect replays missed messages (Last-Event-ID) and the client merge de-duplicates and orders them", async () => {
  const a = await member("sra", { dmPolicy: "everyone" });
  const b = await member("srb", { dmPolicy: "everyone" });
  const first = await say(a, b, "one");
  const cursor = first.body.createdAt;
  // b is offline: two more messages arrive.
  const m2 = await req(`/messages/${first.convId}`, "POST", { body: "two" }, a.cookie);
  const m3 = await req(`/messages/${first.convId}`, "POST", { body: "three" }, a.cookie);
  const sb = openStream(b.cookie, cursor);
  await sb.ready;
  assert.ok(await waitFor(() => sb.filter((e) => e.event === "message").length >= 2));
  const ids = sb.filter((e) => e.event === "message").map((e) => e.data.messageId);
  assert.deepEqual(ids, [m2.body.id, m3.body.id], "in delivery order, without the message already seen");
  assert.ok(sb.filter((e) => e.event === "message").every((e) => e.id), "every message frame carries an id");
  sb.close();
  // Garbage Last-Event-ID replays nothing and does not crash.
  const bad = openStream(b.cookie, "not-a-date");
  await bad.ready;
  await quiet();
  assert.equal(bad.filter((e) => e.event === "message").length, 0);
  bad.close();
  // since cursor: newer messages only (inclusive of the cursor message; the client de-duplicates).
  const since = await req(`/messages/${first.convId}?since=${encodeURIComponent(cursor)}`, "GET", undefined, b.cookie);
  assert.deepEqual(since.body.items.map((m) => m.body), ["one", "two", "three"]);
  assert.equal((await req(`/messages/${first.convId}?since=nope`, "GET", undefined, b.cookie)).status, 400);
  const merged = live.mergeMessages(since.body.items, [...since.body.items, since.body.items[1]]);
  assert.deepEqual(merged.map((m) => m.body), ["one", "two", "three"]);
  assert.equal(live.sinceCursor(merged), new Date(since.body.items[2].createdAt).toISOString());
  // The replay helper itself.
  const frames = await messagingReplay({ Conversation, Message, Op })(b.id, cursor);
  assert.equal(frames.length, 2);
  assert.deepEqual(await messagingReplay({ Conversation, Message, Op })(b.id, "garbage"), []);
});

test("idempotent send: a retry with the same clientId never duplicates; optimistic merge replaces the local copy", async () => {
  const a = await member("ida", { dmPolicy: "everyone" });
  const b = await member("idb", { dmPolicy: "everyone" });
  const s = await start(a, b);
  const one = await req(`/messages/${s.body.id}`, "POST", { body: "once", clientId: "client-abc-1" }, a.cookie);
  const two = await req(`/messages/${s.body.id}`, "POST", { body: "once", clientId: "client-abc-1" }, a.cookie);
  assert.equal(one.status, 201);
  assert.equal(two.status, 200);
  assert.equal(two.body.id, one.body.id);
  assert.equal(two.body.duplicate, true);
  assert.equal(await Message.count({ where: { ConversationId: s.body.id } }), 1);
  // The same clientId from another sender is a different message.
  const other = await req(`/messages/${s.body.id}`, "POST", { body: "reply", clientId: "client-abc-1" }, b.cookie);
  assert.equal(other.status, 201);
  // Client merge: pending copy replaced by the server copy, failed copy kept.
  const pending = { id: "tmp-1", clientId: "client-abc-1", body: "once", SenderId: a.id, createdAt: new Date().toISOString(), pending: true };
  const failed = { id: "tmp-2", clientId: "client-zzz", body: "oops", SenderId: a.id, createdAt: new Date().toISOString(), failed: true };
  const thread = await req(`/messages/${s.body.id}`, "GET", undefined, a.cookie);
  const merged = live.mergeMessages([pending, failed], thread.body.items);
  assert.ok(!merged.some((m) => m.id === "tmp-1"));
  assert.ok(merged.some((m) => m.id === "tmp-2" && m.failed));
  assert.equal(merged.filter((m) => m.body === "once").length, 1);
  // The thread returned to the author echoes the clientId; the recipient does not get the author's.
  assert.equal(thread.body.items.find((m) => m.body === "once").clientId, "client-abc-1");
  const forB = await req(`/messages/${s.body.id}`, "GET", undefined, b.cookie);
  assert.equal(forB.body.items.find((m) => m.body === "once").clientId, null);
});

test("message length cap, empty messages, no link preview fetching", async () => {
  const a = await member("lna", { dmPolicy: "everyone" });
  const b = await member("lnb", { dmPolicy: "everyone" });
  const s = await start(a, b);
  const long = await req(`/messages/${s.body.id}`, "POST", { body: "x".repeat(5000) }, a.cookie);
  assert.equal(long.status, 201);
  assert.ok((await Message.findByPk(long.body.id)).body.length <= 2000);
  assert.equal((await req(`/messages/${s.body.id}`, "POST", { body: "   " }, a.cookie)).status, 400);
  assert.equal((await req(`/messages/${s.body.id}`, "POST", {}, a.cookie)).status, 400);
  const src = fs.readFileSync(new URL("./routes/messaging.js", import.meta.url), "utf8");
  assert.ok(!/\bfetch\(|https?\.get|node:https?/.test(src), "the messaging module makes no outbound requests");
  const link = await req(`/messages/${s.body.id}`, "POST", { body: "see https://example.test/page" }, a.cookie);
  assert.equal(link.status, 201);
  const row = await req(`/messages/${s.body.id}`, "GET", undefined, b.cookie);
  assert.ok(!JSON.stringify(row.body.items.at(-1)).includes("preview"));
});

test("content rules apply to the first message of a request: hold hides it until a moderator releases it, flag delivers and audits", async () => {
  await ContentRule.destroy({ where: {} });
  await ContentRule.create({ kind: "keyword", pattern: "freecoins", language: "any", action: "hold" });
  await ContentRule.create({ kind: "keyword", pattern: "ربح سريع", language: "ar", action: "flag" });
  const mod = await member("crmod");
  await User.update({ role: "moderator" }, { where: { id: mod.id } });
  const [a, b, c, d] = [await member("cra"), await member("crb"), await member("crc"), await member("crd")];
  const held = await say(a, b, "get freecoins now");
  assert.equal(held.status, 201, "the sender sees a normal send");
  assert.equal((await Conversation.findByPk(held.convId)).status, "held");
  assert.equal((await req("/messages?tab=requests", "GET", undefined, b.cookie)).body.items.length, 0);
  assert.equal((await req("/messages", "GET", undefined, b.cookie)).body.requestCount, 0);
  assert.equal((await req(`/messages/${held.convId}`, "GET", undefined, b.cookie)).status, 404);
  assert.equal(await AuditLog.count({ where: { action: "dm_request_held", subjectId: held.convId } }), 1);
  assert.equal((await req("/admin/messages/held", "GET", undefined, b.cookie)).status, 403);
  const list = await req("/admin/messages/held", "GET", undefined, mod.cookie);
  assert.ok(list.body.items.some((i) => i.id === held.convId));
  assert.equal((await req(`/admin/messages/held/${held.convId}/release`, "POST", undefined, b.cookie)).status, 403);
  assert.equal((await req(`/admin/messages/held/${held.convId}/release`, "POST", undefined, mod.cookie)).status, 200);
  assert.equal((await req("/messages?tab=requests", "GET", undefined, b.cookie)).body.items.length, 1);
  // Flag: delivered as a request, audited.
  const flagged = await say(c, d, "ربح سريع للجميع");
  assert.equal(flagged.status, 201);
  assert.equal((await Conversation.findByPk(flagged.convId)).status, "request");
  assert.equal((await req("/messages?tab=requests", "GET", undefined, d.cookie)).body.items.length, 1);
  assert.equal(await AuditLog.count({ where: { action: "dm_request_flagged", subjectId: flagged.convId } }), 1);
  // Rules do not apply once the conversation is accepted (not a first message of a request).
  await req(`/messages/${flagged.convId}/accept`, "POST", undefined, d.cookie);
  assert.equal((await req(`/messages/${flagged.convId}`, "POST", { body: "freecoins ok now" }, c.cookie)).status, 201);
  assert.equal((await Conversation.findByPk(flagged.convId)).status, "accepted");
  // Staff are never held.
  const staffTo = await member("crst");
  const staff = await say(mod, staffTo, "freecoins from staff");
  assert.equal((await Conversation.findByPk(staff.convId)).status, "request");
  await ContentRule.destroy({ where: {} });
});

test("authorization: outsiders cannot read, write, answer, report, type or read images in someone else's conversation", async () => {
  const a = await member("idra", { dmPolicy: "everyone" });
  const b = await member("idrb", { dmPolicy: "everyone" });
  const x = await member("idrx", { dmPolicy: "everyone" });
  const s = await say(a, b, "private");
  for (const [route, method, body] of [
    [`/messages/${s.convId}`, "GET"],
    [`/messages/${s.convId}`, "POST", { body: "intrude" }],
    [`/messages/${s.convId}?since=2000-01-01`, "GET"],
    [`/messages/${s.convId}/read`, "PATCH"],
    [`/messages/${s.convId}/typing`, "POST"],
    [`/messages/${s.convId}/accept`, "POST"],
    [`/messages/${s.convId}/decline`, "POST"],
    [`/messages/${s.convId}/report`, "POST", { reason: "no reason at all" }],
    [`/messages/${s.convId}/images`, "POST", { image: "x" }],
  ]) {
    const r = await req(route, method, body, x.cookie);
    assert.equal(r.status, 404, `${method} ${route}`);
  }
  assert.equal((await req(`/messages/${s.convId}`, "GET")).status, 401, "anonymous");
  assert.equal((await req(`/messages/${s.convId}`, "POST", { body: "x" })).status, 401);
  assert.equal((await req("/messages/not-a-uuid", "GET", undefined, a.cookie)).status, 404);
  assert.equal((await req("/messages", "GET", undefined, x.cookie)).body.items.length, 0);
  assert.equal(await Message.count({ where: { ConversationId: s.convId } }), 1);
});

test("DM images: upload checks, up to 4 per message, EXIF stripped, participants only, never from the public media path", async () => {
  const a = await member("ima", { dmPolicy: "everyone" });
  const b = await member("imb", { dmPolicy: "everyone" });
  const x = await member("imx", { dmPolicy: "everyone" });
  const s = await start(a, b);
  const up = (cookie, image, extra = {}) => req(`/messages/${s.body.id}/images`, "POST", { image, ...extra }, cookie);
  const png = dataUrl("image/png", makePng({ width: 20, height: 10 }));
  const one = await up(a.cookie, png, { alt: "A chart" });
  assert.equal(one.status, 201);
  assert.equal(one.body.width, 20);
  assert.equal(one.body.height, 10);
  assert.equal(one.body.alt, "A chart");
  assert.match(one.body.url, new RegExp(`^/api/v1/messages/${s.body.id}/images/`));
  // The stored key is private: it lives under dm/ and never in the public media mount.
  const row = await MessageImage.findByPk(one.body.id);
  assert.match(row.storageKey, /^dm\//);
  const direct = await raw(`/media/${row.storageKey}`, a.cookie);
  assert.equal(direct.status, 404, "the public media path never serves DM images");
  assert.equal((await raw(`/media/dm/${s.body.id}/anything.png`, a.cookie)).status, 404);
  // Rejections: gif, not an image, too large, anonymous.
  assert.equal((await up(a.cookie, dataUrl("image/gif", Buffer.from("GIF89a" + "\0".repeat(30))))).status, 400);
  assert.equal((await up(a.cookie, "data:image/png;base64,AAAA")).status, 400);
  assert.equal((await up(a.cookie, "not a data url")).status, 400);
  process.env.DM_IMAGE_MAX_BYTES = "100";
  assert.equal((await up(a.cookie, dataUrl("image/png", makePng({ totalBytes: 2000 })))).body.error, "file_too_large");
  delete process.env.DM_IMAGE_MAX_BYTES;
  assert.equal((await req(`/messages/${s.body.id}/images`, "POST", { image: png })).status, 401);
  // EXIF is removed before the file is stored.
  const secret = "GPS:30.0444N,31.2357E";
  const jpg = await up(a.cookie, dataUrl("image/jpeg", makeJpegWithExif(secret)));
  assert.equal(jpg.status, 201);
  const stored = await storage.readObject((await MessageImage.findByPk(jpg.body.id)).storageKey);
  assert.ok(stored && !stored.includes(Buffer.from(secret)), "EXIF GPS is stripped");
  // Not yet attached: only the uploader can fetch it.
  assert.equal((await raw(one.body.url, a.cookie)).status, 200);
  assert.equal((await raw(one.body.url, b.cookie)).status, 404);
  // An unsent upload can be removed by its uploader only.
  const tmp = await up(a.cookie, png);
  assert.equal((await req(`/messages/${s.body.id}/images/${tmp.body.id}`, "DELETE", undefined, b.cookie)).status, 404);
  assert.equal((await req(`/messages/${s.body.id}/images/${tmp.body.id}`, "DELETE", undefined, a.cookie)).status, 200);
  assert.equal((await raw(tmp.body.url, a.cookie)).status, 404);
  // Attach rules: max 4, foreign ids refused.
  const more = [];
  for (let i = 0; i < 3; i++) more.push((await up(a.cookie, png)).body.id);
  const ids = [one.body.id, jpg.body.id, ...more];
  assert.equal(ids.length, 5);
  assert.equal((await req(`/messages/${s.body.id}`, "POST", { body: "five", imageIds: ids }, a.cookie)).status, 400);
  assert.equal((await req(`/messages/${s.body.id}`, "POST", { body: "bad id", imageIds: ["nope"] }, a.cookie)).status, 400);
  const bUp = await up(b.cookie, png);
  assert.equal((await req(`/messages/${s.body.id}`, "POST", { body: "stolen", imageIds: [bUp.body.id] }, a.cookie)).status, 400, "cannot attach someone else's upload");
  const sent = await req(`/messages/${s.body.id}`, "POST", { body: "", imageIds: ids.slice(0, 4) }, a.cookie);
  assert.equal(sent.status, 201, "an image-only message is allowed");
  assert.equal((await req(`/messages/${s.body.id}`, "POST", { body: "reuse", imageIds: [ids[0]] }, a.cookie)).status, 400, "an attached image cannot be attached twice");
  // Participants read it; outsiders and anonymous do not; wrong conversation does not.
  const asB = await raw(one.body.url, b.cookie);
  assert.equal(asB.status, 200);
  assert.equal(asB.type, "image/png");
  assert.equal(asB.headers.get("x-content-type-options"), "nosniff");
  assert.match(asB.headers.get("cache-control"), /private/);
  assert.equal((await raw(one.body.url, x.cookie)).status, 404);
  assert.equal((await raw(one.body.url)).status, 401);
  const other = await say(a, x, "other thread");
  assert.equal((await raw(`/api/v1/messages/${other.convId}/images/${one.body.id}`, a.cookie)).status, 404, "an image id does not work under another conversation");
  assert.equal((await raw(`/api/v1/messages/${s.body.id}/images/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}`, a.cookie)).status, 404);
  // The thread carries thumbnails data (url, width, height, alt).
  const thread = await req(`/messages/${s.body.id}`, "GET", undefined, b.cookie);
  const msg = thread.body.items.find((m) => m.id === sent.body.id);
  assert.equal(msg.images.length, 4);
  assert.deepEqual(Object.keys(msg.images[0]).sort(), ["alt", "height", "id", "url", "width"]);
  assert.equal(msg.images[0].alt, "A chart");
  // Blocking cuts image access.
  await req(`/members/${a.id}/block`, "PUT", undefined, b.cookie);
  assert.equal((await raw(one.body.url, b.cookie)).status, 403);
  // A pending request's images are visible to the recipient (they must see what they decide on), a declined one is not.
  const e = await member("ime");
  const f = await member("imf");
  const rq = await start(e, f);
  const img = await req(`/messages/${rq.body.id}/images`, "POST", { image: png }, e.cookie);
  await req(`/messages/${rq.body.id}`, "POST", { body: "look", imageIds: [img.body.id] }, e.cookie);
  assert.equal((await raw(img.body.url, f.cookie)).status, 200);
  await req(`/messages/${rq.body.id}/decline`, "POST", undefined, f.cookie);
  assert.equal((await raw(img.body.url, f.cookie)).status, 404);
});

test("the list endpoint keeps the inbox, requests and unread counts apart, and hides held conversations from the recipient", async () => {
  const a = await member("lsa");
  const b = await member("lsb", { dmPolicy: "everyone" });
  const c = await member("lsc");
  await say(b, a, "inbox? no: a follows nobody");
  await say(c, a, "second request");
  const reqs = await req("/messages?tab=requests", "GET", undefined, a.cookie);
  assert.equal(reqs.body.items.length, 2);
  assert.equal(reqs.body.requestCount, 2);
  const vis = await visibleConversationIds({ Conversation, Op }, a.id);
  assert.equal(vis.inbox.length, 0);
  assert.equal(vis.requests, 2);
  assert.ok(!JSON.stringify(reqs.body).includes("readReceiptsEnabled"), "private settings stay out of the list");
});

test("live page helpers: Seen only on my last read message and only with shared receipts", () => {
  const items = [
    { id: "1", SenderId: "me", readAt: "2026-01-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z" },
    { id: "2", SenderId: "me", readAt: null, createdAt: "2026-01-01T00:01:00Z" },
  ];
  assert.equal(live.lastSeenId(items, "me", true), null, "the newest of mine is unread");
  items[1].readAt = "2026-01-01T00:02:00Z";
  assert.equal(live.lastSeenId(items, "me", true), "2");
  assert.equal(live.lastSeenId(items, "me", false), null);
  assert.equal(live.sinceCursor([]), null);
  assert.notEqual(live.newClientId(), live.newClientId());
});
