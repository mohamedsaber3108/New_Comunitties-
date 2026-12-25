// The entitlement resolver: Free, Pro monthly, Pro yearly, expired, bundle.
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
process.env.SQLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "usam-ent-")), "db.sqlite");
const { initDb, sequelize, User, Plan, PlanVersion, PlanFeature, Subscription, EntitlementGrant, UsageCounter, seedReferenceData } = await import("./db.js");
const { default: app } = await import("./index.js");
const { resolveEntitlements, can, addSource, periodKey, periodEnd, publishedVersionId } = await import("./entitlements.js");
const { FEATURE_SEED, PLAN_FEATURE_SEED } = await import("./seed/entitlements.js");

let server, base, n = 0;
const DAY = 86400_000;
const plans = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
const member = () => User.create({ name: "M", username: `ent${++n}`, email: `ent${n}@example.test`, passwordHash: "x", persona: "launchpad" });
const subscribe = async (user, code, cycle, { days = 20, status = "active", versioned = true } = {}) =>
  Subscription.create({
    UserId: user.id,
    PlanId: plans[code].id,
    PlanVersionId: versioned ? await publishedVersionId(plans[code].id) : null,
    billingCycle: cycle,
    status,
    amountEgp: 99,
    startsAt: new Date(Date.now() - 10 * DAY),
    endsAt: new Date(Date.now() + days * DAY),
  });
const enabled = (r) => Object.keys(r.features).filter((k) => r.features[k].enabled).sort();
const seedKeys = (code, yearly) => PLAN_FEATURE_SEED[code].filter((f) => f.enabled && (yearly || f.cycleCondition !== "yearly")).map((f) => f.key).sort();

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const p of await Plan.findAll()) plans[p.code] = p;
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
});

test("every plan feature is in the catalogue, and the seed runs once", async () => {
  const keys = new Set(FEATURE_SEED.map((f) => f.key));
  for (const list of Object.values(PLAN_FEATURE_SEED)) for (const f of list) assert.ok(keys.has(f.key), f.key);
  const v = await PlanVersion.findOne({ where: { PlanId: plans.free.id } });
  await PlanFeature.update({ limitValue: 4 }, { where: { PlanVersionId: v.id, featureKey: "posts.monthly" } });
  await seedReferenceData();
  assert.equal(await PlanVersion.count({ where: { PlanId: plans.free.id } }), 1);
  assert.equal((await resolveEntitlements((await member()).id)).features["posts.monthly"].limit, 4);
  await PlanFeature.update({ limitValue: 3 }, { where: { PlanVersionId: v.id, featureKey: "posts.monthly" } });
});

test("Free", async () => {
  const u = await member();
  await UsageCounter.create({ UserId: u.id, featureKey: "posts.monthly", periodKey: periodKey(), used: 2, bonus: 1 });
  const r = await resolveEntitlements(u.id);
  assert.equal(r.plan, "free");
  assert.deepEqual(enabled(r), seedKeys("free"));
  assert.equal(r.features["posts.monthly"].limit, 3);
  assert.equal(r.features["posts.monthly"].remaining, 2);
  assert.equal(r.features["contacts.monthly"].remaining, 5);
});

test("Pro monthly has everything but perks; Pro yearly has perks too", async () => {
  const a = await member();
  await subscribe(a, "pro", "monthly");
  const m = await resolveEntitlements(a.id);
  assert.equal(m.plan, "pro");
  assert.deepEqual(enabled(m), seedKeys("pro", false));
  assert.equal(m.features["posts.monthly"].limit, null);
  assert.equal(m.features["posts.monthly"].remaining, null);
  const b = await member();
  await subscribe(b, "pro", "yearly");
  assert.deepEqual(enabled(await resolveEntitlements(b.id)), seedKeys("pro", true));
});

