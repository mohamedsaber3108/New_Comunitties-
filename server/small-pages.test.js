// Small pages: the conversation list pages through every conversation, and a
// claimed perk keeps its code under "My perks".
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
process.env.SQLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "usam-small-")), "db.sqlite");
const { initDb, sequelize, User, Offer, Block, Conversation } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base, mona;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  mona = await signupLogin(req, { name: "Mona", email: "mona@example.test", password: "abcdef1234", persona: "launchpad" });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
});

test("GET /messages pages through all conversations, without blocked members", async () => {
  const me = await User.findOne({ where: { email: "mona@example.test" } });
  const people = await User.bulkCreate(
    Array.from({ length: 62 }, (_, i) => ({ name: `Peer ${i}`, username: `peer${i}`, email: `peer${i}@example.test`, passwordHash: "x", persona: "launchpad" })),
  );
  const at = Date.now() - 86400_000;
  // Pairs share one time, so the order also depends on the id.
  for (const [i, p] of people.entries()) {
    const when = new Date(at - Math.floor(i / 2) * 60_000);
    await Conversation.create({ pairKey: `pair-${i}`, FirstUserId: i % 2 ? me.id : p.id, SecondUserId: i % 2 ? p.id : me.id, status: "accepted", createdAt: when, updatedAt: when }, { silent: true });
  }
  await Block.create({ UserId: me.id, BlockedUserId: people[60].id });
  await Block.create({ UserId: people[61].id, BlockedUserId: me.id });
  const one = (await req("/messages", "GET", null, mona.cookie)).body;
  assert.equal(one.items.length, 50);
  assert.ok(one.nextCursor);
  const two = (await req(`/messages?cursor=${encodeURIComponent(one.nextCursor)}`, "GET", null, mona.cookie)).body;
  assert.equal(two.items.length, 10);
  assert.equal(two.nextCursor, null);
  assert.equal(new Set([...one.items, ...two.items].map((c) => c.id)).size, 60);
  assert.equal((await req("/messages?cursor=nonsense", "GET", null, mona.cookie)).status, 400);
});

test("GET /my-perks lists my claims with their codes", async () => {
  assert.equal((await req("/my-perks")).status, 401);
  const offer = await Offer.create({ title: "Free hosting", description: "One year", code: "HOST-2026", terms: "New customers", status: "published", quantity: 5 });
  assert.deepEqual((await req("/my-perks", "GET", null, mona.cookie)).body.items, []);
  assert.equal((await req(`/offers/${offer.id}/claim`, "POST", {}, mona.cookie)).status, 200);
  await offer.update({ status: "archived" }).catch(() => offer.reload());
  const { items } = (await req("/my-perks", "GET", null, mona.cookie)).body;
  assert.equal(items.length, 1);
  assert.equal(items[0].code, "HOST-2026");
  assert.equal(items[0].title, "Free hosting");
  assert.ok(items[0].claimId);
});
