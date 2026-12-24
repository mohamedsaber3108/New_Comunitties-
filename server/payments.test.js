// Payment lifecycle tests against a MOCK MPGS gateway (server/mpgs-mock.js):
// a local http server, no real network, no real credentials.
//
// HONESTY NOTE: the mock is shaped after the public MPGS REST API. These tests
// prove OUR logic (auth header, session payload, server-side order retrieval,
// amount/currency/order-id checks, idempotency, refunds, reconcile). They do
// NOT prove the live gateway of Bank of Alexandria accepts our requests; that
// needs the bank's test merchant (see DEPLOY.md, "Bank of Alexandria card
// payments (MPGS)").
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { startMockGateway, mockGatewayEnv, MOCK_MERCHANT, MOCK_PASSWORD, MOCK_NOTIFY_SECRET } from "./mpgs-mock.js";

process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const gw = await startMockGateway();
Object.assign(process.env, mockGatewayEnv(gw));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-pay-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Subscription, PaymentAttempt, PaymentRefund, WebhookEvent, OutboxMessage, ApprovalRequest, AuditLog, Plan } =
  await import("./db.js");
const { Op } = await import("sequelize");
const { runPaymentMaintenance } = await import("./payments.js");
const { config } = await import("./config.js");
const { default: app, routeDeps } = await import("./index.js");

let server, base, memberCookie, adminCookie, admin2Cookie;
const realFetch = globalThis.fetch;

async function req(route, method = "GET", body, cookie, headers = {}) {
  const r = await realFetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), headers: r.headers, cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function signup(email) {
  return (await signupLogin(req, { name: "Pay " + email, email, password: "abcdef1234", persona: "launchpad" })).cookie;
}
async function startPaidSubscription(cookie, key, planCode = "plus", billingCycle = "monthly") {
  const r = await realFetch(base + "/api/v1/subscriptions", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, "Idempotency-Key": key },
    body: JSON.stringify({ planCode, billingCycle }),
  });
  return { status: r.status, body: await r.json() };
}
const session = (cookie, attemptId) => req(`/payments/checkout/${attemptId}`, "POST", {}, cookie);
const ret = (cookie, attemptId) => req(`/payments/mpgs/return/${attemptId}`, "POST", {}, cookie);
const notify = (orderId, { secret = MOCK_NOTIFY_SECRET, id } = {}) =>
  req("/payments/mpgs/notify", "POST", { order: { id: orderId, status: "CAPTURED" }, result: "SUCCESS" }, undefined, {
    ...(secret ? { "X-Notification-Secret": secret } : {}),
    ...(id ? { "X-Notification-Id": id } : {}),
  });

