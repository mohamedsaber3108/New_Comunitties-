// Plans with no price: hidden from the public list, never sold or granted as
// free, shown as "price not set" to admins. Only the plan with code "free" is free.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { isFreePlan, isListed, hasPrice, seedPlanPrices } from "./plan-pricing.js";

process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-planprice-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Plan, Subscription } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base, member, admin;
async function req(route, method = "GET", body, cookie, headers = {}) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body === undefined || method === "GET" ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
const mk = async (email) => (await signupLogin(req, { name: "P " + email, email, password: "abcdef1234", persona: "launchpad" })).cookie;

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  member = await mk("pp-member@example.test");
  admin = await mk("pp-admin@example.test");
  await User.update({ role: "admin" }, { where: { email: "pp-admin@example.test" } });
  await Plan.create({ code: "np-none", nameAr: "بدون سعر", nameEn: "No price", monthlyEgp: 0, yearlyEgp: 0, active: true });
  await Plan.create({ code: "np-monthly", nameAr: "شهري فقط", nameEn: "Monthly only", monthlyEgp: 50, yearlyEgp: 0, active: true });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("helpers: only code free is free; 0 on any other plan is 'not set'", () => {
  assert.equal(isFreePlan({ code: "free" }), true);
  assert.equal(isFreePlan({ code: "plus", monthlyEgp: 0 }), false);
  assert.equal(isListed({ code: "plus", monthlyEgp: 0, yearlyEgp: 0 }), false);
  assert.equal(isListed({ code: "plus", monthlyEgp: 0, yearlyEgp: 10 }), true);
  assert.equal(hasPrice({ code: "plus", monthlyEgp: 5, yearlyEgp: 0 }, "yearly"), false);
  assert.equal(hasPrice({ code: "free", monthlyEgp: 0, yearlyEgp: 0 }, "yearly"), true);
});

test("seed: production ships empty prices unless SEED_PLAN_PRICES=true; test and development keep placeholders", () => {
  assert.equal(seedPlanPrices({ NODE_ENV: "production" }), false);
  assert.equal(seedPlanPrices({ NODE_ENV: "production", SEED_PLAN_PRICES: "true" }), true);
  assert.equal(seedPlanPrices({ NODE_ENV: "test" }), true);
  assert.equal(seedPlanPrices({ NODE_ENV: "development" }), true);
  assert.equal(seedPlanPrices({ NODE_ENV: "development", SEED_PLAN_PRICES: "false" }), false);
});

test("public /plans lists the free plan and priced plans, never a plan with no price", async () => {
  const r = await req("/plans");
  const codes = r.body.items.map((p) => p.code);
  assert.ok(codes.includes("free"));
  assert.ok(codes.includes("np-monthly"));
  assert.ok(!codes.includes("np-none"));
  const m = r.body.items.find((p) => p.code === "np-monthly");
  assert.equal(m.monthlyAvailable, true);
  assert.equal(m.yearlyAvailable, false);
  assert.equal(r.body.items.find((p) => p.code === "free").isFree, true);
});

test("checkout: a plan or cycle with no price is refused, not activated as free", async () => {
  const none = await req("/subscriptions", "POST", { planCode: "np-none", billingCycle: "monthly" }, member);
  assert.equal(none.status, 400);
  assert.equal(none.body.error, "price_not_set");
  const yearly = await req("/subscriptions", "POST", { planCode: "np-monthly", billingCycle: "yearly" }, member);
  assert.equal(yearly.status, 400);
  assert.equal(yearly.body.error, "price_not_set");
  assert.equal(await Subscription.count({ where: { provider: "none", amountEgp: 0 }, include: [{ model: Plan, where: { code: ["np-none", "np-monthly"] } }] }), 0);
  const q = await req("/coupons/quote", "POST", { code: "ANY", planCode: "np-none", billingCycle: "monthly" }, member);
  assert.equal(q.body.error, "price_not_set");
  const free = await req("/subscriptions", "POST", { planCode: "free", billingCycle: "monthly" }, member);
  assert.equal(free.status, 201);
  assert.equal(free.body.status, "free");
});

test("admin plan list marks plans with no price so the form can show 'No price - hidden from the site'", async () => {
  const r = await req("/admin/plans", "GET", undefined, admin);
  const none = r.body.items.find((p) => p.code === "np-none");
  assert.equal(none.priceSet, false);
  assert.equal(none.monthlyAvailable, false);
  assert.equal(r.body.items.find((p) => p.code === "free").priceSet, true);
});

test("assigning an unpriced plan to a new user is refused", async () => {
  const r = await req("/admin/users", "POST", { name: "Np User", email: "np-user@example.test", username: "npuser", plan: "np-none" }, admin);
  assert.equal(r.body.error, "price_not_set");
});
