// Admin billing (spec 7 item 9): plan archive rules, comp with two-person approval,
// extend and cancel, the all-status subscription list, printable receipts,
// the revenue report and audited CSV exports. The payment provider is never called.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-admbill-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Plan, Subscription, PaymentAttempt, ApprovalRequest, AuditLog } = await import("./db.js");
const { escapeHtml } = await import("./routes/admin-billing.js");
const { default: app } = await import("./index.js");

let server, base;
const cookies = {};
const ids = {};
async function raw(route, method = "GET", body, cookie, headers = {}) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: method === "GET" || body === undefined ? undefined : JSON.stringify(body),
  });
  return r;
}
async function req(route, method = "GET", body, cookie) {
  const r = await raw(route, method, body, cookie);
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function signup(email, role, name) {
  const r = await signupLogin(req, { name: name || "User " + email, email, password: "abcdef1234", persona: "launchpad" });
  if (role) await User.update({ role }, { where: { email } });
  return r.cookie;
}
const A = (route, method = "GET", body) => req(route, method, body, cookies.admin);
const S = (route, method = "GET", body) => req(route, method, body, cookies.super);
const REASON = "bank transfer confirmed by finance";
const NO_ROW = "00000000-0000-4000-8000-000000000000";
const daysAgo = (n) => new Date(Date.now() - n * 86400_000);
const lastAudit = (action) => AuditLog.findOne({ where: { action }, order: [["createdAt", "DESC"]] });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  cookies.member = await signup("bill-member@example.test");
  cookies.other = await signup("bill-other@example.test");
  cookies.admin = await signup("bill-admin@example.test", "admin");
  cookies.super = await signup("bill-super@example.test", "super_admin");
  cookies.super2 = await signup("bill-super2@example.test", "super_admin");
  for (const k of ["member", "other", "admin", "super"]) {
    const email = { member: "bill-member", other: "bill-other", admin: "bill-admin", super: "bill-super" }[k] + "@example.test";
    ids[k] = (await User.findOne({ where: { email } })).id;
  }
  ids.evil = (await User.findOne({ where: { email: "bill-member@example.test" } })).id;
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

const mkPlan = (code, over = {}) =>
  Plan.create({ code, nameAr: "خطة " + code, nameEn: "Plan " + code, monthlyEgp: 100, yearlyEgp: 1000, active: true, ...over });
const mkSub = (UserId, plan, over = {}) =>
  Subscription.create({ UserId, PlanId: plan.id, billingCycle: "monthly", status: "active", amountEgp: plan.monthlyEgp, ...over });
let keySeq = 0;
const mkPay = (UserId, sub, over = {}) =>
  PaymentAttempt.create({ UserId, SubscriptionId: sub?.id, idempotencyKey: `bill-${++keySeq}-${Math.random()}`, amountEgp: 100, status: "paid", ...over });

test("every billing route is admin only: anonymous 401, member 403", async () => {
  const routes = [
    ["POST", `/admin/plans/${NO_ROW}/archive`, { reason: REASON }],
    ["POST", `/admin/plans/${NO_ROW}/restore`, { reason: REASON }],
    ["POST", "/admin/subscriptions/comp", { userId: NO_ROW, planCode: "x", reason: REASON }],
    ["POST", `/admin/subscriptions/${NO_ROW}/extend`, { days: 5, reason: REASON }],
    ["POST", `/admin/subscriptions/${NO_ROW}/cancel`, { reason: REASON }],
    ["GET", "/admin/subscriptions?status=active"],
    ["GET", `/admin/payments/${NO_ROW}/receipt.html`],
    ["GET", "/admin/reports/revenue"],
    ["GET", "/admin/reports/revenue?format=csv&reason=" + encodeURIComponent(REASON)],
  ];
  for (const [m, p, b] of routes) {
    assert.equal((await req(p, m, b)).status, 401, `${m} ${p} anonymous`);
    assert.equal((await req(p, m, b, cookies.member)).status, 403, `${m} ${p} member`);
  }
  assert.equal((await req(`/payments/${NO_ROW}/receipt.html`)).status, 401);
});

test("archive: needs a reason, hides the plan from sale, existing subscribers keep it, audit has before/after/ip/request id", async () => {
  const plan = await mkPlan("arch-a");
  const sub = await mkSub(ids.other, plan, { endsAt: new Date(Date.now() + 20 * 86400_000), startsAt: new Date() });
  assert.equal((await A(`/admin/plans/${plan.id}/archive`, "POST", {})).status, 400);
  const ok = await A(`/admin/plans/${plan.id}/archive`, "POST", { reason: REASON });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.archived, true);
  assert.equal(ok.body.subscribersKept, 1);
  assert.equal((await A(`/admin/plans/${plan.id}/archive`, "POST", { reason: REASON })).status, 409);
  assert.equal((await A(`/admin/plans/${NO_ROW}/archive`, "POST", { reason: REASON })).status, 404);

  const shop = await req("/plans");
  assert.ok(!shop.body.items.some((p) => p.code === "arch-a"), "not for sale");
  const buy = await req("/subscriptions", "POST", { planCode: "arch-a", billingCycle: "monthly" }, cookies.member);
  assert.equal(buy.status, 400);
  assert.equal(buy.body.error ?? buy.body.code ?? "invalid_plan", "invalid_plan");

  const kept = await Subscription.findByPk(sub.id);
  assert.equal(kept.status, "active");
  assert.equal(kept.PlanId, plan.id);
  const billing = await req("/billing", "GET", undefined, cookies.other);
  assert.equal(billing.body.subscription.plan.code, "arch-a");
  const adminList = await A("/admin/plans");
  assert.equal(adminList.body.items.find((p) => p.code === "arch-a").active, false);

  const row = await lastAudit("archive_plan");
  const d = JSON.parse(row.details);
  assert.equal(d.before.active, true);
  assert.equal(d.after.active, false);
  assert.equal(d.reason, REASON);
  assert.ok(d.ip);
  assert.ok(d.requestId);
  assert.equal(row.UserId, ids.admin);

  assert.equal((await A(`/admin/plans/${plan.id}/restore`, "POST", { reason: REASON })).status, 200);
  assert.equal((await A(`/admin/plans/${plan.id}/restore`, "POST", { reason: REASON })).status, 409);
  assert.ok((await req("/plans")).body.items.some((p) => p.code === "arch-a"));
});