// A member with a pending paid subscription whose gateway session exists.
let counter = 0;
async function newAttempt(label) {
  const email = `${label}-${++counter}@example.test`;
  const cookie = await signup(email);
  const started = await startPaidSubscription(cookie, `pay-key-${label}-${counter}-000000`);
  assert.equal(started.status, 202);
  const attemptId = started.body.paymentAttemptId;
  assert.equal((await session(cookie, attemptId)).status, 200);
  const attempt = await PaymentAttempt.findByPk(attemptId);
  return { cookie, email, attemptId, subId: attempt.SubscriptionId };
}
const subStatus = async (id) => (await Subscription.findByPk(id)).status;
async function paidAttemptFor(label) {
  const a = await newAttempt(label);
  gw.pay(a.attemptId);
  const r = await ret(a.cookie, a.attemptId);
  assert.equal(r.body.state, "paid");
  return a;
}
// Two-person refund: one admin requests, a different admin approves.
async function refundVia(attemptId, body) {
  const asked = await req(`/admin/payments/${attemptId}/refund`, "POST", { reason: "customer asked for money back", ...body }, adminCookie);
  if (asked.status !== 201) return asked;
  return req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
}
const refundPuts = () => gw.callsTo(/^PUT .*\/transaction\/rf-/);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  memberCookie = await signup("payer@example.test");
  adminCookie = await signup("payadmin@example.test");
  await User.update({ role: "admin" }, { where: { email: "payadmin@example.test" } });
  admin2Cookie = await signup("payadmin2@example.test");
  await User.update({ role: "admin" }, { where: { email: "payadmin2@example.test" } });
});
after(async () => {
  server.close();
  await gw.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

// ---- Session ---------------------------------------------------------------
test("paid checkout: our page URL comes back, the session payload is exact, nothing is activated", async () => {
  const cfg = await req("/payments/config");
  assert.deepEqual(cfg.body, { provider: "mpgs", enabled: true, configured: true, currency: "EGP" });
  const r = await startPaidSubscription(memberCookie, "pay-key-000000001");
  assert.equal(r.status, 202);
  assert.equal(r.body.status, "pending_payment");
  assert.equal(r.body.amountEgp, 149, "price comes from the Plan row, not the client");
  const id = r.body.paymentAttemptId;
  assert.equal(r.body.checkout.checkoutUrl, `/pay/${id}`);

  const s = await session(memberCookie, id);
  assert.equal(s.status, 200);
  assert.match(s.body.sessionId, /^SESSION/);
  assert.equal(s.body.merchant, MOCK_MERCHANT);
  assert.equal(s.body.orderId, id);
  assert.equal(s.body.scriptUrl, `${gw.url}/static/checkout/checkout.min.js`);
  assert.ok(!JSON.stringify(s.body).includes(MOCK_PASSWORD), "the API password never reaches the browser");

  const call = gw.callsTo(/^POST .*\/session$/).at(-1);
  assert.match(call.path, /^\/api\/rest\/version\/100\/merchant\/TESTUSAM\/session$/);
  assert.equal(call.auth, `Basic ${Buffer.from(`merchant.${MOCK_MERCHANT}:${MOCK_PASSWORD}`).toString("base64")}`);
  assert.equal(call.body.apiOperation, "INITIATE_CHECKOUT");
  assert.equal(call.body.checkoutMode, "WEBSITE");
  assert.equal(call.body.interaction.operation, "PURCHASE");
  assert.equal(call.body.order.id, id, "order id is our payment id");
  assert.equal(call.body.order.amount, "149.00");
  assert.equal(call.body.order.currency, "EGP");
  assert.equal(call.body.interaction.returnUrl, `${config.appOrigin}/pay/return?attempt=${id}`);
  assert.ok(call.body.interaction.cancelUrl.includes("cancelled=1"));

  assert.equal((await req("/billing", "GET", null, memberCookie)).body.subscription.status, "pending_payment");
  assert.equal((await req("/perks", "GET", null, memberCookie)).body.access.eligible, false);
  const row = await PaymentAttempt.findByPk(id);
  assert.equal(row.provider, "mpgs");
  assert.equal(row.merchantOrderId, id);
  assert.equal(row.providerSessionId, s.body.sessionId);
});

test("an older API version uses CREATE_CHECKOUT_SESSION and returns the successIndicator", async () => {
  const mpgs = (await import("./mpgs.js")).default;
  assert.equal(mpgs.sessionOperation("61"), "CREATE_CHECKOUT_SESSION");
  assert.equal(mpgs.sessionOperation("62"), "INITIATE_CHECKOUT");
  const was = config.mpgs.apiVersion;
  config.mpgs.apiVersion = "57";
  try {
    const a = await newAttempt("v57");
    const s = await session(a.cookie, a.attemptId);
    assert.match(s.body.successIndicator, /^ind/);
    assert.equal(gw.callsTo(/^POST .*version\/57\/.*\/session$/).at(-1).body.apiOperation, "CREATE_CHECKOUT_SESSION");
  } finally {
    config.mpgs.apiVersion = was;
  }
});

test("replaying the same idempotency key reuses the attempt: one payment row, no duplicate activation", async () => {
  const again = await startPaidSubscription(memberCookie, "pay-key-000000001");
  assert.equal(again.status, 202);
  const id = again.body.paymentAttemptId;
  assert.equal(again.body.checkout?.checkoutUrl, `/pay/${id}`);
  assert.equal(await PaymentAttempt.count({ where: { idempotencyKey: "pay-key-000000001" } }), 1);
  // A second session for the same attempt is fine and still the same order id.
  assert.equal((await session(memberCookie, id)).status, 200);
  assert.equal(gw.callsTo(/^POST .*\/session$/).at(-1).body.order.id, id);
  // Someone else's attempt, a bad id, and an anonymous call.
  const other = await signup("not-owner@example.test");
  assert.equal((await session(other, id)).status, 404);
  assert.equal((await ret(other, id)).status, 404);
  assert.equal((await session(memberCookie, "not-a-uuid")).status, 404);
  assert.equal((await req(`/payments/checkout/${id}`, "POST", {})).status, 401);
});

test("with the provider live, manual activation is super_admin only", async () => {
  const attempt = await PaymentAttempt.findOne({ where: { idempotencyKey: "pay-key-000000001" } });
  const url = `/admin/subscriptions/${attempt.SubscriptionId}/activate`;
  const denied = await req(url, "PATCH", { confirmed: true }, adminCookie);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error, "super_admin_required");
  assert.equal(await subStatus(attempt.SubscriptionId), "pending_payment");
});

// ---- Payments off ------------------------------------------------------------
test("payments not enabled: checkout answers payments_not_enabled and nothing talks to the gateway", async () => {
  const a = await newAttempt("off");
  const callsBefore = gw.calls.length;
  const saved = { enabled: config.mpgs.enabled };
  config.mpgs.enabled = false;
  try {
    const s = await session(a.cookie, a.attemptId);
    assert.equal(s.status, 202);
    assert.equal(s.body.configured, false);
    assert.equal(s.body.message, "payments_not_enabled");
    const rr = await ret(a.cookie, a.attemptId);
    assert.equal(rr.status, 202);
    assert.equal(rr.body.message, "payments_not_enabled");
    const n = await notify(a.attemptId);
    assert.equal(n.status, 503);
    assert.equal(n.body.error, "payments_not_enabled");
    assert.equal((await req("/payments/config")).body.enabled, false);
    assert.equal((await req("/billing", "GET", null, a.cookie)).body.paymentsConfigured, false);
  } finally {
    config.mpgs.enabled = saved.enabled;
  }
  assert.equal(gw.calls.length, callsBefore, "no gateway call while payments are off");
});

// ---- Server-side verification -----------------------------------------------
test("notification with a bad or missing secret is rejected and changes nothing", async () => {
  const a = await newAttempt("badsig");
  gw.pay(a.attemptId);
  for (const secret of [null, "attacker-guess", MOCK_NOTIFY_SECRET + "x", ""]) {
    const r = await notify(a.attemptId, { secret });
    assert.equal(r.status, 401);
    assert.equal(r.body.error, "invalid_signature");
  }
  assert.equal(await subStatus(a.subId), "pending_payment", "even a captured order is not activated by an unsigned call");
});

test("a signed notification is only a hint: an order the gateway has not captured changes nothing", async () => {
  const a = await newAttempt("hint");
  const r = await notify(a.attemptId);
  assert.equal(r.status, 200);
  assert.equal(r.body.state, "pending");
  assert.equal(await subStatus(a.subId), "pending_payment");
  assert.equal((await PaymentAttempt.findByPk(a.attemptId)).status, "pending");
});

test("declined payment: attempt fails, membership stays pending; a later successful retry still activates", async () => {
  const a = await newAttempt("declined");
  gw.decline(a.attemptId);
  const r = await ret(a.cookie, a.attemptId);
  assert.equal(r.status, 200);
  assert.equal(r.body.state, "failed");
  assert.equal(r.body.status, "failed");
  assert.equal(await subStatus(a.subId), "pending_payment");
  const row = await PaymentAttempt.findByPk(a.attemptId);
  assert.equal(row.failureCode, "DECLINED");
  assert.ok(await OutboxMessage.findOne({ where: { kind: "email" }, order: [["createdAt", "DESC"]] }));
  gw.pay(a.attemptId);
  const ok = await notify(a.attemptId);
  assert.equal(ok.body.state, "paid");
  assert.equal(await subStatus(a.subId), "active");
});

test("amount, currency and order-id mismatches are refused and flagged for review", async () => {
  const cases = [
    ["amount", { amount: 100 }, "amount_mismatch"],
    ["currency", { currency: "USD" }, "currency_mismatch"],
    ["orderid", { orderIdInOrder: crypto.randomUUID() }, "order_id_mismatch"],
  ];
  for (const [label, opts, code] of cases) {
    const a = await newAttempt(`mm-${label}`);
    gw.pay(a.attemptId, opts);
    const viaReturn = await ret(a.cookie, a.attemptId);
    assert.equal(viaReturn.body.state, "mismatch", label);
    const viaNotify = await notify(a.attemptId);
    assert.equal(viaNotify.status, 200);
    assert.equal(await subStatus(a.subId), "pending_payment", label);
    const row = await PaymentAttempt.findByPk(a.attemptId);
    assert.equal(row.failureCode, code, label);
    assert.notEqual(row.status, "paid");
  }
});

test("return before notification, and notification before return: exactly one activation each way", async () => {
  for (const order of ["return-first", "notify-first"]) {
    const a = await newAttempt(order);
    gw.pay(a.attemptId);
    const first = order === "return-first" ? await ret(a.cookie, a.attemptId) : await notify(a.attemptId);
    assert.equal(first.body.state, "paid", order);
    const sub = await Subscription.findByPk(a.subId);
    assert.equal(sub.status, "active");
    const endsAt = sub.endsAt.getTime();
    const second = order === "return-first" ? await notify(a.attemptId) : await ret(a.cookie, a.attemptId);
    assert.equal(second.status, 200, order);
    assert.equal((await Subscription.findByPk(a.subId)).endsAt.getTime(), endsAt, "second path did not re-activate");
    const paid = await AuditLog.count({ where: { action: "payment_paid", subjectId: a.attemptId } });
    assert.equal(paid, 1, `${order}: one activation audit row`);
    const row = await PaymentAttempt.findByPk(a.attemptId);
    assert.equal(row.status, "paid");
    assert.match(row.providerTransactionId, /^pay-/);
    assert.ok(!row.rawResult.includes("card"), "no card data stored");
    assert.equal((await req("/perks", "GET", null, a.cookie)).body.access.eligible, true);
  }
});

test("replayed notification (same id) is deduped; the same event under a new id still activates only once", async () => {
  const a = await newAttempt("replay");
  gw.pay(a.attemptId);
  const first = await notify(a.attemptId, { id: "n-replay-1" });
  assert.equal(first.body.state, "paid");
  const dup = await notify(a.attemptId, { id: "n-replay-1" });
  assert.equal(dup.body.deduped, true);
  assert.equal(await WebhookEvent.count({ where: { provider: "mpgs", eventId: "n-replay-1" } }), 1);
  const fresh = await notify(a.attemptId, { id: "n-replay-2" });
  assert.equal(fresh.status, 200);
  assert.equal(await AuditLog.count({ where: { action: "payment_paid", subjectId: a.attemptId } }), 1);
  // An unknown order is acknowledged and ignored.
  const none = await notify(crypto.randomUUID(), { id: "n-unknown-1" });
  assert.equal(none.body.matched, false);
  assert.equal((await notify("not-a-uuid")).status, 400);
});

test("simultaneous return + notifications activate exactly once", async () => {
  const a = await newAttempt("race");
  gw.pay(a.attemptId);
  const results = await Promise.all([
    ret(a.cookie, a.attemptId),
    notify(a.attemptId, { id: "race-1" }),
    ret(a.cookie, a.attemptId),
    notify(a.attemptId, { id: "race-2" }),
  ]);
  assert.ok(results.every((r) => r.status === 200));
  assert.equal(await subStatus(a.subId), "active");
  assert.equal(await AuditLog.count({ where: { action: "payment_paid", subjectId: a.attemptId } }), 1);
  assert.equal(await Subscription.count({ where: { id: a.subId, status: "active" } }), 1);
});

test("gateway down: return answers pending (nothing changes); notification gets 502 and can be retried", async () => {
  const a = await newAttempt("down");
  gw.pay(a.attemptId);
  gw.retrieveMode = "5xx";
  try {
    const r = await ret(a.cookie, a.attemptId);
    assert.equal(r.status, 202);
    assert.equal(r.body.state, "pending");
    const n = await notify(a.attemptId, { id: "down-1" });
    assert.equal(n.status, 502);
    assert.equal((await WebhookEvent.findOne({ where: { eventId: "down-1" } })).status, "error");
    assert.equal(await subStatus(a.subId), "pending_payment");
  } finally {
    gw.retrieveMode = "ok";
  }
  const retry = await notify(a.attemptId, { id: "down-1" });
  assert.equal(retry.body.state, "paid", "an errored event is not treated as a duplicate");
  assert.equal(await subStatus(a.subId), "active");
});

// ---- Refunds -------------------------------------------------------------------
test("partial then full refund: own transaction id each, membership revoked only on full, over-limit refused", async () => {
  const a = await paidAttemptFor("refund");
  assert.equal((await req(`/admin/payments/${a.attemptId}/refund`, "POST", { amountEgp: 10 }, a.cookie)).status, 403, "a member cannot refund");
  const noReason = await req(`/admin/payments/${a.attemptId}/refund`, "POST", { amountEgp: 10 }, adminCookie);
  assert.equal(noReason.status, 400);
  assert.equal(noReason.body.error, "reason_required");
  const putsBefore = refundPuts().length;

  const partial = await refundVia(a.attemptId, { amountEgp: 49 });
  assert.equal(partial.status, 200);
  assert.equal(partial.body.providerConfirmed, true);
  assert.equal(await subStatus(a.subId), "active");
  let row = await PaymentAttempt.findByPk(a.attemptId);
  assert.equal(row.refundedAmountEgp, 49);
  assert.equal(row.status, "paid");

  // Over the remaining amount, fractional, zero: refused before any gateway call.
  for (const amountEgp of [101, 500, 0, 10.5]) assert.equal((await refundVia(a.attemptId, { amountEgp })).status, 400, String(amountEgp));
  assert.equal(refundPuts().length, putsBefore + 1);

  const full = await refundVia(a.attemptId, {});
  assert.equal(full.status, 200, "no amount means the remaining 100");
  row = await PaymentAttempt.findByPk(a.attemptId);
  assert.equal(row.status, "refunded");
  assert.equal(row.refundedAmountEgp, 149);
  assert.equal(await subStatus(a.subId), "canceled");
  assert.equal((await req("/perks", "GET", null, a.cookie)).body.access.eligible, false);

  // The admin payments list shows this MPGS payment with its refund history, oldest first.
  const listed = (await req("/admin/payments?status=refunded&pageSize=100", "GET", null, adminCookie)).body.items.find((i) => i.id === a.attemptId);
  assert.ok(listed, "a fully refunded MPGS payment is in the admin list");
  assert.equal(listed.provider, "mpgs");
  assert.equal(listed.refundedAmountEgp, 149);
  assert.deepEqual(listed.refunds.map((r) => [r.amountEgp, r.status]), [[49, "succeeded"], [100, "succeeded"]]);
  assert.ok(listed.refunds.every((r) => /^rf-/.test(r.transactionId) && r.currency === "EGP"));

  const puts = refundPuts().slice(putsBefore);
  assert.equal(puts.length, 2);
  assert.notEqual(puts[0].path.split("/").pop(), puts[1].path.split("/").pop(), "a new transaction id per refund");
  assert.equal(puts[0].body.apiOperation, "REFUND");
  assert.equal(puts[0].body.transaction.amount, "49.00");
  assert.equal(puts[0].body.transaction.currency, "EGP");
  assert.equal(puts[1].body.transaction.amount, "100.00");
  const rows = await PaymentRefund.findAll({ where: { PaymentAttemptId: a.attemptId }, order: [["createdAt", "ASC"]] });
  assert.deepEqual(rows.map((r) => [r.amountMinor, r.status]), [[4900, "succeeded"], [10000, "succeeded"]]);
  assert.match(rows[0].reason, /customer asked/);
  assert.equal(JSON.parse(row.refundTransactionIds).length, 2);
  // Nothing left to refund; the audit trail has before/after, ip and request id.
  assert.equal((await refundVia(a.attemptId, { amountEgp: 1 })).status, 409);
  const audit = await AuditLog.findOne({ where: { action: "refund_payment", subjectId: a.attemptId }, order: [["createdAt", "ASC"]] });
  const d = JSON.parse(audit.details);
  assert.deepEqual(d.diff.refundedAmountEgp, { from: 0, to: 49 });
  assert.ok("ip" in d && "requestId" in d);
  // A success notification for a refunded payment cannot resurrect the membership.
  gw.pay(a.attemptId);
  await notify(a.attemptId, { id: "refund-resurrect" });
  assert.equal(await subStatus(a.subId), "canceled");
});

test("two refunds racing for more than the paid amount: only one goes through", async () => {
  const a = await paidAttemptFor("refund-race");
  const adminUser = await User.findOne({ where: { email: "payadmin@example.test" } });
  const fakeReq = { user: adminUser, ip: "127.0.0.1", id: "race-req" };
  const attempt = await PaymentAttempt.findByPk(a.attemptId);
  const before = refundPuts().length;
  const [x, y] = await Promise.all([
    routeDeps.issueRefund(attempt, 100, fakeReq, { reason: "race one" }),
    routeDeps.issueRefund(attempt, 100, fakeReq, { reason: "race two" }),
  ]);
  assert.deepEqual([x.ok, y.ok].sort(), [false, true]);
  assert.equal([x, y].find((r) => !r.ok).error, "invalid_refund_amount");
  assert.equal(refundPuts().length, before + 1);
  assert.equal((await PaymentAttempt.findByPk(a.attemptId)).refundedAmountEgp, 100);
});

test("refund approval: a failure AFTER the provider refund never reopens the request", async () => {
  const a = await paidAttemptFor("afterprov");
  const asked = await req(`/admin/payments/${a.attemptId}/refund`, "POST", { amountEgp: 40, reason: "customer asked for money back" }, adminCookie);
  assert.equal(asked.status, 201);
  const before = refundPuts().length;
  const realCreate = AuditLog.create;
  AuditLog.create = async (row, ...rest) => {
    if (row.action === "refund_payment") throw new Error("audit_down");
    return realCreate.call(AuditLog, row, ...rest);
  };
  let first;
  try {
    first = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
  } finally {
    AuditLog.create = realCreate;
  }
  assert.equal(first.status, 500);
  assert.equal(refundPuts().length, before + 1, "provider was called once");
  const row = await ApprovalRequest.findByPk(asked.body.id);
  assert.equal(row.status, "needs_review");
  assert.equal(row.executedAt, null);
  const second = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
  assert.equal(second.status, 409);
  assert.equal(second.body.error, "request_not_pending");
  assert.equal(refundPuts().length, before + 1);
  assert.equal((await req("/admin/approvals?status=needs_review", "GET", null, adminCookie)).status, 403);
});

test("refund approval: a timeout or 5xx is provider_unknown; the reconcile job later settles it by transaction id", async () => {
  for (const mode of ["5xx", "network", "lost"]) {
    const a = await paidAttemptFor(`unknown-${mode}`);
    const asked = await req(`/admin/payments/${a.attemptId}/refund`, "POST", { amountEgp: 30, reason: "member asked for a refund" }, adminCookie);
    assert.equal(asked.status, 201);
    gw.refundMode = mode;
    let r;
    try {
      r = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
    } finally {
      gw.refundMode = "ok";
    }
    assert.equal(r.status, 502, mode);
    assert.equal(r.body.error, "provider_unknown", mode);
    assert.equal((await ApprovalRequest.findByPk(asked.body.id)).status, "needs_review", mode);
    assert.equal((await PaymentAttempt.findByPk(a.attemptId)).refundedAmountEgp, 0, "nothing recorded locally yet");
    const refund = await PaymentRefund.findOne({ where: { PaymentAttemptId: a.attemptId } });
    assert.equal(refund.status, "unknown");
    // A new request stays blocked until a person reviews the unknown one.
    const again = await req(`/admin/payments/${a.attemptId}/refund`, "POST", { amountEgp: 30, reason: "try the refund once more" }, adminCookie);
    assert.equal(again.status, 409);
    assert.equal(again.body.error, "refund_review_pending");
    // The reconcile job asks the gateway about THAT transaction id.
    // Too young: the job leaves it alone and does not even ask the gateway.
    const asks = () => gw.callsTo(/^GET .*\/transaction\//).length;
    const askedBefore = asks();
    await runPaymentMaintenance(routeDeps);
    assert.equal(asks(), askedBefore);
    await PaymentRefund.update({ createdAt: new Date(Date.now() - 40 * 60_000) }, { where: { id: refund.id }, silent: true });
    const stats = await runPaymentMaintenance(routeDeps);
    assert.ok(stats.refundsResolved >= 1, mode);
    const after = await PaymentRefund.findByPk(refund.id);
    const puts = refundPuts().filter((c) => c.path.endsWith(refund.transactionId));
    if (mode === "lost") {
      assert.equal(after.status, "succeeded", "gateway did refund: bookkeeping now applied");
      assert.equal((await PaymentAttempt.findByPk(a.attemptId)).refundedAmountEgp, 30);
    } else {
      assert.equal(after.status, "failed", "gateway never saw it: closed, so the amount is free again");
      assert.equal(after.failureCode, "not_found_at_gateway");
      assert.equal((await PaymentAttempt.findByPk(a.attemptId)).refundedAmountEgp, 0);
    }
    assert.equal(puts.length, 1, "the reconcile job never repeats the refund call");
    // Running the job again changes nothing (idempotent).
    await runPaymentMaintenance(routeDeps);
    assert.equal((await PaymentAttempt.findByPk(a.attemptId)).refundedAmountEgp, mode === "lost" ? 30 : 0);
  }
});

test("refund approval: a clear gateway refusal (4xx) reopens the request; no money moved", async () => {
  const a = await paidAttemptFor("refused");
  const asked = await req(`/admin/payments/${a.attemptId}/refund`, "POST", { amountEgp: 25, reason: "member asked for a refund" }, adminCookie);
  gw.refundMode = "4xx";
  let r;
  try {
    r = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
  } finally {
    gw.refundMode = "ok";
  }
  assert.equal(r.status, 502);
  assert.equal(r.body.error, "provider_refund_rejected");
  assert.equal((await ApprovalRequest.findByPk(asked.body.id)).status, "pending");
  assert.equal((await PaymentAttempt.findByPk(a.attemptId)).refundedAmountEgp, 0);
  assert.equal((await PaymentRefund.findOne({ where: { PaymentAttemptId: a.attemptId } })).status, "failed");
  // Approving again now succeeds and the failed row does not count against the cap.
  assert.equal((await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie)).status, 200);
});

test("refund request: one pending request per payment even when two arrive together; stale amounts are refused", async () => {
  const a = await paidAttemptFor("onepending");
  const body = { amountEgp: 15, reason: "member asked for a refund" };
  const [x, y] = await Promise.all([
    req(`/admin/payments/${a.attemptId}/refund`, "POST", body, adminCookie),
    req(`/admin/payments/${a.attemptId}/refund`, "POST", body, adminCookie),
  ]);
  assert.deepEqual([x.status, y.status].sort(), [201, 409]);
  const pending = [x, y].find((q) => q.status === 201);
  await PaymentAttempt.update({ amountEgp: 150 }, { where: { id: a.attemptId } });
  const before = refundPuts().length;
  const stale = await req(`/admin/approvals/${pending.body.id}/approve`, "POST", {}, admin2Cookie);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "request_stale");
  assert.equal(refundPuts().length, before, "no gateway call");
});