test("an expired or unpaid subscription gives Free only", async () => {
  const a = await member();
  await subscribe(a, "pro", "yearly", { days: -1 });
  await subscribe(a, "pro", "yearly", { status: "pending_payment" });
  const r = await resolveEntitlements(a.id);
  assert.equal(r.plan, "free");
  assert.deepEqual(enabled(r), seedKeys("free"));
});

test("a bundle grant carries its own cycle, and a feature grant raises one limit", async () => {
  const a = await member();
  const grant = { UserId: a.id, PlanId: plans.pro.id, source: "usam_bundle", startsAt: new Date(Date.now() - DAY), endsAt: new Date(Date.now() + DAY) };
  const g = await EntitlementGrant.create({ ...grant, cycle: "monthly" });
  assert.equal(await can(a.id, "rooms.curated_apply"), true);
  assert.equal(await can(a.id, "perks.access"), false);
  await g.update({ cycle: "yearly" });
  assert.equal(await can(a.id, "perks.access"), true);
  await g.update({ endsAt: new Date(Date.now() - 1000) });
  assert.equal(await can(a.id, "rooms.curated_apply"), false);
  await EntitlementGrant.create({ UserId: a.id, source: "admin", featureKey: "posts.monthly", limitValue: 10, startsAt: new Date(0) });
  assert.equal((await resolveEntitlements(a.id)).features["posts.monthly"].limit, 10);
});

test("a weaker published version never reduces a running term; old terms keep perks", async () => {
  const a = await member();
  await subscribe(a, "pro", "yearly");
  const old = await PlanVersion.findOne({ where: { PlanId: plans.pro.id, state: "published" } });
  await old.update({ state: "superseded" });
  const weak = await PlanVersion.create({ PlanId: plans.pro.id, version: 2, state: "published", publishedAt: new Date() });
  await PlanFeature.create({ PlanVersionId: weak.id, featureKey: "posts.monthly", enabled: true, limitValue: 5 });
  assert.deepEqual(enabled(await resolveEntitlements(a.id)), seedKeys("pro", true));
  const later = await member();
  await subscribe(later, "pro", "yearly");
  assert.equal((await resolveEntitlements(later.id)).features["posts.monthly"].limit, 5);
  await PlanFeature.destroy({ where: { PlanVersionId: weak.id } });
  await weak.destroy({ force: true });
  await old.update({ state: "published" });
  // Sold before versions existed, monthly: perks were open to every paid plan.
  const legacy = await member();
  await subscribe(legacy, "plus", "monthly", { versioned: false });
  assert.equal(await can(legacy.id, "perks.access"), true);
});

test("sources combine: on wins, the highest limit wins, unlimited beats all", () => {
  const row = (featureKey, limitValue, enabled = true) => ({ featureKey, limitValue, enabled, cycleCondition: "any" });
  const out = addSource(addSource({}, [row("a", 3), row("b", 5)]), [row("a", null), row("b", 2), row("c", 1, false)]);
  assert.deepEqual(out, { a: { enabled: true, limit: null }, b: { enabled: true, limit: 5 } });
});

test("the period is the calendar month in Cairo, also in summer time", () => {
  assert.equal(periodKey(new Date("2026-12-31T21:59:00Z")), "2026-12");
  assert.equal(periodKey(new Date("2026-12-31T22:00:00Z")), "2027-01");
  assert.equal(periodEnd(new Date("2026-12-15T00:00:00Z")).toISOString(), "2026-12-31T22:00:00.000Z");
  assert.equal(periodEnd(new Date("2026-07-15T00:00:00Z")).toISOString(), "2026-07-31T21:00:00.000Z");
});

test("GET /me/entitlements needs a session and answers for the member", async () => {
  assert.equal((await req("/me/entitlements")).status, 401);
  const m = await signupLogin(req, { name: "Mona", email: "mona@example.test", password: "abcdef1234", persona: "launchpad" });
  const r = await req("/me/entitlements", "GET", null, m.cookie);
  assert.equal(r.status, 200);
  assert.equal(r.body.plan, "free");
  assert.equal(r.body.features["posts.monthly"].limit, 3);
});