test("plan create and edit are audited with before/after", async () => {
  const made = await A("/admin/plans", "POST", { code: "edit-me", nameAr: "تجريبي", nameEn: "Edit me", monthlyEgp: 50, yearlyEgp: 500 });
  assert.equal(made.status, 201);
  const c = JSON.parse((await lastAudit("create_plan")).details);
  assert.equal(c.before, null);
  assert.equal(c.after.code, "edit-me");
  assert.equal((await A(`/admin/plans/${made.body.id}`, "PATCH", { monthlyEgp: 75 })).status, 200);
  const u = JSON.parse((await lastAudit("update_plan")).details);
  assert.equal(u.before.monthlyEgp, 50);
  assert.equal(u.after.monthlyEgp, 75);
  assert.ok(u.requestId);
});

test("comp: free plan acts at once, a PAID plan needs a different super_admin", async () => {
  await mkPlan("comp-unpriced", { monthlyEgp: 0, yearlyEgp: 0 });
  // The free plan is the seeded one (code "free"); a 0-priced plan with another code has NO price.
  assert.equal((await A("/admin/subscriptions/comp", "POST", { userId: ids.member, planCode: "comp-unpriced", reason: REASON })).body.error, "price_not_set");
  const paid = await mkPlan("comp-paid", { monthlyEgp: 200, yearlyEgp: 2000 });
  const body = (planCode, extra = {}) => ({ userId: ids.member, planCode, reason: REASON, ...extra });

  assert.equal((await A("/admin/subscriptions/comp", "POST", { ...body("free"), reason: "short" })).status, 400);
  assert.equal((await A("/admin/subscriptions/comp", "POST", body("nope"))).status, 400);
  assert.equal((await A("/admin/subscriptions/comp", "POST", { ...body("free"), userId: NO_ROW })).status, 404);
  assert.equal((await A("/admin/subscriptions/comp", "POST", { ...body("free"), months: 99 })).status, 400);

  const f = await A("/admin/subscriptions/comp", "POST", body("free"));
  assert.equal(f.status, 201);
  const fs1 = await Subscription.findByPk(f.body.id);
  assert.equal(fs1.status, "free");
  assert.equal(fs1.provider, "comp");
  assert.equal(JSON.parse((await lastAudit("comp_plan")).details).reason, REASON);

  // Paid: only a request is filed.
  const before = await Subscription.count({ where: { PlanId: paid.id } });
  const ask = await A("/admin/subscriptions/comp", "POST", body("comp-paid", { months: 3 }));
  assert.equal(ask.status, 201);
  assert.equal(ask.body.status, "pending");
  assert.equal(await Subscription.count({ where: { PlanId: paid.id } }), before, "nothing granted yet");
  const dup = await A("/admin/subscriptions/comp", "POST", body("comp-paid"));
  assert.equal(dup.status, 409);

  // The admin who asked cannot decide; an admin cannot approve a comp at all; the same super_admin cannot self-approve.
  assert.equal((await A(`/admin/approvals/${ask.body.id}/approve`, "POST", {})).status, 403);
  const own = await S("/admin/subscriptions/comp", "POST", body("comp-paid", { userId: ids.other }));
  assert.equal(own.status, 201);
  assert.equal((await S(`/admin/approvals/${own.body.id}/approve`, "POST", {})).status, 403);
  assert.equal(await Subscription.count({ where: { PlanId: paid.id } }), before);

  const done = await req(`/admin/approvals/${ask.body.id}/approve`, "POST", {}, cookies.super);
  assert.equal(done.status, 200);
  const granted = await Subscription.findByPk(done.body.subscriptionId);
  assert.equal(granted.status, "active");
  assert.equal(granted.provider, "comp");
  assert.equal(granted.amountEgp, 0);
  assert.equal(granted.UserId, ids.member);
  assert.ok(granted.endsAt > new Date(Date.now() + 80 * 86400_000));
  assert.ok((await ApprovalRequest.findByPk(ask.body.id)).executedAt);
  const row = JSON.parse((await lastAudit("comp_plan")).details);
  assert.equal(row.approver, ids.super);
  assert.equal(row.requester, ids.admin);
  assert.ok(row.ip && row.requestId);
  // Approving twice does nothing more.
  assert.equal((await S(`/admin/approvals/${ask.body.id}/approve`, "POST", {})).status, 409);
  assert.equal((await req(`/admin/approvals/${ask.body.id}/approve`, "POST", {}, cookies.super2)).status, 409);
  assert.equal(await Subscription.count({ where: { PlanId: paid.id, UserId: ids.member } }), 1);
});

