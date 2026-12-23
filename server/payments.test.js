// Payment lifecycle tests against a MOCKED Paymob API.
//
// HONESTY NOTE: Paymob's HTTP API is replaced by an in-test stub shaped after
// Paymob's public documentation. These tests prove OUR logic (signature
// checks, amount validation, idempotency, state machine, refunds, expiry).
// They do NOT prove the live Paymob sandbox accepts our requests; that needs
// real credentials and is tracked as an open item in TESTING_AND_RELEASE_REPORT.md.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";

process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
process.env.PAYMOB_ENABLED = "true";
process.env.PAYMOB_API_KEY = "test-api-key";
process.env.PAYMOB_SECRET_KEY = "test-secret";
process.env.PAYMOB_PUBLIC_KEY = "test-public";
process.env.PAYMOB_INTEGRATION_ID_CARD = "12345";
process.env.PAYMOB_IFRAME_ID = "999";
process.env.PAYMOB_HMAC_SECRET = "test-hmac-secret";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-pay-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

// ---- Paymob API stub -----------------------------------------------------
const realFetch = globalThis.fetch;
const paymobCalls = [];
let nextTxnId = 9000;
let refundMode = "ok"; // "ok" | "5xx" | "4xx" | "network"
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (!u.startsWith("https://accept.paymob.com")) return realFetch(url, init);
  const body = init?.body ? JSON.parse(init.body) : {};
  paymobCalls.push({ url: u, body });
  const json = (obj, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
  if (u.endsWith("/auth/tokens")) return json({ token: "auth-token" });
  if (u.endsWith("/ecommerce/orders")) return json({ id: 5000 + paymobCalls.length });
  if (u.endsWith("/acceptance/payment_keys")) return json({ token: "pay-key-" + body.order_id });
  if (u.endsWith("/acceptance/void_refund/refund")) {
    if (refundMode === "5xx") return json({ message: "gateway_down" }, 503);
    if (refundMode === "4xx") return json({ message: "refund_not_allowed" }, 400);
    if (refundMode === "network") throw new TypeError("fetch failed");
    return json({ id: ++nextTxnId, success: true, is_refunded: true, amount_cents: body.amount_cents });
  }
  return json({ message: "not_found" }, 404);
};

const { initDb, sequelize, User, Subscription, PaymentAttempt, WebhookEvent, OutboxMessage, ApprovalRequest, AuditLog } =
  await import("./db.js");
const { runPaymentMaintenance } = await import("./payments.js");
const { default: app } = await import("./index.js");

let server, base, memberCookie, adminCookie, admin2Cookie, routeDepsForMaintenance;

async function req(route, method = "GET", body, cookie, headers = {}) {
  const r = await realFetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function signup(email) {
  return (await signupLogin(req, { name: "Pay " + email, email, password: "abcdef1234", persona: "launchpad" })).cookie;
}

// Build a Paymob-style signed webhook for a transaction.
const HMAC_FIELDS = ["amount_cents","created_at","currency","error_occured","has_parent_transaction","id","integration_id","is_3d_secure","is_auth","is_capture","is_refunded","is_standalone_payment","is_voided","order","owner","pending","source_data_pan","source_data_sub_type","source_data_type","success"];
function signedWebhook(txn, secret = process.env.PAYMOB_HMAC_SECRET) {
  const pick = (f) => {
    if (f === "order") return txn.order.id;
    if (f === "source_data_pan") return txn.source_data.pan;
    if (f === "source_data_sub_type") return txn.source_data.sub_type;
    if (f === "source_data_type") return txn.source_data.type;
    return txn[f];
  };
  const concat = HMAC_FIELDS.map((f) => { const v = pick(f); return typeof v === "boolean" ? String(v) : v == null ? "" : String(v); }).join("");
  const hmac = crypto.createHmac("sha512", secret).update(concat).digest("hex");
  return { path: `/payments/webhook/paymob?hmac=${hmac}`, body: { type: "TRANSACTION", obj: txn } };
}
// Provider order id per attempt (filled as attempts are saved), so signed
// callbacks carry the order id Paymob would send for that attempt.
const orderIds = new Map();
function txnFor(attemptId, amountEgp, overrides = {}) {
  return {
    id: ++nextTxnId, amount_cents: amountEgp * 100, currency: "EGP", created_at: "2026-11-03T10:00:00.000000",
    error_occured: false, has_parent_transaction: false, integration_id: 12345, is_3d_secure: true, is_auth: false,
    is_capture: false, is_refunded: false, is_standalone_payment: true, is_voided: false, owner: 1, pending: false,
    success: true, order: { id: orderIds.get(attemptId) ?? 777, merchant_order_id: `usam-${attemptId}` },
    source_data: { pan: "2346", sub_type: "MasterCard", type: "card" }, ...overrides,
  };
}
async function startPaidSubscription(cookie, key, planCode = "plus", billingCycle = "monthly") {
  const r = await realFetch(base + "/api/v1/subscriptions", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, "Idempotency-Key": key },
    body: JSON.stringify({ planCode, billingCycle }),
  });
  return { status: r.status, body: await r.json() };
}

