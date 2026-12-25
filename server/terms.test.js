// Paid terms: month ends, early renewal, cycle change, choosing Free.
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
process.env.SQLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "usam-terms-")), "db.sqlite");
const { initDb, sequelize, User, Plan, Subscription, PaymentAttempt, OutboxMessage } = await import("./db.js");
const { default: app, routeDeps } = await import("./index.js");
const { addMonths, planTerm, openTerm } = await import("./terms.js");
const { publishedVersionId } = await import("./entitlements.js");
const { runPaymentMaintenance } = await import("./payments.js");

let server, base, n = 0;
const DAY = 86400_000;
const plans = {};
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
const iso = (d) => d.toISOString().slice(0, 10);
const member = () => User.create({ name: "M", username: `term${++n}`, email: `term${n}@example.test`, passwordHash: "x", persona: "launchpad" });
const running = (user, days, code = "pro", cycle = "monthly") =>
  Subscription.create({ UserId: user.id, PlanId: plans[code].id, billingCycle: cycle, status: "active", amountEgp: 99, startsAt: new Date(Date.now() - DAY), endsAt: new Date(Date.now() + days * DAY) });
const open = (user, code, cycle) => sequelize.transaction((t) => openTerm({ userId: user.id, planId: plans[code].id, cycle }, t));

test("month arithmetic stops at the last day of the month", () => {
  assert.equal(iso(addMonths(new Date("2027-01-31T10:00:00Z"), 1)), "2027-02-28");
  assert.equal(iso(addMonths(new Date("2028-01-31T10:00:00Z"), 1)), "2028-02-29");
  assert.equal(iso(addMonths(new Date("2027-08-31T10:00:00Z"), 1)), "2027-09-30");
  assert.equal(iso(addMonths(new Date("2028-02-29T10:00:00Z"), 12)), "2029-02-28");
  assert.equal(iso(addMonths(new Date("2026-12-15T10:00:00Z"), 1)), "2027-01-15");
});

test("planTerm: first term, early renewal, monthly to yearly", () => {
  const now = new Date("2027-01-10T00:00:00Z");
  assert.deepEqual(planTerm([], { cycle: "monthly", now }), { startsAt: now, endsAt: new Date("2027-02-10T00:00:00Z"), replace: true });
  const m = [{ billingCycle: "monthly", endsAt: new Date("2027-01-20T00:00:00Z") }];
  assert.deepEqual(planTerm(m, { cycle: "monthly", now }), {
    startsAt: new Date("2027-01-20T00:00:00Z"), endsAt: new Date("2027-02-20T00:00:00Z"), replace: false,
  });
  // Ten unused days are added to the year.
  assert.deepEqual(planTerm(m, { cycle: "yearly", now }), { startsAt: now, endsAt: new Date("2028-01-20T00:00:00Z"), replace: true });
});

test("an early renewal keeps the running term; another plan replaces it", async () => {
  const u = await member();
  const old = await running(u, 10);
  const term = await open(u, "pro", "monthly");
  assert.equal(term.startsAt.getTime(), old.endsAt.getTime());
  assert.equal(term.PlanVersionId, await publishedVersionId(plans.pro.id));
  assert.equal((await old.reload()).status, "active", "the paid days are kept");
  await open(u, "plus", "monthly");
  assert.equal((await old.reload()).status, "canceled");
});

test("a renewed member gets no reminder and no 'expired' email for the old term", async () => {
  const u = await member();
  const old = await running(u, 3);
  const renewal = await Subscription.create({ UserId: u.id, PlanId: plans.pro.id, billingCycle: "monthly", amountEgp: 99, ...(await open(u, "pro", "monthly")) });
  await runPaymentMaintenance(routeDeps);
  await old.update({ endsAt: new Date(Date.now() - 1000) });
  await runPaymentMaintenance(routeDeps);
  assert.equal((await old.reload()).status, "expired");
  assert.equal((await renewal.reload()).status, "active");
  const mails = (await OutboxMessage.findAll({ where: { kind: "email" } })).filter((m) => m.payload.includes(u.email));
  assert.equal(mails.length, 0);
});

test("choosing Free during a paid term keeps the term and stops the renewal", async () => {
  const req = async (route, method, body, cookie) => {
    const r = await fetch(`${base}/api/v1${route}`, {
      method,
      headers: { "Content-Type": "application/json", "Idempotency-Key": "free-later-key-000001", ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json(), cookie: r.headers.get("set-cookie")?.split(";")[0] };
  };
  const { cookie } = await signupLogin(req, { name: "Free Later", email: "free-later@example.test", password: "abcdef1234", persona: "launchpad" });
  const u = await User.findOne({ where: { email: "free-later@example.test" } });
  const sub = await running(u, 12);
  const { status, body } = await req("/subscriptions", "POST", { planCode: "free", billingCycle: "monthly" }, cookie);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(new Date(body.cancelsAt).getTime(), sub.endsAt.getTime());
  await sub.reload();
  assert.equal(sub.status, "active");
  assert.ok(sub.canceledAt);
  assert.equal(await Subscription.count({ where: { UserId: u.id } }), 1, "no Free row beside the paid one");
  assert.equal(await PaymentAttempt.count({ where: { UserId: u.id } }), 0);
});