test("extend and cancel are validated, audited and change the subscription", async () => {
  const plan = await mkPlan("ext-a");
  const end = new Date(Date.now() + 10 * 86400_000);
  const sub = await mkSub(ids.other, plan, { startsAt: new Date(), endsAt: end });
  assert.equal((await A(`/admin/subscriptions/${sub.id}/extend`, "POST", { days: 0, reason: REASON })).status, 400);
  assert.equal((await A(`/admin/subscriptions/${sub.id}/extend`, "POST", { days: 5 })).status, 400);
  assert.equal((await A(`/admin/subscriptions/${NO_ROW}/extend`, "POST", { days: 5, reason: REASON })).status, 404);
  const ext = await A(`/admin/subscriptions/${sub.id}/extend`, "POST", { days: 30, reason: REASON });
  assert.equal(ext.status, 200);
  const after = await Subscription.findByPk(sub.id);
  assert.equal(Math.round((after.endsAt - end) / 86400_000), 30);
  const d = JSON.parse((await lastAudit("extend_subscription")).details);
  assert.equal(new Date(d.before.endsAt).getTime(), end.getTime());
  assert.equal(d.days, 30);
  assert.ok(d.ip && d.requestId);

  // Expired sub comes back when extended.
  const old = await mkSub(ids.other, plan, { status: "expired", startsAt: daysAgo(60), endsAt: daysAgo(5) });
  assert.equal((await A(`/admin/subscriptions/${old.id}/extend`, "POST", { days: 10, reason: REASON })).status, 200);
  assert.equal((await Subscription.findByPk(old.id)).status, "active");

  assert.equal((await A(`/admin/subscriptions/${sub.id}/cancel`, "POST", {})).status, 400);
  // Cancel at term end keeps the status until the term runs out.
  const soft = await A(`/admin/subscriptions/${sub.id}/cancel`, "POST", { reason: REASON, immediate: false });
  assert.equal(soft.status, 200);
  assert.equal(soft.body.status, "active");
  assert.ok(soft.body.canceledAt);
  const hard = await A(`/admin/subscriptions/${sub.id}/cancel`, "POST", { reason: REASON });
  assert.equal(hard.status, 200);
  assert.equal(hard.body.status, "canceled");
  const c = JSON.parse((await lastAudit("cancel_subscription")).details);
  assert.equal(c.before.status, "active");
  assert.equal(c.after.status, "canceled");
  // A canceled subscription cannot be canceled or extended again.
  assert.equal((await A(`/admin/subscriptions/${sub.id}/cancel`, "POST", { reason: REASON })).status, 409);
  assert.equal((await A(`/admin/subscriptions/${sub.id}/extend`, "POST", { days: 5, reason: REASON })).status, 409);
});