before(async () => {
  await initDb();
  PaymentAttempt.addHook("afterSave", (a) => { if (a.providerOrderId) orderIds.set(a.id, a.providerOrderId); });
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  memberCookie = await signup("payer@example.test");
  adminCookie = await signup("payadmin@example.test");
  await User.update({ role: "admin" }, { where: { email: "payadmin@example.test" } });
  admin2Cookie = await signup("payadmin2@example.test");
  await User.update({ role: "admin" }, { where: { email: "payadmin2@example.test" } });
});

// Two-person refund: one admin requests, a different admin approves.
async function refundVia(attemptId, body) {
  const asked = await req(`/admin/payments/${attemptId}/refund`, "POST", { reason: "customer asked for money back", ...body }, adminCookie);
  if (asked.status !== 201) return asked;
  return req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
}
after(async () => {
  globalThis.fetch = realFetch;
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("paid checkout opens a real hosted checkout and does NOT activate the subscription", async () => {
  const cfg = await req("/payments/config");
  assert.equal(cfg.body.configured, true);
  const r = await startPaidSubscription(memberCookie, "pay-key-000000001");
  assert.equal(r.status, 202);
  assert.equal(r.body.status, "pending_payment");
  assert.equal(r.body.checkout.configured, true);
  assert.match(r.body.checkout.checkoutUrl, /acceptance\/iframes\/999\?payment_token=pay-key-/);
  // The price came from the Plan row (149), not the client.
  assert.equal(r.body.amountEgp, 149);
  const billing = await req("/billing", "GET", null, memberCookie);
  assert.equal(billing.body.subscription.status, "pending_payment");
  const perks = await req("/perks", "GET", null, memberCookie);
  assert.equal(perks.body.access.eligible, false);
});

test("replaying the same idempotency key reuses the Paymob order (no duplicate order)", async () => {
  const before = paymobCalls.filter((c) => c.url.endsWith("/ecommerce/orders")).length;
  const again = await startPaidSubscription(memberCookie, "pay-key-000000001");
  assert.equal(again.status, 202);
  assert.ok(again.body.checkout.checkoutUrl);
  const after = paymobCalls.filter((c) => c.url.endsWith("/ecommerce/orders")).length;
  assert.equal(after, before, "a retry must not create a second Paymob order");
});

test("with the provider live, manual activation is super_admin only", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const url = `/admin/subscriptions/${attempt.SubscriptionId}/activate`;
  const denied = await req(url, "PATCH", { confirmed: true }, adminCookie);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error, "super_admin_required");
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "pending_payment");
  // A super_admin passes the gate (a different fresh pending sub would be needed to
  // activate; an unknown id proves the gate is open without touching state).
  await User.update({ role: "super_admin" }, { where: { email: "payadmin@example.test" } });
  const open = await req(`/admin/subscriptions/00000000-0000-4000-8000-000000000000/activate`, "PATCH", { confirmed: true }, adminCookie);
  assert.equal(open.status, 404);
  await User.update({ role: "admin" }, { where: { email: "payadmin@example.test" } });
});

