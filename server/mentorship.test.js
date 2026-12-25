// Mentorship: ask again after 30 days, one decision only, an accepted request
// opens a conversation, and an edit never hides a published profile.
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
process.env.SQLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "usam-mentor-")), "db.sqlite");

const { initDb, sequelize, User, Mentor, MentorRequest, Conversation, Message } = await import("./db.js");
const { default: app } = await import("./index.js");
const { askState, ASK_AGAIN_DAYS } = await import("./routes/mentorship.js");

let server, base;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
const join = (email, name) => signupLogin(req, { name, email, password: "abcdef1234", persona: "launchpad" });
let mentorId, mona, omar, admin;
const ask = (message = "Please help me plan my first launch") => req(`/mentors/${mentorId}/request`, "POST", { message }, omar.cookie);
const age = (id, days) => {
  const at = new Date(Date.now() - days * 86400_000);
  return MentorRequest.update({ createdAt: at, updatedAt: at }, { where: { id }, silent: true });
};

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  mona = await join("mona@example.test", "Mona Mentor");
  omar = await join("omar@example.test", "Omar Member");
  admin = await join("staff@example.test", "Staff");
  await User.update({ role: "admin" }, { where: { email: "staff@example.test" } });
  mentorId = (await req("/mentors", "POST", { expertise: "Startup strategy", availability: "Sundays" }, mona.cookie)).body.id;
  assert.equal((await req(`/admin/mentors/${mentorId}`, "PATCH", { published: true }, admin.cookie)).status, 200);
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
});

test("askState: waiting blocks, an answer blocks for 30 days only", () => {
  const now = Date.now();
  const ago = (d) => new Date(now - d * 86400_000);
  assert.equal(askState(null).can, true);
  assert.equal(askState({ status: "pending", updatedAt: ago(400) }, now).error, "request_exists");
  assert.equal(askState({ status: "declined", updatedAt: ago(ASK_AGAIN_DAYS - 1) }, now).error, "request_cooldown");
  assert.equal(askState({ status: "declined", updatedAt: ago(ASK_AGAIN_DAYS) }, now).can, true);
});

test("a declined member can ask again after 30 days, and a request is decided only once", async () => {
  const first = await ask();
  assert.equal(first.status, 201);
  assert.equal((await ask()).body.error, "request_exists");
  assert.equal((await req(`/mentorship/${first.body.id}`, "PATCH", { status: "accepted" }, omar.cookie)).status, 403);
  assert.equal((await req(`/mentorship/${first.body.id}`, "PATCH", { status: "declined" }, mona.cookie)).status, 200);
  const flip = await req(`/mentorship/${first.body.id}`, "PATCH", { status: "accepted" }, mona.cookie);
  assert.deepEqual([flip.status, flip.body.error], [409, "already_decided"]);
  assert.equal(await Conversation.count(), 0);
  const soon = await ask();
  assert.deepEqual([soon.status, soon.body.error], [409, "request_cooldown"]);
  assert.ok(new Date(soon.body.askAgainAt) > new Date());
  await age(first.body.id, 31);
  assert.equal((await ask("Hello again, my plan changed a lot")).status, 201);
});

test("an accepted request opens one conversation that starts with the request", async () => {
  const waiting = (await req("/mentorship", "GET", null, mona.cookie)).body.incoming.find((r) => r.status === "pending");
  const both = await Promise.all([1, 2].map(() => req(`/mentorship/${waiting.id}`, "PATCH", { status: "accepted" }, mona.cookie)));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const { conversationId } = both.find((r) => r.status === 200).body;
  assert.equal(await Message.count({ where: { ConversationId: conversationId } }), 1);
  for (const who of [mona, omar]) {
    const thread = await req(`/messages/${conversationId}`, "GET", null, who.cookie);
    assert.equal(thread.status, 200);
    assert.equal(thread.body.items[0].body, "Hello again, my plan changed a lot");
  }
  const mine = await req("/mentorship", "GET", null, omar.cookie);
  assert.equal(mine.body.sent.find((r) => r.status === "accepted").conversationId, conversationId);
  const note = (await req("/notifications", "GET", null, omar.cookie)).body.items.find((n) => n.kind === "mentor_response");
  assert.equal(note.href, `/messages/${conversationId}`);
  assert.equal(note.textAr, "طلب الإرشاد الخاص بك: مقبول");
});

test("editing a published profile keeps the approved text public until staff approve", async () => {
  const edit = await req("/mentors", "POST", { expertise: "Growth", availability: "" }, mona.cookie);
  assert.equal(edit.body.status, "edit_pending_review");
  const list = await req("/mentors");
  assert.equal(list.body.items[0].expertise, "Startup strategy");
  assert.equal("pendingExpertise" in list.body.items[0], false);
  assert.ok((await req("/admin/mentors", "GET", null, admin.cookie)).body.items.some((m) => m.pendingExpertise === "Growth"));
  assert.equal((await req(`/admin/mentors/${mentorId}`, "PATCH", { published: true }, admin.cookie)).status, 200);
  const m = await Mentor.findByPk(mentorId);
  assert.deepEqual([m.expertise, m.availability, m.pendingExpertise], ["Growth", "", null]);
  assert.equal((await req("/admin/mentors", "GET", null, admin.cookie)).body.items.length, 0);
});