test("subscription list shows every status, filters by status, plan, user and dates, and paginates", async () => {
  const p1 = await mkPlan("list-a");
  const p2 = await mkPlan("list-b");
  const named = await signup("bill-zed@example.test", null, "Zedlist Person");
  assert.ok(named);
  const zed = (await User.findOne({ where: { email: "bill-zed@example.test" } })).id;
  const statuses = ["free", "pending_payment", "active", "past_due", "canceled", "expired"];
  for (const [i, st] of statuses.entries()) await mkSub(zed, p1, { status: st, createdAt: daysAgo(100 + i) });
  await mkSub(ids.other, p2, { status: "active", createdAt: daysAgo(3) });

  const all = await A("/admin/subscriptions?plan=list-a&pageSize=100");
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.items.map((s) => s.status).sort(), [...statuses].sort());
  assert.equal(all.body.total, 6);
  for (const st of statuses) {
    const one = await A(`/admin/subscriptions?plan=list-a&status=${st}`);
    assert.equal(one.body.total, 1, st);
    assert.equal(one.body.items[0].status, st);
  }
  assert.equal((await A("/admin/subscriptions?status=bogus")).status, 400);
  assert.equal((await A("/admin/subscriptions?from=yesterday")).status, 400);
  assert.equal((await A("/admin/subscriptions?plan=list-b")).body.total, 1);
  assert.equal((await A("/admin/subscriptions?q=Zedlist")).body.total, 6);
  assert.equal((await A("/admin/subscriptions?q=Zedlist&plan=list-b")).body.total, 0);
  const iso = (d) => d.toISOString().slice(0, 10);
  assert.equal((await A(`/admin/subscriptions?plan=list-a&from=${iso(daysAgo(103))}&to=${iso(daysAgo(101))}`)).body.total, 3);
  const pg = await A("/admin/subscriptions?plan=list-a&pageSize=4&page=2");
  assert.equal(pg.body.items.length, 2);
  assert.equal(pg.body.totalPages, 2);
  // Emails are masked for admin, shown to super_admin; email search is super_admin only.
  assert.match(pg.body.items[0].user.email, /^b\*\*\*@/);
  const sup = await S("/admin/subscriptions?plan=list-b");
  assert.equal(sup.body.items[0].user.email, "bill-other@example.test");
  assert.equal((await A("/admin/subscriptions?q=bill-zed@example")).body.total, 0);
  assert.equal((await S("/admin/subscriptions?q=bill-zed@example")).body.total, 6);
  // No filter: the original pending-only keyset list still answers.
  const legacy = await A("/admin/subscriptions");
  assert.ok("hasMore" in legacy.body);
  assert.ok(legacy.body.items.every((s) => s.status === "pending_payment"));
});