test("webhook with a forged signature is rejected and changes nothing", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const w = signedWebhook(txnFor(attempt.id, 149), "attacker-guessed-secret");
  const r = await req(w.path, "POST", w.body);
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "invalid_signature");
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "pending_payment");
  // Missing signature entirely.
  const none = await req("/payments/webhook/paymob", "POST", { type: "TRANSACTION", obj: txnFor(attempt.id, 149) });
  assert.equal(none.status, 400);
});

test("a validly signed success for the WRONG amount is refused (no activation)", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const w = signedWebhook(txnFor(attempt.id, 1)); // paid EGP 1 instead of 149
  const r = await req(w.path, "POST", w.body);
  assert.equal(r.status, 200);
  assert.equal(r.body.flagged, "amount_mismatch");
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "pending_payment");
  assert.equal((await PaymentAttempt.findByPk(attempt.id)).failureCode, "amount_mismatch");
});

test("a validly signed success in the wrong currency is refused", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const w = signedWebhook(txnFor(attempt.id, 149, { currency: "USD" }));
  const r = await req(w.path, "POST", w.body);
  assert.equal(r.body.flagged, "amount_mismatch");
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "pending_payment");
});

test("a pending (non-final) callback changes nothing", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const w = signedWebhook(txnFor(attempt.id, 149, { pending: true, success: false }));
  const r = await req(w.path, "POST", w.body);
  assert.equal(r.body.pending, true);
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "pending_payment");
});

test("a correct signed success activates, grants entitlement, and a duplicate is a no-op", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const txn = txnFor(attempt.id, 149);
  const w = signedWebhook(txn);
  const first = await req(w.path, "POST", w.body);
  assert.equal(first.status, 200);
  const sub = await Subscription.findByPk(attempt.SubscriptionId);
  assert.equal(sub.status, "active");
  assert.ok(sub.endsAt > new Date());
  assert.equal((await PaymentAttempt.findByPk(attempt.id)).status, "paid");
  assert.equal((await req("/perks", "GET", null, memberCookie)).body.access.eligible, true);

  const emailsBefore = await OutboxMessage.count({ where: { kind: "email" } });
  const dup = await req(w.path, "POST", w.body);
  assert.equal(dup.body.deduped, true);
  assert.equal(await OutboxMessage.count({ where: { kind: "email" } }), emailsBefore, "duplicate must not re-send email");
  assert.equal(await WebhookEvent.count({ where: { eventId: String(txn.id) } }), 1);
});

test("a late failure callback cannot downgrade an already-paid attempt", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const w = signedWebhook(txnFor(attempt.id, 149, { success: false }));
  await req(w.path, "POST", w.body);
  assert.equal((await PaymentAttempt.findByPk(attempt.id)).status, "paid");
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "active");
});

test("partial refund keeps the membership; full refund revokes it; provider is really called", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const callsBefore = paymobCalls.filter((c) => c.url.endsWith("/void_refund/refund")).length;

  // Member cannot refund.
  assert.equal((await req(`/admin/payments/${attempt.id}/refund`, "POST", { amountEgp: 10 }, memberCookie)).status, 403);

  const partial = await refundVia(attempt.id, { amountEgp: 49 });
  assert.equal(partial.status, 200);
  assert.equal(partial.body.providerConfirmed, true);
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "active");
  assert.equal((await PaymentAttempt.findByPk(attempt.id)).refundedAmountEgp, 49);

  // Over-refunding is rejected.
  assert.equal((await refundVia(attempt.id, { amountEgp: 500 })).status, 400);

  const full = await refundVia(attempt.id, { amountEgp: 100 });
  assert.equal(full.status, 200);
  assert.equal((await PaymentAttempt.findByPk(attempt.id)).status, "refunded");
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "canceled");
  assert.equal(paymobCalls.filter((c) => c.url.endsWith("/void_refund/refund")).length, callsBefore + 2);
  assert.equal((await req("/perks", "GET", null, memberCookie)).body.access.eligible, false);
});

test("a success callback for a refunded payment cannot resurrect the subscription", async () => {
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  const w = signedWebhook(txnFor(attempt.id, 149));
  await req(w.path, "POST", w.body);
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "canceled");
});

