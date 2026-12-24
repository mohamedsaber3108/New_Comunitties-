// Community detail tabs (spec section 6 item 3): rules acceptance recorded on
// the server, the paginated members list with directory privacy rules, the
// community events list and the private-community guard.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-cpages-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Community, Membership, Block, Event, CommunityRuleAcceptance } = await import("./db.js");
const { default: app } = await import("./index.js");
const { rulesHash } = await import("./routes/community-pages.js");

let server, base;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
const signup = async (email, name = "User") => (await signupLogin(req, { name, email, password: "abcdef1234", persona: "launchpad" })).cookie;
const uid = async (email) => (await User.findOne({ where: { email } })).id;
let rules, plain, secret;
before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  rules = await Community.create({ slug: "ruled", nameAr: "مجتمع", nameEn: "Ruled", descriptionEn: "About ruled", rulesAr: "كن محترمًا", rulesEn: "Be kind" });
  plain = await Community.create({ slug: "plain-one", nameAr: "عادي", nameEn: "Plain" });
  secret = await Community.create({ slug: "secret-one", nameAr: "سري", nameEn: "Secret", visibility: "private" });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
});

test("a community with rules needs 'I accept the rules' on join, and the acceptance is stored with the rules hash", async () => {
  const cookie = await signup("rule1@example.test");
  const detail = await req("/communities/ruled", "GET", null, cookie);
  assert.equal(detail.body.hasRules, true);
  assert.equal(detail.body.rulesAccepted, false);
  assert.equal((await req("/communities/ruled/join", "POST", {}, cookie)).body.error, "rules_not_accepted");
  assert.equal((await req("/communities/ruled/join", "POST", { acceptRules: "yes" }, cookie)).status, 400);
  assert.equal(await Membership.count({ where: { CommunityId: rules.id, UserId: await uid("rule1@example.test") } }), 0);
  const ok = await req("/communities/ruled/join", "POST", { acceptRules: true }, cookie);
  assert.equal(ok.status, 200);
  const row = await CommunityRuleAcceptance.findOne({ where: { CommunityId: rules.id, UserId: await uid("rule1@example.test") } });
  assert.equal(row.rulesHash, rulesHash(rules));
  assert.ok(row.acceptedAt);
  assert.equal((await req("/communities/ruled", "GET", null, cookie)).body.rulesAccepted, true);
  // Leave and join again with the same rules: no second acceptance needed.
  await req("/communities/ruled/join", "DELETE", null, cookie);
  assert.equal((await req("/communities/ruled/join", "POST", {}, cookie)).status, 200);
  assert.equal(await CommunityRuleAcceptance.count({ where: { CommunityId: rules.id, UserId: await uid("rule1@example.test") } }), 1);
  // The admins change the rules: the next join asks again and replaces the record.
  await req("/communities/ruled/join", "DELETE", null, cookie);
  await rules.update({ rulesEn: "Be kind. No spam." });
  assert.equal((await req("/communities/ruled/join", "POST", {}, cookie)).body.error, "rules_not_accepted");
  assert.equal((await req("/communities/ruled/join", "POST", { acceptRules: true }, cookie)).status, 200);
  const rows = await CommunityRuleAcceptance.findAll({ where: { CommunityId: rules.id, UserId: await uid("rule1@example.test") } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rulesHash, rulesHash(await Community.findByPk(rules.id)));
});

test("a community without rules joins as before and records no acceptance", async () => {
  const cookie = await signup("rule2@example.test");
  assert.equal((await req("/communities/plain-one", "GET", null, cookie)).body.hasRules, false);
  assert.equal((await req("/communities/plain-one/join", "POST", {}, cookie)).status, 200);
  assert.equal(await CommunityRuleAcceptance.count({ where: { CommunityId: plain.id } }), 0);
});

test("admins can see who accepted the current rules; members cannot", async () => {
  const adminCookie = await signup("rule3@example.test", "Admin Three");
  await User.update({ role: "admin" }, { where: { email: "rule3@example.test" } });
  const r = await req("/communities/ruled/rule-acceptances", "GET", null, adminCookie);
  assert.equal(r.status, 200);
  assert.equal(r.body.hasRules, true);
  assert.equal(r.body.current, 1);
  assert.ok(r.body.items.every((x) => x.userId && x.acceptedAt && !("email" in x)));
  const member = await signup("rule4@example.test");
  assert.equal((await req("/communities/ruled/rule-acceptances", "GET", null, member)).status, 403);
  assert.equal((await req("/communities/ruled/rule-acceptances")).status, 401);
});

test("members tab: only people who opted in, paginated by cursor, blocked people left out", async () => {
  const viewer = await signup("mem0@example.test", "Viewer");
  const emails = [];
  for (let i = 1; i <= 5; i++) {
    const e = `mem${i}@example.test`;
    emails.push(e);
    await signup(e, `Member ${i}`);
    await Membership.create({ UserId: await uid(e), CommunityId: plain.id });
    // Space the sign-up times so the order is stable.
    await User.update({ createdAt: new Date(Date.now() - (10 - i) * 60_000), discoverable: i !== 3 }, { where: { email: e } });
  }
  await Membership.create({ UserId: await uid("mem0@example.test"), CommunityId: plain.id });
  const p1 = await req("/communities/plain-one/members?limit=3", "GET", null, viewer);
  assert.equal(p1.status, 200);
  assert.equal(p1.body.items.length, 3);
  assert.equal(p1.body.hasMore, true);
  assert.ok(p1.body.nextCursor);
  const p2 = await req(`/communities/plain-one/members?limit=3&cursor=${p1.body.nextCursor}`, "GET", null, viewer);
  const names = [...p1.body.items, ...p2.body.items].map((m) => m.name);
  assert.equal(names.length, 4);
  assert.equal(new Set(names).size, names.length, "no repeats across pages");
  assert.ok(!names.includes("Member 3"), "Member 3 did not opt in");
  assert.ok(names.includes("Member 1") && names.includes("Member 5"));
  assert.equal(p2.body.hasMore, false);
  assert.equal(p2.body.nextCursor, null);
  assert.ok(p1.body.items.every((m) => !("email" in m) && m.username && !("passwordHash" in m)));
  // A block hides the person for the one who blocked.
  await Block.create({ UserId: await uid("mem0@example.test"), BlockedUserId: await uid("mem1@example.test") });
  const after = await req("/communities/plain-one/members?limit=48", "GET", null, viewer);
  assert.ok(!after.body.items.map((m) => m.name).includes("Member 1"));
  assert.equal((await req("/communities/plain-one/members?cursor=garbage")).status, 400);
  assert.equal((await req("/communities/nope/members")).status, 404);
  assert.equal(typeof (await req("/communities/plain-one/members")).body.total, "number");
});

test("private communities answer 404 on every tab route to anyone who is not a member or staff", async () => {
  const outsider = await signup("priv1@example.test");
  const insider = await signup("priv2@example.test");
  await Membership.create({ UserId: await uid("priv2@example.test"), CommunityId: secret.id });
  await User.update({ discoverable: true }, { where: { email: "priv2@example.test" } });
  for (const url of ["/communities/secret-one", "/communities/secret-one/members"]) {
    assert.equal((await req(url)).status, 404, url + " guest");
    assert.equal((await req(url, "GET", null, outsider)).status, 404, url + " outsider");
    assert.equal((await req(url, "GET", null, insider)).status, 200, url + " member");
  }
  await Event.create({ title: "Secret meetup", startsAt: new Date(Date.now() + 86400000), capacity: 10, status: "published", CommunityId: secret.id });
  assert.deepEqual((await req("/events?community=secret-one", "GET", null, outsider)).body.items, []);
  assert.equal((await req("/events?community=secret-one", "GET", null, insider)).body.items.length, 1);
  const staff = await signup("priv3@example.test");
  await User.update({ role: "moderator" }, { where: { email: "priv3@example.test" } });
  assert.equal((await req("/communities/secret-one", "GET", null, staff)).status, 200);
});

test("events tab: /events?community= returns only that community's upcoming published events", async () => {
  await Event.create({ title: "Ruled meetup", startsAt: new Date(Date.now() + 86400000), capacity: 10, status: "published", CommunityId: rules.id });
  await Event.create({ title: "Ruled draft", startsAt: new Date(Date.now() + 86400000), capacity: 10, status: "draft", CommunityId: rules.id });
  await Event.create({ title: "Plain meetup", startsAt: new Date(Date.now() + 86400000), capacity: 10, status: "published", CommunityId: plain.id });
  const r = await req("/events?community=ruled");
  assert.deepEqual(r.body.items.map((e) => e.title), ["Ruled meetup"]);
  assert.deepEqual((await req("/events?community=nope-nope")).body.items, []);
  assert.deepEqual((await req("/events?community=" + encodeURIComponent("../etc"))).body.items, []);
  assert.ok((await req("/events")).body.items.length >= 3, "the unfiltered list still has everything");
});