test("receipts: escaped output, RTL print CSS, no external assets, admin or own payment only", async () => {
  const evilName = `<script>alert(1)</script> "x" & <img src=//evil.test/a.png>`;
  await signup("bill-evil@example.test", null, evilName);
  const evil = await User.findOne({ where: { email: "bill-evil@example.test" } });
  const evilCookie = (await req("/auth/login", "POST", { email: "bill-evil@example.test", password: "abcdef1234" })).cookie;
  const plan = await mkPlan("rcpt-a", { nameEn: "<b>Gold</b>", nameAr: "ذهبي <i>" });
  const sub = await mkSub(evil.id, plan);
  const pay = await mkPay(evil.id, sub, { amountEgp: 250, refundedAmountEgp: 50, merchantOrderId: "m-<x>-1", providerTransactionId: "tx<1>" });

  const adm = await raw(`/admin/payments/${pay.id}/receipt.html`, "GET", undefined, cookies.admin);
  assert.equal(adm.status, 200);
  assert.match(adm.headers.get("content-type"), /text\/html/);
  assert.match(adm.headers.get("content-security-policy"), /default-src 'none'/);
  const html = await adm.text();
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /@media print/);
  assert.ok(!html.includes("<script"), "no script tag");
  assert.ok(!html.includes("<img"), "no img tag");
  assert.ok(!html.includes("<b>Gold"), "plan name escaped");
  assert.ok(html.includes(escapeHtml(evilName)));
  assert.ok(html.includes("&lt;b&gt;Gold&lt;/b&gt;"));
  assert.ok(html.includes("m-&lt;x&gt;-1"));
  assert.ok(!/<[^>]*\b(src|href)=/i.test(html) && !/url\(/i.test(html), "no external assets");
  assert.ok(!/https?:\/\//i.test(html));
  assert.ok(html.includes("200 EGP"), "net amount");

  const mine = await raw(`/payments/${pay.id}/receipt.html`, "GET", undefined, evilCookie);
  assert.equal(mine.status, 200);
  const own = await mine.text();
  assert.ok(!own.includes("m-&lt;x&gt;-1"), "member copy hides provider refs");
  assert.equal((await raw(`/payments/${pay.id}/receipt.html`, "GET", undefined, cookies.other)).status, 404);
  const open = await mkPay(evil.id, sub, { status: "pending" });
  assert.equal((await raw(`/payments/${open.id}/receipt.html`, "GET", undefined, evilCookie)).status, 409);
  assert.equal((await raw(`/admin/payments/${NO_ROW}/receipt.html`, "GET", undefined, cookies.admin)).status, 404);
});

test("revenue report: numbers on seeded data, by day, month and plan, refunds, counts", async () => {
  await PaymentAttempt.destroy({ where: {} });
  const a = await mkPlan("rev-a");
  const b = await mkPlan("rev-b");
  const sa = await mkSub(ids.member, a);
  const sb = await mkSub(ids.other, b);
  const day1 = new Date("2031-03-10T10:00:00Z");
  const day2 = new Date("2031-03-11T10:00:00Z");
  const apr = new Date("2031-04-02T10:00:00Z");
  await mkPay(ids.member, sa, { amountEgp: 100, createdAt: day1 });
  await mkPay(ids.member, sa, { amountEgp: 300, createdAt: day1 });
  await mkPay(ids.other, sb, { amountEgp: 500, createdAt: day2, status: "refunded", refundedAmountEgp: 500, refundedAt: day2 });
  await mkPay(ids.other, sb, { amountEgp: 200, createdAt: apr, refundedAmountEgp: 50, refundedAt: apr });
  await mkPay(ids.other, sb, { amountEgp: 999, createdAt: day1, status: "failed" });
  await mkPay(ids.other, sb, { amountEgp: 888, createdAt: new Date("2031-06-01T00:00:00Z") });

  const r = await A("/admin/reports/revenue?from=2031-03-01&to=2031-04-30&group=day");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.totals, { grossEgp: 1100, refundedEgp: 550, netEgp: 550, count: 4, refundCount: 2 });
  assert.deepEqual(r.body.series.map((s) => [s.period, s.grossEgp, s.refundedEgp, s.count]), [
    ["2031-03-10", 400, 0, 2],
    ["2031-03-11", 500, 500, 1],
    ["2031-04-02", 200, 50, 1],
  ]);
  const plans = Object.fromEntries(r.body.byPlan.map((p) => [p.planCode, p]));
  assert.deepEqual([plans["rev-a"].grossEgp, plans["rev-a"].netEgp, plans["rev-a"].count], [400, 400, 2]);
  assert.deepEqual([plans["rev-b"].grossEgp, plans["rev-b"].refundedEgp, plans["rev-b"].netEgp, plans["rev-b"].refundCount], [700, 550, 150, 2]);

  const m = await A("/admin/reports/revenue?from=2031-03-01&to=2031-04-30&group=month");
  assert.deepEqual(m.body.series.map((s) => [s.period, s.grossEgp, s.refundedEgp, s.netEgp]), [
    ["2031-03", 900, 500, 400],
    ["2031-04", 200, 50, 150],
  ]);
  assert.equal((await A("/admin/reports/revenue?from=2031-05-01&to=2031-04-01")).status, 400);
  assert.equal((await A("/admin/reports/revenue?from=2020-01-01&to=2031-04-01")).status, 400);
  const empty = await A("/admin/reports/revenue?from=2040-01-01&to=2040-01-31");
  assert.deepEqual(empty.body.totals, { grossEgp: 0, refundedEgp: 0, netEgp: 0, count: 0, refundCount: 0 });
});