// A member with a PAID attempt (via the signed webhook) for the approval tests.
async function paidAttemptFor(email, key) {
  const cookie = await signup(email);
  const started = await startPaidSubscription(cookie, key);
  assert.equal(started.status, 202);
  const user = await User.findOne({ where: { email } });
  const attempt = await PaymentAttempt.findOne({ where: { UserId: user.id } });
  const w = signedWebhook(txnFor(attempt.id, 149));
  assert.equal((await req(w.path, "POST", w.body)).status, 200);
  return PaymentAttempt.findByPk(attempt.id);
}

test("refund approval: a failure AFTER the provider refund never reopens the request", async () => {
  const attempt = await paidAttemptFor("afterprov@example.test", "pay-key-0000000a1");
  const refundCalls = () => paymobCalls.filter((c) => c.url.endsWith("/void_refund/refund")).length;
  const asked = await req(`/admin/payments/${attempt.id}/refund`, "POST", { amountEgp: 40, reason: "customer asked for money back" }, adminCookie);
  assert.equal(asked.status, 201);
  const before = refundCalls();
  // Make issueRefund's own audit write throw after the provider call succeeded.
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
  assert.equal(refundCalls(), before + 1, "provider was called once");
  const row = await ApprovalRequest.findByPk(asked.body.id);
  assert.notEqual(row.status, "pending");
  assert.equal(row.status, "needs_review");
  assert.equal(row.executedAt, null);
  // A second approve is refused, so the provider is not called again.
  const second = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
  assert.equal(second.status, 409);
  assert.equal(second.body.error, "request_not_pending");
  assert.equal(refundCalls(), before + 1);
  // super_admin sees it under needs_review; a plain admin does not.
  assert.equal((await req("/admin/approvals?status=needs_review", "GET", null, adminCookie)).status, 403);
});

test("refund approval: a provider timeout or 5xx is provider_unknown, goes to needs_review and blocks a new request", async () => {
  for (const [i, mode] of ["5xx", "network"].entries()) {
    const attempt = await paidAttemptFor(`unknown${i}@example.test`, `pay-key-0000000d${i}`);
    const asked = await req(`/admin/payments/${attempt.id}/refund`, "POST", { amountEgp: 30, reason: "member asked for a refund" }, adminCookie);
    assert.equal(asked.status, 201);
    refundMode = mode;
    let r;
    try {
      r = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
    } finally {
      refundMode = "ok";
    }
    assert.equal(r.status, 502, mode);
    assert.equal(r.body.error, "provider_unknown", mode);
    const row = await ApprovalRequest.findByPk(asked.body.id);
    assert.equal(row.status, "needs_review", mode);
    assert.equal(row.executedAt, null);
    assert.equal((await PaymentAttempt.findByPk(attempt.id)).refundedAmountEgp, 0, "nothing recorded locally");
    // The same request cannot be approved again ...
    const again = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
    assert.equal(again.status, 409);
    assert.equal(again.body.error, "request_not_pending");
    // ... and a new refund request for that payment is refused until reviewed.
    const second = await req(`/admin/payments/${attempt.id}/refund`, "POST", { amountEgp: 30, reason: "try the refund once more" }, adminCookie);
    assert.equal(second.status, 409);
    assert.equal(second.body.error, "refund_review_pending");
  }
});

test("refund request: only one pending request per payment, even when two arrive together", async () => {
  const attempt = await paidAttemptFor("onepending@example.test", "pay-key-0000000g1");
  const body = { amountEgp: 15, reason: "member asked for a refund" };
  const [a, b] = await Promise.all([
    req(`/admin/payments/${attempt.id}/refund`, "POST", body, adminCookie),
    req(`/admin/payments/${attempt.id}/refund`, "POST", body, adminCookie),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  assert.equal([a, b].find((x) => x.status === 409).body.error, "request_already_pending");
  assert.equal(await ApprovalRequest.count({ where: { targetId: attempt.id, status: "pending" } }), 1);
  // An expired pending row does not hold the slot.
  await ApprovalRequest.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { targetId: attempt.id, status: "pending" } });
  const fresh = await req(`/admin/payments/${attempt.id}/refund`, "POST", body, adminCookie);
  assert.equal(fresh.status, 201);
});