test("activation approval: a plan or price change after the request is request_stale and nothing activates", async () => {
  const a = await newAttempt("staleactivate");
  await User.update({ role: "super_admin" }, { where: { email: ["payadmin@example.test", "payadmin2@example.test"] } });
  try {
    const asked = await req(`/admin/subscriptions/${a.subId}/activate`, "PATCH", { confirmed: true, reason: "bank transfer seen" }, adminCookie);
    assert.equal(asked.status, 201);
    await Subscription.update({ billingCycle: "yearly" }, { where: { id: a.subId } });
    const stale = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, "request_stale");
    assert.equal(await subStatus(a.subId), "pending_payment");
  } finally {
    await User.update({ role: "admin" }, { where: { email: ["payadmin@example.test", "payadmin2@example.test"] } });
  }
});

// ---- Reconcile ---------------------------------------------------------------
test("reconcile job: activates a paid order whose notification never came, fails a declined one, expires a dead one, leaves fresh ones; repeat run is a no-op", async () => {
  const paid = await newAttempt("rec-paid");
  const declined = await newAttempt("rec-declined");
  const dead = await newAttempt("rec-dead");
  const fresh = await newAttempt("rec-fresh");
  gw.pay(paid.attemptId);
  gw.decline(declined.attemptId);
  const old = (mins) => new Date(Date.now() - mins * 60_000);
  for (const [a, mins] of [[paid, 30], [declined, 30], [dead, 25 * 60]])
    await PaymentAttempt.update({ createdAt: old(mins) }, { where: { id: a.attemptId }, silent: true });
  gw.pay(fresh.attemptId); // paid at the gateway, but too young for the job

  const stats = await runPaymentMaintenance(routeDeps);
  assert.ok(stats.reconciled >= 1);
  assert.ok(stats.reconcileFailed >= 1);
  assert.ok(stats.reconcileExpired >= 1);
  assert.equal((await PaymentAttempt.findByPk(paid.attemptId)).status, "paid");
  assert.equal(await subStatus(paid.subId), "active");
  assert.equal((await PaymentAttempt.findByPk(declined.attemptId)).status, "failed");
  assert.equal((await PaymentAttempt.findByPk(dead.attemptId)).status, "canceled");
  assert.equal((await PaymentAttempt.findByPk(fresh.attemptId)).status, "pending", "younger than the reconcile age");
  assert.equal(await AuditLog.count({ where: { action: "payment_paid", subjectId: paid.attemptId } }), 1);

  const callsBefore = gw.callsTo(/^GET .*\/order\//).length;
  const again = await runPaymentMaintenance(routeDeps);
  assert.equal(again.reconciled, 0);
  assert.equal(await AuditLog.count({ where: { action: "payment_paid", subjectId: paid.attemptId } }), 1);
  assert.ok(gw.callsTo(/^GET .*\/order\//).length >= callsBefore);

  // Admin button: same settle path, audited.
  const adminRun = await req(`/admin/payments/${fresh.attemptId}/reconcile`, "POST", {}, adminCookie);
  assert.equal(adminRun.status, 200);
  assert.equal(adminRun.body.state, "paid");
  assert.equal((await req(`/admin/payments/${fresh.attemptId}/reconcile`, "POST", {}, memberCookie)).status, 403);
});

test("reconcile job is bounded and skips everything when payments are off", async () => {
  const saved = config.mpgs.enabled;
  config.mpgs.enabled = false;
  const before = gw.calls.length;
  try {
    const stats = await runPaymentMaintenance(routeDeps);
    assert.equal(stats.reconciled, 0);
  } finally {
    config.mpgs.enabled = saved;
  }
  assert.equal(gw.calls.length, before);
});

// ---- Old Paymob rows -------------------------------------------------------------
test("old provider 'paymob' rows still display, print receipts, list for admins and refund by hand", async () => {
  const cookie = await signup("legacy-payer@example.test");
  const user = await User.findOne({ where: { email: "legacy-payer@example.test" } });
  const plus = await Plan.findOne({ where: { code: "plus" } });
  const sub = await Subscription.create({ UserId: user.id, PlanId: plus.id, billingCycle: "monthly", status: "active", amountEgp: 149, provider: "paymob", startsAt: new Date(), endsAt: new Date(Date.now() + 20 * 86400_000) });
  const old = await PaymentAttempt.create({
    UserId: user.id, SubscriptionId: sub.id, idempotencyKey: "legacy-paymob-key-0001", amountEgp: 149, status: "paid",
    provider: "paymob", providerOrderId: "5001", providerTransactionId: "9001", merchantOrderId: "usam-legacy-1",
  });
  const mine = await req("/payments/mine", "GET", null, cookie);
  const row = mine.body.items.find((p) => p.id === old.id);
  assert.equal(row.provider, "paymob");
  assert.equal(row.status, "paid");
  assert.equal(row.plan.code, "plus");
  const listed = (await req("/admin/payments?status=paid&pageSize=100", "GET", null, adminCookie)).body.items.find((p) => p.id === old.id);
  assert.equal(listed.provider, "paymob");
  assert.equal(listed.providerTransactionId, "9001");
  const receipt = await realFetch(`${base}/api/v1/payments/${old.id}/receipt.html`, { headers: { Cookie: cookie } });
  assert.equal(receipt.status, 200);
  assert.match(await receipt.text(), /149 EGP/);
  const adminReceipt = await realFetch(`${base}/api/v1/admin/payments/${old.id}/receipt.html`, { headers: { Cookie: adminCookie } });
  assert.equal(adminReceipt.status, 200);
  assert.match(await adminReceipt.text(), /9001/);
  // A refund of such a row never calls the new gateway: booked by hand.
  // Approving it does NOT book a refund or email the member (nothing moved).
  const calls = gw.calls.length;
  const refundMails = async () =>
    (await OutboxMessage.findAll({ where: { kind: "email" } })).map((m) => JSON.parse(m.payload)).filter((p) => p.to === user.email && p.template === "refundIssued").length;
  const asked = await req(`/admin/payments/${old.id}/refund`, "POST", { reason: "customer asked for money back", amountEgp: 49 }, adminCookie);
  assert.equal(asked.status, 201);
  const refused = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error, "legacy_provider_attempt");
  assert.equal((await PaymentAttempt.findByPk(old.id)).refundedAmountEgp, 0);
  assert.equal((await PaymentAttempt.findByPk(old.id)).status, "paid");
  assert.equal((await ApprovalRequest.findByPk(asked.body.id)).status, "pending", "the request stays open");
  assert.equal(await refundMails(), 0, "no 'refund issued' email");
  assert.equal(gw.calls.length, calls);
  // Only an explicit "refunded outside the system" confirmation by the approver books it.
  const confirmed = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", { refundedOutsideSystem: true }, admin2Cookie);
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.providerConfirmed, false);
  assert.equal(gw.calls.length, calls);
  assert.equal((await PaymentAttempt.findByPk(old.id)).refundedAmountEgp, 49);
  assert.equal(await refundMails(), 1);
  const bookAudit = await AuditLog.findOne({ where: { action: "refund_payment", subjectId: old.id } });
  assert.equal(JSON.parse(bookAudit.details).refundedOutsideSystem, true);
  // The reconcile button does not touch a legacy row either.
  assert.equal((await req(`/admin/payments/${old.id}/reconcile`, "POST", {}, adminCookie)).status, 409);
  // An unpaid legacy attempt can be paid again: it moves to the new gateway.
  const pendingSub = await Subscription.create({ UserId: user.id, PlanId: plus.id, billingCycle: "monthly", status: "pending_payment", amountEgp: 149, provider: "paymob" });
  const pend = await PaymentAttempt.create({ UserId: user.id, SubscriptionId: pendingSub.id, idempotencyKey: "legacy-paymob-key-0002", amountEgp: 149, status: "pending", provider: "paymob", providerOrderId: "5002", merchantOrderId: "usam-legacy-2" });
  const s = await session(cookie, pend.id);
  assert.equal(s.status, 200);
  assert.equal((await PaymentAttempt.findByPk(pend.id)).provider, "mpgs");
});

test("responses carry a CSP with the gateway origin only in script-src, connect-src and frame-src", async () => {
  const r = await realFetch(base + "/api/v1/health");
  const csp = r.headers.get("content-security-policy");
  const dir = (name) => csp.split("; ").find((d) => d.startsWith(name + " "));
  for (const d of ["script-src", "connect-src", "frame-src"]) assert.ok(dir(d).includes(gw.url), d);
  for (const d of ["default-src", "style-src", "img-src", "font-src", "form-action"]) assert.ok(!dir(d).includes(gw.url), d);
  assert.ok(!/paymob/i.test(csp));
  assert.ok(!/unsafe-(inline|eval)/.test(dir("script-src")));
});

// ---- Maintenance, billing history, paid events (unchanged behaviour) ----------------
test("billing history lists the member's own payments only", async () => {
  const mine = await req("/payments/mine", "GET", null, memberCookie);
  assert.equal(mine.status, 200);
  assert.ok(mine.body.items.length >= 1);
  const other = await req("/payments/mine", "GET", null, adminCookie);
  assert.equal(other.body.items.length, 0);
  assert.equal((await req("/payments/mine")).status, 401);
});

test("maintenance expires abandoned pending payments, ended terms, and sends one renewal reminder", async () => {
  const user = await User.findOne({ where: { email: "payer@example.test" } });
  const plus = await Plan.findOne({ where: { code: "plus" } });
  const user2 = await User.findOne({ where: { email: "payadmin@example.test" } });
  const stale = await Subscription.create({ UserId: user2.id, PlanId: plus.id, billingCycle: "monthly", status: "pending_payment", amountEgp: 149 });
  await Subscription.update({ createdAt: new Date(Date.now() - 25 * 3600_000) }, { where: { id: stale.id }, silent: true });
  const ended = await Subscription.create({ UserId: user2.id, PlanId: plus.id, billingCycle: "monthly", status: "active", amountEgp: 149, startsAt: new Date(Date.now() - 40 * 86400_000), endsAt: new Date(Date.now() - 1000) });
  const soon = await Subscription.create({ UserId: user.id, PlanId: plus.id, billingCycle: "monthly", status: "active", amountEgp: 149, startsAt: new Date(), endsAt: new Date(Date.now() + 3 * 86400_000) });
  const stats = await runPaymentMaintenance(routeDeps);
  assert.ok(stats.expiredPending >= 1);
  assert.ok(stats.expiredActive >= 1);
  assert.ok(stats.reminders >= 1);
  assert.equal(await subStatus(stale.id), "expired");
  assert.equal(await subStatus(ended.id), "expired");
  assert.ok((await Subscription.findByPk(soon.id)).renewalReminderSentAt);
  assert.equal((await runPaymentMaintenance(routeDeps)).reminders, 0, "reminder must be sent only once per term");
});

test("paid event tickets: seat hold, capacity, gateway confirmation, refund releases the seat", async () => {
  const { Registration } = await import("./db.js");
  const startsAt = new Date(Date.now() + 7 * 86400_000).toISOString();
  for (const bad of [{ priceEgp: 0 }, { priceEgp: -5 }, { priceEgp: 9.5 }, { priceEgp: "abc" }]) {
    const r = await req("/admin/events", "POST", { title: "Bad paid", startsAt, capacity: 1, community: "launchpad", priceType: "paid", ...bad }, adminCookie);
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  const created = await req("/admin/events", "POST", { title: "Founders Dinner", startsAt, capacity: 1, community: "launchpad", priceType: "paid", priceEgp: 250 }, adminCookie);
  assert.equal(created.status, 201);
  const eventId = created.body.id;
  const buyer = await signup("ticket-a@example.test");
  const rival = await signup("ticket-b@example.test");
  const hold = await req(`/events/${eventId}/register`, "POST", undefined, buyer);
  assert.equal(hold.status, 202);
  assert.equal(hold.body.amountEgp, 250, "price comes from the event, not the client");
  assert.equal(hold.body.checkoutUrl, `/pay/${hold.body.paymentAttemptId}`);
  const again = await req(`/events/${eventId}/register`, "POST", undefined, buyer);
  assert.equal(again.body.paymentAttemptId, hold.body.paymentAttemptId);
  const s = await session(buyer, hold.body.paymentAttemptId);
  assert.equal(s.status, 200);
  assert.equal(gw.callsTo(/^POST .*\/session$/).at(-1).body.order.amount, "250.00");
  const view = (await req(`/events/${eventId}`, "GET", undefined, buyer)).body.item;
  assert.equal(view.myRegistration.status, "pending_payment");
  assert.equal(view.seatsLeft, 0);
  assert.equal((await req(`/events/${eventId}/ticket`, "GET", undefined, buyer)).status, 404, "no ticket before payment");
  assert.equal((await req(`/events/${eventId}/register`, "POST", undefined, rival)).body.error, "event_full");

  gw.pay(hold.body.paymentAttemptId, { amount: 2500 }); // paid EGP 25, not 250
  assert.equal((await ret(buyer, hold.body.paymentAttemptId)).body.state, "mismatch");
  assert.equal(await Registration.findOne({ where: { EventId: eventId, status: "registered" } }), null);
  gw.orders.get(hold.body.paymentAttemptId).capturedMinor = 25000;
  const done = await ret(buyer, hold.body.paymentAttemptId);
  assert.equal(done.body.state, "paid");
  assert.equal(done.body.kind, "event");
  assert.equal(done.body.eventId, eventId);
  const ticket = await req(`/events/${eventId}/ticket`, "GET", undefined, buyer);
  assert.equal(ticket.status, 200);
  assert.match(ticket.body.ticket.code, /^[0-9A-F]{20}$/);
  const buyerUser = await User.findOne({ where: { email: "ticket-a@example.test" } });
  const mails = (await OutboxMessage.findAll({ where: { kind: "email" } })).map((m) => JSON.parse(m.payload)).filter((p) => p.to === buyerUser.email);
  assert.ok(mails.some((m) => m.template === "eventTicket" && m.args.ticketCode === ticket.body.ticket.code));
  assert.ok(!mails.some((m) => m.template === "subscriptionActive"));
  await notify(hold.body.paymentAttemptId, { id: "ev-dup" });
  assert.equal((await req(`/events/${eventId}/ticket`, "GET", undefined, buyer)).body.ticket.code, ticket.body.ticket.code);
  assert.equal((await req(`/events/${eventId}/register`, "DELETE", undefined, buyer)).body.error, "paid_ticket_refund_required");

  const refund = await refundVia(hold.body.paymentAttemptId, {});
  assert.equal(refund.status, 200);
  assert.equal((await Registration.findOne({ where: { EventId: eventId, UserId: buyerUser.id } })).status, "cancelled");
  const second = await req(`/events/${eventId}/register`, "POST", undefined, rival);
  assert.equal(second.status, 202);
  await Registration.update({ paymentExpiresAt: new Date(Date.now() - 1000) }, { where: { EventId: eventId, status: "pending_payment" } });
  const stats = await runPaymentMaintenance(routeDeps);
  assert.ok(stats.releasedHolds >= 1);
  assert.equal((await PaymentAttempt.findByPk(second.body.paymentAttemptId)).status, "canceled");
  assert.equal((await session(rival, second.body.paymentAttemptId)).status, 409, "an expired hold cannot be paid");
});

test("cancelling a paid event refunds every ticket through the gateway and notifies registrants", async () => {
  const { Registration, Notification } = await import("./db.js");
  const startsAt = new Date(Date.now() + 9 * 86400_000).toISOString();
  const ev = await req("/admin/events", "POST", { title: "Cancelled Gala", startsAt, capacity: 5, community: "launchpad", priceType: "paid", priceEgp: 120 }, adminCookie);
  const buyers = [await signup("gala-a@example.test"), await signup("gala-b@example.test")];
  const attempts = [];
  for (const c of buyers) {
    const h = await req(`/events/${ev.body.id}/register`, "POST", undefined, c);
    await session(c, h.body.paymentAttemptId);
    gw.pay(h.body.paymentAttemptId);
    assert.equal((await ret(c, h.body.paymentAttemptId)).body.state, "paid");
    attempts.push(h.body.paymentAttemptId);
  }
  const holder = await signup("gala-c@example.test");
  await req(`/events/${ev.body.id}/register`, "POST", undefined, holder);
  const before = (await req("/admin/events", "GET", null, adminCookie)).body.items.find((x) => x.id === ev.body.id);
  assert.equal(before.netRevenueEgp, 240);
  assert.equal((await req(`/admin/events/${ev.body.id}`, "PATCH", { status: "cancelled" }, memberCookie)).status, 403);
  const putsBefore = refundPuts().length;
  const r = await req(`/admin/events/${ev.body.id}`, "PATCH", { status: "cancelled" }, adminCookie);
  assert.equal(r.status, 200);
  assert.ok(r.body.refunds.length === 2 && r.body.refunds.every((x) => x.ok));
  assert.equal(refundPuts().length, putsBefore + 2);
  for (const id of attempts) assert.equal((await PaymentAttempt.findByPk(id)).status, "refunded");
  assert.equal(await Registration.count({ where: { EventId: ev.body.id, status: { [Op.ne]: "cancelled" } } }), 0);
  const u = await User.findOne({ where: { email: "gala-a@example.test" } });
  assert.ok(await Notification.findOne({ where: { UserId: u.id, kind: "event_cancelled" } }));
});

test("legacy webhook route is gone", async () => {
  assert.equal((await req("/payments/webhook/paymob", "POST", { obj: {} })).status, 404);
});

// ---- Review fixes: flagged payments, legacy refunds, caps, limits, disabled paths ----
const flaggedList = async () => (await req("/admin/payments?flagged=1&pageSize=100", "GET", null, adminCookie)).body.items;

test("reconcile job: a captured order with a wrong amount older than 24h is NEVER cancelled; it is flagged for admins", async () => {
  const { Notification } = await import("./db.js");
  const a = await newAttempt("rec-mismatch");
  gw.pay(a.attemptId, { amount: 100 }); // captured EGP 1, not 149
  await PaymentAttempt.update({ createdAt: new Date(Date.now() - 26 * 3600_000) }, { where: { id: a.attemptId }, silent: true });
  await runPaymentMaintenance(routeDeps);
  const row = await PaymentAttempt.findByPk(a.attemptId);
  assert.equal(row.status, "pending", "kept, not canceled");
  assert.equal(row.failureCode, "amount_mismatch");
  assert.ok(await AuditLog.findOne({ where: { action: "payment_needs_review", subjectId: a.attemptId } }), "audit row");
  const adminUser = await User.findOne({ where: { email: "payadmin@example.test" } });
  assert.ok(await Notification.findOne({ where: { UserId: adminUser.id, kind: "payment_attention" } }), "admin alert");
  const hit = (await flaggedList()).find((p) => p.id === a.attemptId);
  assert.equal(hit.needsReview, true);
  // Later runs leave it alone and do not alert again.
  const alerts = await AuditLog.count({ where: { action: "payment_needs_review", subjectId: a.attemptId } });
  await runPaymentMaintenance(routeDeps);
  assert.equal((await PaymentAttempt.findByPk(a.attemptId)).status, "pending");
  assert.equal(await AuditLog.count({ where: { action: "payment_needs_review", subjectId: a.attemptId } }), alerts);
  // The subscription stays pending too: the abandoned-checkout sweep skips flagged payments.
  await Subscription.update({ createdAt: new Date(Date.now() - 30 * 3600_000) }, { where: { id: a.subId }, silent: true });
  await runPaymentMaintenance(routeDeps);
  assert.equal((await PaymentAttempt.findByPk(a.attemptId)).status, "pending");
});

test("reconcile job: paid at the bank but nothing applied is flagged captured_unapplied, not cancelled", async () => {
  const a = await newAttempt("rec-unapplied");
  gw.pay(a.attemptId);
  await Subscription.destroy({ where: { id: a.subId } }); // activation has nothing to activate
  await PaymentAttempt.update({ createdAt: new Date(Date.now() - 26 * 3600_000) }, { where: { id: a.attemptId }, silent: true });
  await runPaymentMaintenance(routeDeps);
  const row = await PaymentAttempt.findByPk(a.attemptId);
  assert.notEqual(row.status, "canceled");
  assert.equal(row.status, "pending");
  assert.equal(row.failureCode, "captured_unapplied");
  assert.ok(await AuditLog.findOne({ where: { action: "payment_needs_review", subjectId: a.attemptId } }));
  assert.ok((await flaggedList()).some((p) => p.id === a.attemptId && p.needsReview));
});

test("reconcile job: an uncaptured order older than 24h is still cancelled", async () => {
  const a = await newAttempt("rec-uncaptured");
  await PaymentAttempt.update({ createdAt: new Date(Date.now() - 26 * 3600_000) }, { where: { id: a.attemptId }, silent: true });
  await runPaymentMaintenance(routeDeps);
  assert.equal((await PaymentAttempt.findByPk(a.attemptId)).status, "canceled");
});

test("late capture after the seat hold expired and the seat was taken: paid, flagged, refundable, no ticket", async () => {
  const { Registration, Notification } = await import("./db.js");
  const startsAt = new Date(Date.now() + 8 * 86400_000).toISOString();
  const created = await req("/admin/events", "POST", { title: "Late Gala", startsAt, capacity: 1, community: "launchpad", priceType: "paid", priceEgp: 90 }, adminCookie);
  const eventId = created.body.id;
  const late = await signup("late-a@example.test");
  const rival = await signup("late-b@example.test");
  const hold = await req(`/events/${eventId}/register`, "POST", undefined, late);
  const id = hold.body.paymentAttemptId;
  assert.equal((await session(late, id)).status, 200);
  await Registration.update({ paymentExpiresAt: new Date(Date.now() - 1000) }, { where: { EventId: eventId, status: "pending_payment" } });
  await runPaymentMaintenance(routeDeps);
  assert.equal((await PaymentAttempt.findByPk(id)).status, "canceled");
  assert.equal((await req(`/events/${eventId}/register`, "POST", undefined, rival)).status, 202, "the seat went to someone else");
  // The member finishes paying on the bank page anyway.
  gw.pay(id);
  const out = await notify(id, { id: "late-1" });
  assert.equal(out.status, 200);
  assert.equal(out.body.state, "mismatch");
  const row = await PaymentAttempt.findByPk(id);
  assert.equal(row.status, "paid", "money is held: refundable");
  assert.equal(row.failureCode, "captured_late_no_seat");
  const lateUser = await User.findOne({ where: { email: "late-a@example.test" } });
  assert.equal((await Registration.findOne({ where: { EventId: eventId, UserId: lateUser.id } })).status, "cancelled", "no oversell");
  assert.equal((await req(`/events/${eventId}/ticket`, "GET", undefined, late)).status, 404);
  assert.equal((await ret(late, id)).body.state, "mismatch", "the member is told it is under review");
  assert.ok(await AuditLog.findOne({ where: { action: "payment_needs_review", subjectId: id } }));
  const adminUser = await User.findOne({ where: { email: "payadmin2@example.test" } });
  assert.ok(await Notification.findOne({ where: { UserId: adminUser.id, kind: "payment_attention" } }));
  assert.ok((await flaggedList()).some((p) => p.id === id && p.needsReview));
  assert.equal((await refundVia(id, {})).status, 200, "an admin can refund it");
  assert.equal((await PaymentAttempt.findByPk(id)).status, "refunded");
  assert.equal((await flaggedList()).some((p) => p.id === id), false, "refunded rows leave the review list");
});

test("late capture after the hold expired but the seat is still free: the ticket is honoured", async () => {
  const { Registration } = await import("./db.js");
  const startsAt = new Date(Date.now() + 8 * 86400_000).toISOString();
  const created = await req("/admin/events", "POST", { title: "Late Free Gala", startsAt, capacity: 3, community: "launchpad", priceType: "paid", priceEgp: 90 }, adminCookie);
  const eventId = created.body.id;
  const late = await signup("late-c@example.test");
  const hold = await req(`/events/${eventId}/register`, "POST", undefined, late);
  const id = hold.body.paymentAttemptId;
  await session(late, id);
  await Registration.update({ paymentExpiresAt: new Date(Date.now() - 1000) }, { where: { EventId: eventId, status: "pending_payment" } });
  await runPaymentMaintenance(routeDeps);
  gw.pay(id);
  assert.equal((await ret(late, id)).body.state, "paid");
  assert.equal((await req(`/events/${eventId}/ticket`, "GET", undefined, late)).status, 200);
});

test("legacy (old provider) paid tickets: event cancellation reports 'manual refund needed' and books nothing", async () => {
  const startsAt = new Date(Date.now() + 9 * 86400_000).toISOString();
  const ev = await req("/admin/events", "POST", { title: "Legacy Gala", startsAt, capacity: 5, community: "launchpad", priceType: "paid", priceEgp: 70 }, adminCookie);
  const c = await signup("legacy-gala@example.test");
  const h = await req(`/events/${ev.body.id}/register`, "POST", undefined, c);
  await session(c, h.body.paymentAttemptId);
  gw.pay(h.body.paymentAttemptId);
  assert.equal((await ret(c, h.body.paymentAttemptId)).body.state, "paid");
  await PaymentAttempt.update({ provider: "paymob" }, { where: { id: h.body.paymentAttemptId } });
  const putsBefore = refundPuts().length;
  const r = await req(`/admin/events/${ev.body.id}`, "PATCH", { status: "cancelled" }, adminCookie);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.refunds.map((x) => [x.ok, x.error, x.manualRefundNeeded]), [[false, "legacy_provider_attempt", true]]);
  assert.equal(refundPuts().length, putsBefore);
  const row = await PaymentAttempt.findByPk(h.body.paymentAttemptId);
  assert.equal(row.status, "paid");
  assert.equal(row.refundedAmountEgp, 0);
  const user = await User.findOne({ where: { email: "legacy-gala@example.test" } });
  const mails = (await OutboxMessage.findAll({ where: { kind: "email" } })).map((m) => JSON.parse(m.payload)).filter((p) => p.to === user.email);
  assert.ok(!mails.some((m) => m.template === "refundIssued"));
});

test("refund cap counts amounts booked locally without a refund row", async () => {
  const a = await paidAttemptFor("cap-local");
  await PaymentAttempt.update({ refundedAmountEgp: 100 }, { where: { id: a.attemptId } }); // booked by hand, no PaymentRefund row
  const attempt = await PaymentAttempt.findByPk(a.attemptId);
  const adminUser = await User.findOne({ where: { email: "payadmin@example.test" } });
  const before = refundPuts().length;
  const over = await routeDeps.issueRefund(attempt, 100, { user: adminUser, ip: "127.0.0.1", id: "cap-req" }, { reason: "over the cap" });
  assert.deepEqual([over.ok, over.error], [false, "invalid_refund_amount"]);
  assert.equal(refundPuts().length, before, "refused before any gateway call");
  const fits = await routeDeps.issueRefund(attempt, 49, { user: adminUser, ip: "127.0.0.1", id: "cap-req2" }, { reason: "the rest" });
  assert.equal(fits.ok, true);
});

test("payments off: a refund approval on an MPGS row makes no gateway call and the request stays open; admin reconcile answers configured:false", async () => {
  const a = await paidAttemptFor("off-refund");
  const asked = await req(`/admin/payments/${a.attemptId}/refund`, "POST", { amountEgp: 20, reason: "member asked for a refund" }, adminCookie);
  assert.equal(asked.status, 201);
  const saved = config.mpgs.enabled;
  config.mpgs.enabled = false;
  const callsBefore = gw.calls.length;
  try {
    const r = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
    assert.equal(r.status, 502);
    assert.equal(r.body.error, "payments_not_enabled");
    assert.equal((await ApprovalRequest.findByPk(asked.body.id)).status, "pending", "request stays open");
    assert.equal((await PaymentAttempt.findByPk(a.attemptId)).refundedAmountEgp, 0);
    assert.equal(await PaymentRefund.count({ where: { PaymentAttemptId: a.attemptId } }), 0);
    const rec = await req(`/admin/payments/${a.attemptId}/reconcile`, "POST", {}, adminCookie);
    assert.equal(rec.status, 202);
    assert.equal(rec.body.configured, false);
  } finally {
    config.mpgs.enabled = saved;
  }
  assert.equal(gw.calls.length, callsBefore, "no gateway call while payments are off");
  assert.equal((await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie)).status, 200, "works again once payments are on");
});

test("rate limits: checkout, return and admin reconcile answer 429 after the allowance", async () => {
  const { resetLimiters } = await import("./ratelimit.js");
  const nowhere = "00000000-0000-4000-8000-000000000000";
  const saved = process.env.RATE_LIMIT_DISABLED;
  process.env.RATE_LIMIT_DISABLED = "false";
  resetLimiters();
  try {
    const hammer = async (path, cookie, max) => {
      const codes = [];
      for (let i = 0; i < max + 1; i++) codes.push((await req(path, "POST", {}, cookie)).status);
      assert.ok(codes.slice(0, max).every((c) => c === 404), `${path}: first ${max} reach the route`);
      assert.equal(codes[max], 429, `${path}: the next one is limited`);
    };
    await hammer(`/payments/checkout/${nowhere}`, memberCookie, 20);
    await hammer(`/payments/mpgs/return/${nowhere}`, memberCookie, 60);
    await hammer(`/admin/payments/${nowhere}/reconcile`, adminCookie, 60);
  } finally {
    process.env.RATE_LIMIT_DISABLED = saved;
    resetLimiters();
  }
});