test("CSV: needs a reason, strips formula starts, is audited with the reason", async () => {
  const name = "=HYPERLINK(\"http://evil.test\")";
  await signup("bill-csv@example.test", null, name);
  const u = await User.findOne({ where: { email: "bill-csv@example.test" } });
  const plan = await mkPlan("csv-a");
  await mkSub(u.id, plan);
  const route = "/admin/subscriptions?plan=csv-a&format=csv";
  assert.equal((await A(route)).status, 400);
  assert.equal((await A(route + "&reason=short")).status, 400);
  const res = await raw(route + "&reason=" + encodeURIComponent(REASON), "GET", undefined, cookies.admin);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/csv/);
  const text = await res.text();
  assert.ok(text.includes(`"'=HYPERLINK(""http://evil.test"")"`), text);
  assert.ok(!/^=/m.test(text) && !text.includes(",=HYPERLINK"));
  assert.ok(!text.includes("bill-csv@example.test"), "no email in the file");
  const row = JSON.parse((await lastAudit("export_subscriptions")).details);
  assert.equal(row.reason, REASON);
  assert.equal(row.rows, 1);
  assert.ok(row.ip && row.requestId);

  assert.equal((await A("/admin/reports/revenue?format=csv")).status, 400);
  const rev = await raw("/admin/reports/revenue?format=csv&reason=" + encodeURIComponent(REASON), "GET", undefined, cookies.admin);
  assert.equal(rev.status, 200);
  assert.ok((await rev.text()).startsWith("section,key,grossEgp"));
  assert.equal(JSON.parse((await lastAudit("export_revenue")).details).reason, REASON);
});

test("receipts are bilingual: Arabic RTL page with an English line for every label, LTR English lines, print CSS, never cached", async () => {
  const m = await User.findOne({ where: { email: "bill-member@example.test" } });
  const memberCookie = (await req("/auth/login", "POST", { email: "bill-member@example.test", password: "abcdef1234" })).cookie;
  const plan = await mkPlan("rcpt-b", { nameEn: "Gold B", nameAr: "ذهبي ب" });
  const sub = await mkSub(m.id, plan);
  const pay = await mkPay(m.id, sub, { amountEgp: 300, refundedAmountEgp: 100, status: "refunded" });
  for (const [cookie, path] of [[cookies.admin, `/admin/payments/${pay.id}/receipt.html`], [memberCookie, `/payments/${pay.id}/receipt.html`]]) {
    const r = await raw(path, "GET", undefined, cookie);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.match(r.headers.get("content-type"), /charset=utf-8/);
    const html = await r.text();
    for (const [ar, en] of [["رقم الإيصال", "Receipt no."], ["التاريخ", "Date"], ["العضو", "Member"], ["المبلغ", "Amount"], ["المبلغ المسترد", "Refunded"], ["الصافي", "Net"], ["الحالة", "Status"]]) {
      assert.ok(html.includes(ar), `Arabic label ${ar}`);
      assert.ok(html.includes(en), `English label ${en}`);
    }
    assert.match(html, /\.en\{[^}]*direction:ltr/, "English lines are left-to-right inside the RTL page");
    assert.match(html, /<meta charset="utf-8">/);
    assert.match(html, /@page\{margin/);
    assert.ok(html.includes("300 EGP") && html.includes("100 EGP") && html.includes("200 EGP"), "amount, refunded, net");
    assert.ok(html.includes("Gold B") && html.includes("ذهبي ب"));
  }
  assert.equal((await raw(`/admin/payments/${pay.id}/receipt.html`, "GET", undefined, memberCookie)).status, 403, "a member cannot open the admin receipt");
});