test("refund approval: an approved row with no executedAt also blocks a new refund request", async () => {
  const attempt = await paidAttemptFor("unexecuted@example.test", "pay-key-0000000e1");
  const asked = await req(`/admin/payments/${attempt.id}/refund`, "POST", { amountEgp: 20, reason: "goodwill refund for outage" }, adminCookie);
  assert.equal(asked.status, 201);
  await ApprovalRequest.update({ status: "approved", executedAt: null }, { where: { id: asked.body.id } });
  const second = await req(`/admin/payments/${attempt.id}/refund`, "POST", { amountEgp: 20, reason: "goodwill refund for outage" }, adminCookie);
  assert.equal(second.status, 409);
  assert.equal(second.body.error, "refund_review_pending");
});

test("refund approval: a clear provider 4xx refusal reopens the request (no money moved)", async () => {
  const attempt = await paidAttemptFor("refused@example.test", "pay-key-0000000f1");
  const asked = await req(`/admin/payments/${attempt.id}/refund`, "POST", { amountEgp: 25, reason: "member asked for a refund" }, adminCookie);
  assert.equal(asked.status, 201);
  refundMode = "4xx";
  let r;
  try {
    r = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
  } finally {
    refundMode = "ok";
  }
  assert.equal(r.status, 502);
  assert.equal(r.body.error, "provider_refund_rejected");
  assert.equal((await ApprovalRequest.findByPk(asked.body.id)).status, "pending");
  assert.equal((await PaymentAttempt.findByPk(attempt.id)).refundedAmountEgp, 0);
});

test("refund approval: success sets executedAt; a changed paid amount is request_stale", async () => {
  const attempt = await paidAttemptFor("stalerefund@example.test", "pay-key-0000000b1");
  const ok = await refundVia(attempt.id, { amountEgp: 10 });
  assert.equal(ok.status, 200);
  const done = await ApprovalRequest.findOne({ where: { targetId: attempt.id, status: "approved" } });
  assert.ok(done.executedAt);

  const asked = await req(`/admin/payments/${attempt.id}/refund`, "POST", { amountEgp: 10, reason: "second goodwill refund" }, adminCookie);
  assert.equal(asked.status, 201);
  await PaymentAttempt.update({ amountEgp: 150 }, { where: { id: attempt.id } });
  const calls = paymobCalls.filter((c) => c.url.endsWith("/void_refund/refund")).length;
  const stale = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "request_stale");
  assert.equal(paymobCalls.filter((c) => c.url.endsWith("/void_refund/refund")).length, calls, "no provider call");
  assert.equal((await ApprovalRequest.findByPk(asked.body.id)).status, "pending");
});

test("activation approval: a plan or price change after the request is request_stale and nothing activates", async () => {
  const cookie = await signup("staleactivate@example.test");
  const started = await startPaidSubscription(cookie, "pay-key-0000000c1");
  assert.equal(started.status, 202);
  const subId = (await Subscription.findOne({ where: { UserId: (await User.findOne({ where: { email: "staleactivate@example.test" } })).id } })).id;
  await User.update({ role: "super_admin" }, { where: { email: ["payadmin@example.test", "payadmin2@example.test"] } });
  try {
    const asked = await req(`/admin/subscriptions/${subId}/activate`, "PATCH", { confirmed: true, reason: "bank transfer seen" }, adminCookie);
    assert.equal(asked.status, 201);
    await Subscription.update({ billingCycle: "yearly" }, { where: { id: subId } });
    const stale = await req(`/admin/approvals/${asked.body.id}/approve`, "POST", {}, admin2Cookie);
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, "request_stale");
    assert.equal((await Subscription.findByPk(subId)).status, "pending_payment");
    // The claim rolled back with the transaction: still pending, still approvable later.
    assert.equal((await ApprovalRequest.findByPk(asked.body.id)).status, "pending");
  } finally {
    await User.update({ role: "admin" }, { where: { email: ["payadmin@example.test", "payadmin2@example.test"] } });
  }
});

test("billing history lists the member's own payments only", async () => {
  const mine = await req("/payments/mine", "GET", null, memberCookie);
  assert.equal(mine.status, 200);
  assert.ok(mine.body.items.length >= 1);
  const other = await req("/payments/mine", "GET", null, adminCookie);
  assert.equal(other.body.items.length, 0);
  assert.equal((await req("/payments/mine")).status, 401);
});

