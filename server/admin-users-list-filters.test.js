// GET /admin/users filters used by the Users page: persona, plan, join date
// range (additive to the older role / status / emailVerified / tag filters).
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-ulist-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Plan, Subscription } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base, adminCookie;
const ids = {};
async function req(route, cookie) {
  const r = await fetch(base + "/api/v1" + route, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const post = async (route, body) => {
  const r = await fetch(base + "/api/v1" + route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
};

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  const rq = (route, method, body) => (method === "POST" ? post(route, body) : req(route));
  for (const key of ["boss", "hr", "plain"]) {
    const email = `${key}@example.test`;
    const r = await signupLogin(rq, { name: `List ${key}`, email, password: "abcdef1234", persona: "launchpad" });
    if (key === "boss") adminCookie = r.cookie;
    ids[key] = (await User.findOne({ where: { email } })).id;
  }
  await User.update({ role: "admin" }, { where: { id: ids.boss } });
  await User.update({ persona: "hrconnect" }, { where: { id: ids.hr } });
  await User.update({ createdAt: new Date("2020-03-10T12:00:00Z") }, { where: { id: ids.plain } });
  const [plan] = await Plan.findOrCreate({ where: { code: "gold" }, defaults: { nameAr: "ذهبي", nameEn: "Gold", monthlyEgp: 10, yearlyEgp: 100 } });
  await Subscription.create({ UserId: ids.hr, PlanId: plan.id, billingCycle: "monthly", status: "active", amountEgp: 10, provider: "admin", startsAt: new Date() });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

const list = async (qs) => (await req(`/admin/users?${qs}`, adminCookie)).body.items.map((u) => u.id);

test("persona filter", async () => {
  assert.deepEqual(await list("persona=hrconnect"), [ids.hr]);
  assert.ok((await list("persona=launchpad")).includes(ids.plain));
  // An unknown value is ignored, not an error.
  assert.ok((await list("persona=nope")).length >= 3);
});

test("plan filter uses active or free subscriptions only", async () => {
  assert.deepEqual(await list("plan=gold"), [ids.hr]);
  assert.deepEqual(await list("plan=missing"), []);
});

test("join date range is inclusive and ignores a malformed date", async () => {
  assert.deepEqual(await list("joinFrom=2020-03-10&joinTo=2020-03-10"), [ids.plain]);
  assert.deepEqual(await list("joinTo=2020-03-09"), []);
  assert.ok((await list("joinFrom=2020-03-11")).includes(ids.hr));
  assert.ok((await list("joinFrom=garbage")).length >= 3);
});

test("a member cannot use the list", async () => {
  assert.equal((await req("/admin/users?persona=hrconnect")).status, 401);
});