test("maintenance expires abandoned pending payments, ended terms, and sends one renewal reminder", async () => {
  const cookie = await signup("maint@example.test");
  const user = await User.findOne({ where: { email: "maint@example.test" } });
  const { Plan } = await import("./db.js");
  const plus = await Plan.findOne({ where: { code: "plus" } });

  // (a) abandoned pending > 24h
  const stale = await Subscription.create({ UserId: user.id, PlanId: plus.id, billingCycle: "monthly", status: "pending_payment", amountEgp: 149 });
  await Subscription.update({ createdAt: new Date(Date.now() - 25 * 3600_000) }, { where: { id: stale.id }, silent: true });
  // (b) ended active term
  const ended = await Subscription.create({ UserId: user.id, PlanId: plus.id, billingCycle: "monthly", status: "active", amountEgp: 149, startsAt: new Date(Date.now() - 40 * 86400_000), endsAt: new Date(Date.now() - 1000) });
  // (c) ends in 3 days
  const soonUser = await User.findOne({ where: { email: "payer@example.test" } });
  const soon = await Subscription.create({ UserId: soonUser.id, PlanId: plus.id, billingCycle: "monthly", status: "active", amountEgp: 149, startsAt: new Date(), endsAt: new Date(Date.now() + 3 * 86400_000) });

  const deps = { sequelize, Op: (await import("sequelize")).Op, User, Plan, Subscription, PaymentAttempt, notify: async () => {} };
  const stats = await runPaymentMaintenance(deps);
  assert.ok(stats.expiredPending >= 1);
  assert.ok(stats.expiredActive >= 1);
  assert.ok(stats.reminders >= 1);
  assert.equal((await Subscription.findByPk(stale.id)).status, "expired");
  assert.equal((await Subscription.findByPk(ended.id)).status, "expired");
  assert.ok((await Subscription.findByPk(soon.id)).renewalReminderSentAt);

  const again = await runPaymentMaintenance(deps);
  assert.equal(again.reminders, 0, "reminder must be sent only once per term");
  void cookie;
});

// ---- Paid events (tickets) -------------------------------------------------
test("paid event tickets: seat hold, capacity, webhook confirmation, refund releases the seat", async () => {
  const { Registration, Event, Community, Plan } = await import("./db.js");
  const { Op } = await import("sequelize");
  const community = await Community.findOne({ where: { slug: "launchpad" } });
  const startsAt = new Date(Date.now() + 7 * 86400_000).toISOString();
  // Admin validation: a paid event needs a whole positive price.
  for (const bad of [{ priceEgp: 0 }, { priceEgp: -5 }, { priceEgp: 9.5 }, { priceEgp: "abc" }]) {
    const r = await req("/admin/events", "POST", { title: "Bad paid", startsAt, capacity: 1, community: "launchpad", priceType: "paid", ...bad }, adminCookie);
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  assert.equal((await req("/admin/events", "POST", { title: "Paid by member", startsAt, capacity: 1, community: "launchpad", priceType: "paid", priceEgp: 250 }, memberCookie)).status, 403);
  const created = await req("/admin/events", "POST", { title: "Founders Dinner", startsAt, capacity: 1, community: "launchpad", priceType: "paid", priceEgp: 250 }, adminCookie);
  assert.equal(created.status, 201);
  const eventId = created.body.id;

  const buyer = await signup("ticket-a@example.test");
  const rival = await signup("ticket-b@example.test");
  const attemptsBefore = await PaymentAttempt.count();
  const hold = await req(`/events/${eventId}/register`, "POST", undefined, buyer);
  assert.equal(hold.status, 202);
  assert.equal(hold.body.status, "pending_payment");
  assert.equal(hold.body.amountEgp, 250, "price comes from the event, not the client");
  assert.match(hold.body.checkoutUrl, /^https:\/\/accept\.paymob\.com\/api\/acceptance\/iframes\/999\?payment_token=/);
  assert.equal(await PaymentAttempt.count(), attemptsBefore + 1);
  // Retrying reuses the open hold + attempt.
  const again = await req(`/events/${eventId}/register`, "POST", undefined, buyer);
  assert.equal(again.body.paymentAttemptId, hold.body.paymentAttemptId);
  assert.equal(await PaymentAttempt.count(), attemptsBefore + 1);

  const view = (await req(`/events/${eventId}`, "GET", undefined, buyer)).body.item;
  assert.equal(view.myRegistration.status, "pending_payment");
  assert.equal(view.seatsLeft, 0, "the held seat is not sold twice");
  assert.equal((await req(`/events/${eventId}/ticket`, "GET", undefined, buyer)).status, 404, "no ticket before payment");
  const full = await req(`/events/${eventId}/register`, "POST", undefined, rival);
  assert.equal(full.status, 409);
  assert.equal(full.body.error, "event_full");

  // Wrong amount is refused; the correct signed success issues the ticket.
  const bad = signedWebhook(txnFor(hold.body.paymentAttemptId, 25));
  await req(bad.path, "POST", bad.body);
  assert.equal((await Registration.findOne({ where: { EventId: eventId, status: "registered" } })), null);
  const good = signedWebhook(txnFor(hold.body.paymentAttemptId, 250));
  assert.equal((await req(good.path, "POST", good.body)).status, 200);
  const ticket = await req(`/events/${eventId}/ticket`, "GET", undefined, buyer);
  assert.equal(ticket.status, 200);
  assert.match(ticket.body.ticket.code, /^[0-9A-F]{20}$/);
  const buyerUser = await User.findOne({ where: { email: "ticket-a@example.test" } });
  const mails = (await OutboxMessage.findAll({ where: { kind: "email" } })).map((m) => JSON.parse(m.payload)).filter((p) => p.to === buyerUser.email);
  assert.ok(mails.some((m) => m.template === "eventTicket" && m.args.ticketCode === ticket.body.ticket.code));
  assert.ok(!mails.some((m) => m.template === "subscriptionActive"), "a ticket is not a membership");
  // Duplicate webhook is a no-op (same ticket).
  await req(good.path, "POST", good.body);
  assert.equal((await req(`/events/${eventId}/ticket`, "GET", undefined, buyer)).body.ticket.code, ticket.body.ticket.code);
  // Billing history labels the payment with the event.
  const mine = await req("/payments/mine", "GET", null, buyer);
  assert.equal(mine.body.items[0].event.title, "Founders Dinner");
  assert.equal(mine.body.items[0].status, "paid");

  // A paid ticket cannot be self-cancelled (refund path instead).
  const cancel = await req(`/events/${eventId}/register`, "DELETE", undefined, buyer);
  assert.equal(cancel.status, 409);
  assert.equal(cancel.body.error, "paid_ticket_refund_required");

  // Full refund releases the seat; the rival can now buy.
  const refund = await refundVia(hold.body.paymentAttemptId, {});
  assert.equal(refund.status, 200);
  assert.equal((await Registration.findOne({ where: { EventId: eventId, UserId: buyerUser.id } })).status, "cancelled");
  const second = await req(`/events/${eventId}/register`, "POST", undefined, rival);
  assert.equal(second.status, 202);

  // Abandoned hold: maintenance releases it after the window.
  await Registration.update({ paymentExpiresAt: new Date(Date.now() - 1000) }, { where: { EventId: eventId, status: "pending_payment" } });
  const stats = await runPaymentMaintenance({ sequelize, Op, User, Plan, Subscription, PaymentAttempt, Registration, Event, notify: async () => {} });
  assert.ok(stats.releasedHolds >= 1);
  assert.equal((await PaymentAttempt.findByPk(second.body.paymentAttemptId)).status, "canceled");
  assert.equal((await req(`/events/${eventId}`, "GET", undefined, rival)).body.item.seatsLeft, 1);
  // Resuming an expired hold's checkout is refused.
  assert.equal((await req(`/payments/checkout/${second.body.paymentAttemptId}`, "POST", undefined, rival)).status, 409);
});
test("cancelling a paid event refunds every ticket through the provider and notifies registrants", async () => {
  const { Registration, Notification } = await import("./db.js");
  const startsAt = new Date(Date.now() + 9 * 86400_000).toISOString();
  const ev = await req("/admin/events", "POST", { title: "Cancelled Gala", startsAt, capacity: 5, community: "launchpad", priceType: "paid", priceEgp: 120 }, adminCookie);
  const buyers = [await signup("gala-a@example.test"), await signup("gala-b@example.test")];
  const attempts = [];
  for (const c of buyers) {
    const h = await req(`/events/${ev.body.id}/register`, "POST", undefined, c);
    const w = signedWebhook(txnFor(h.body.paymentAttemptId, 120));
    await req(w.path, "POST", w.body);
    attempts.push(h.body.paymentAttemptId);
  }
  const holder = await signup("gala-c@example.test");
  await req(`/events/${ev.body.id}/register`, "POST", undefined, holder); // unpaid hold
  const before = (await req("/admin/events", "GET", null, adminCookie)).body.items.find((x) => x.id === ev.body.id);
  assert.equal(before.registeredCount, 2);
  assert.equal(before.netRevenueEgp, 240);
  assert.equal((await req(`/admin/events/${ev.body.id}`, "PATCH", { status: "cancelled" }, memberCookie)).status, 403);
  // Capacity can never drop below confirmed seats.
  assert.equal((await req(`/admin/events/${ev.body.id}`, "PATCH", { capacity: 1 }, adminCookie)).status, 400);
  const refundsBefore = paymobCalls.filter((c) => c.url.endsWith("/void_refund/refund")).length;
  const r = await req(`/admin/events/${ev.body.id}`, "PATCH", { status: "cancelled" }, adminCookie);
  assert.equal(r.status, 200);
  assert.equal(r.body.refunds.length, 2);
  assert.ok(r.body.refunds.every((x) => x.ok));
  assert.equal(paymobCalls.filter((c) => c.url.endsWith("/void_refund/refund")).length, refundsBefore + 2);
  for (const id of attempts) assert.equal((await PaymentAttempt.findByPk(id)).status, "refunded");
  assert.equal(await Registration.count({ where: { EventId: ev.body.id, status: { [(await import("sequelize")).Op.ne]: "cancelled" } } }), 0);
  const after = (await req("/admin/events", "GET", null, adminCookie)).body.items.find((x) => x.id === ev.body.id);
  assert.equal(after.netRevenueEgp, 0);
  assert.equal(after.status, "cancelled");
  // Registrants are told; the page still explains the cancellation.
  const u = await User.findOne({ where: { email: "gala-a@example.test" } });
  assert.ok(await Notification.findOne({ where: { UserId: u.id, kind: "event_cancelled" } }));
  const page = await req(`/events/${ev.body.id}`, "GET", undefined, buyers[0]);
  assert.equal(page.body.item.status, "cancelled");
  assert.equal((await req(`/events/${ev.body.id}/register`, "POST", undefined, holder)).status, 404, "no new registrations");
  assert.equal((await req(`/admin/events/${ev.body.id}`, "PATCH", { status: "published" }, adminCookie)).status, 409, "a cancelled event stays cancelled");
});
test("S4: a signed success whose order.id is not this attempt's provider order is refused", async () => {
  const r0 = await startPaidSubscription(await signup("s4payer@example.test"), "pay-key-s4-0000001");
  assert.equal(r0.status, 202);
  const attempt = await PaymentAttempt.findOne({ order: [["createdAt", "DESC"]] });
  assert.ok(attempt.providerOrderId);
  const wrong = signedWebhook(txnFor(attempt.id, 149, { order: { id: 424242, merchant_order_id: `usam-${attempt.id}` } }));
  const r = await req(wrong.path, "POST", wrong.body);
  assert.equal(r.status, 200);
  assert.equal(r.body.flagged, "order_id_mismatch");
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "pending_payment");
  // A missing order id is refused too.
  const none = signedWebhook(txnFor(attempt.id, 149, { order: { id: "", merchant_order_id: `usam-${attempt.id}` } }));
  assert.equal((await req(none.path, "POST", none.body)).body.flagged, "order_id_mismatch");
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "pending_payment");
  // The matching order id (as a number or string) is accepted.
  const ok = signedWebhook(txnFor(attempt.id, 149));
  const good = await req(ok.path, "POST", ok.body);
  assert.equal(good.status, 200);
  assert.equal(good.body.flagged, undefined);
  assert.equal((await Subscription.findByPk(attempt.SubscriptionId)).status, "active");
});
