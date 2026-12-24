// Admin "Payment gateway" screen: status without secrets, and the audited,
// step-up protected, rate limited read-only "Test connection" against the MOCK
// MPGS gateway (server/mpgs-mock.js). No real network, no real credentials.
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
process.env.MPGS_TIMEOUT_MS = "300";
process.env.MFA_ENCRYPTION_KEY = "ab".repeat(32);
const gw = await startMockGateway();
Object.assign(process.env, mockGatewayEnv(gw));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-gwadmin-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AuditLog } = await import("./db.js");
const { config } = await import("./config.js");
const { default: mpgs } = await import("./mpgs.js");
const { generateRecoveryCodes, encryptSecret, base32Encode } = await import("./mfa.js");
const { default: app } = await import("./index.js");

let server, base;
const cookies = {};
const ids = {};
const codes = {};
const PW = "abcdef1234";
const realFetch = globalThis.fetch;
async function raw(route, method = "GET", body, cookie) {
  const r = await realFetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined || method === "GET" ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: json, text, cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function mk(key, role, mfa) {
  const email = `${key}@example.test`;
  const r = await signupLogin((route, method, body, cookie) => raw(route, method, body, cookie), { name: "User " + key, email, password: PW, persona: "launchpad" });
  if (role !== "member") await User.update({ role }, { where: { email } });
  cookies[key] = r.cookie;
  ids[key] = (await User.findOne({ where: { email } })).id;
  if (mfa) {
    const { codes: list, hashes } = generateRecoveryCodes(40);
    codes[key] = list;
    await User.update({ mfaEnabledAt: new Date(), mfaSecretEnc: encryptSecret(base32Encode(crypto.randomBytes(20))), mfaRecoveryHashes: JSON.stringify(hashes) }, { where: { id: ids[key] } });
  }
}
const as = (key) => (route, method = "GET", body) => raw(route, method, body, cookies[key]);
const SA = as("sa"), AD = as("ad"), MEM = as("mem"), SA_NOMFA = as("sa_nomfa");
const su = () => ({ password: PW, code: codes.sa.shift() });
const TEST = "/admin/payment-gateway/test";
const lastTestAudit = () => AuditLog.findOne({ where: { action: "payment_gateway_test" }, order: [["createdAt", "DESC"]] });
const SECRETS = [MOCK_PASSWORD, MOCK_NOTIFY_SECRET, MOCK_MERCHANT, "Basic "];
const noSecrets = (text, extra = []) => {
  for (const s of [...SECRETS, ...extra]) assert.ok(!String(text).includes(s), `secret-like value leaked: ${s.slice(0, 4)}...`);
};
const saved = { ...config.mpgs };
const restore = () => Object.assign(config.mpgs, saved);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await mk("sa", "super_admin", true);
  await mk("sa_nomfa", "super_admin", false);
  await mk("ad", "admin", false);
  await mk("mem", "member", false);
});
after(async () => {
  server.close();
  await gw.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("permissions: anonymous 401, member 403, admin 403, super admin 200", async () => {
  for (const [m, r] of [["GET", "/admin/payment-gateway"], ["POST", TEST]]) {
    assert.equal((await raw(r, m, {})).status, 401, `anon ${m}`);
    assert.equal((await MEM(r, m, {})).status, 403, `member ${m}`);
    assert.equal((await AD(r, m, {})).status, 403, `admin ${m}`);
  }
  assert.equal((await SA("/admin/payment-gateway")).status, 200);
});

test("status shows configured/missing, origin, version, currency, notification URL and never a value", async () => {
  gw.reset();
  const r = await SA("/admin/payment-gateway");
  assert.equal(r.body.paymentsEnabled, true);
  assert.deepEqual(r.body.settings.map((s) => [s.name, s.state]), [
    ["MPGS_MERCHANT_ID", "configured"], ["MPGS_API_PASSWORD", "configured"], ["MPGS_GATEWAY_URL", "configured"], ["MPGS_WEBHOOK_SECRET", "configured"],
  ]);
  assert.equal(r.body.gatewayOrigin, gw.url);
  assert.equal(r.body.apiVersion, "100");
  assert.equal(r.body.currency, "EGP");
  assert.ok(r.body.notificationUrl.endsWith("/api/v1/payments/mpgs/notify"));
  assert.equal(r.body.notificationHeader, "X-Notification-Secret");
  assert.equal(typeof r.body.needsReview, "number");
  assert.equal(typeof r.body.refunds.pending, "number");
  assert.equal(typeof r.body.refunds.unknown, "number");
  assert.ok("lastReconcile" in r.body);
  noSecrets(r.text);
  assert.equal(r.text.includes("TESTUSAM"), false);
});

test("status: missing values are reported as missing; a gateway URL with a path or login is cut to its origin", async () => {
  try {
    config.mpgs.apiPassword = "";
    config.mpgs.webhookSecret = "";
    config.mpgs.configured = false;
    config.mpgs.gatewayUrl = "https://user:pw@gateway.example.test/some/path?x=1";
    const r = await SA("/admin/payment-gateway");
    const st = Object.fromEntries(r.body.settings.map((s) => [s.name, s.state]));
    assert.equal(st.MPGS_API_PASSWORD, "missing");
    assert.equal(st.MPGS_WEBHOOK_SECRET, "missing");
    assert.equal(st.MPGS_MERCHANT_ID, "configured");
    assert.equal(r.body.gatewayOrigin, null, "a URL that carries a login is never shown");
    assert.ok(!r.text.includes("user:pw") && !r.text.includes("/some/path"));
    config.mpgs.gatewayUrl = "https://gateway.example.test/some/path?x=1";
    assert.equal((await SA("/admin/payment-gateway")).body.gatewayOrigin, "https://gateway.example.test");
  } finally {
    restore();
  }
});

test("test connection: step-up is required (no code, wrong password, no MFA enrolled)", async () => {
  gw.reset();
  assert.equal((await SA(TEST, "POST", {})).status, 401);
  assert.equal((await SA(TEST, "POST", { password: "wrongpass99", code: codes.sa[0] })).status, 401);
  assert.equal((await SA(TEST, "POST", { password: PW, code: "000000" })).status, 401);
  assert.equal((await SA_NOMFA(TEST, "POST", { password: PW, code: "123456" })).status, 409);
  assert.equal(gw.calls.length, 0, "no gateway call without a passed step-up");
});

test("test connection success: one read-only GET, no order, no session, audited without secrets", async () => {
  gw.reset();
  const r = await SA(TEST, "POST", su());
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.code, "ok");
  assert.equal(r.body.paymentsEnabled, true);
  assert.equal(gw.calls.length, 1);
  assert.equal(gw.calls[0].method, "GET");
  assert.match(gw.calls[0].path, /\/paymentOptionsInquiry$/);
  assert.deepEqual(gw.calls[0].body, {});
  assert.equal(gw.orders.size, 0);
  noSecrets(r.text);
  const a = await lastTestAudit();
  assert.ok(a);
  const d = JSON.parse(a.details);
  assert.equal(d.ok, true);
  assert.equal(d.code, "ok");
  assert.ok(d.ip !== undefined && d.requestId !== undefined);
  noSecrets(a.details, [gw.url]);
  const st = await SA("/admin/payment-gateway");
  assert.ok(st.body.lastSuccess?.at, "last successful call is recorded");
});

test("test connection with a bad API password: unauthorized, last failure recorded, secret never echoed", async () => {
  gw.reset();
  const wrong = "wrong-secret-value-123";
  try {
    config.mpgs.apiPassword = wrong;
    const r = await SA(TEST, "POST", su());
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, false);
    assert.equal(r.body.code, "unauthorized");
    assert.equal(r.body.httpStatus, 401);
    noSecrets(r.text, [wrong, "bad credentials"]);
    const a = await lastTestAudit();
    assert.equal(JSON.parse(a.details).code, "unauthorized");
    noSecrets(a.details, [wrong, "bad credentials"]);
    const st = await SA("/admin/payment-gateway");
    assert.equal(st.body.lastFailure.code, "mpgs_http_401");
    noSecrets(st.text, [wrong]);
  } finally {
    restore();
  }
});

test("test connection: gateway timeout, gateway 5xx and unreachable host are plain codes", async () => {
  gw.reset();
  gw.inquiryMode = "hang";
  const t = await SA(TEST, "POST", su());
  assert.equal(t.body.ok, false);
  assert.equal(t.body.code, "timeout");
  gw.inquiryMode = "5xx";
  const g = await SA(TEST, "POST", su());
  assert.equal(g.body.code, "gateway_error");
  assert.equal(g.body.httpStatus, 503);
  gw.reset();
  try {
    config.mpgs.gatewayUrl = "http://127.0.0.1:1"; // nothing listens here
    const n = await SA(TEST, "POST", su());
    assert.equal(n.body.code, "network_error");
  } finally {
    restore();
  }
  const st = await SA("/admin/payment-gateway");
  assert.ok(st.body.lastFailure.at);
});

test("test connection with missing config: not_configured, no gateway call", async () => {
  gw.reset();
  try {
    config.mpgs.configured = false;
    config.mpgs.apiPassword = "";
    const r = await SA(TEST, "POST", su());
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, false);
    assert.equal(r.body.code, "not_configured");
    assert.equal(gw.calls.length, 0);
  } finally {
    restore();
  }
});

test("PAYMENTS_ENABLED=false: the test still works when the MPGS values are set and does not turn payments on", async () => {
  gw.reset();
  try {
    config.mpgs.enabled = false;
    const r = await SA(TEST, "POST", su());
    assert.equal(r.body.ok, true);
    assert.equal(r.body.paymentsEnabled, false);
    assert.equal(config.mpgs.enabled, false, "the test never flips the switch");
    assert.equal((await realFetch(base + "/api/v1/payments/config").then((x) => x.json())).enabled, false);
    assert.equal(JSON.parse((await lastTestAudit()).details).paymentsEnabled, false);
  } finally {
    restore();
  }
});

test("invalid gateway URL: refused before any call", async () => {
  gw.reset();
  try {
    config.mpgs.gatewayUrl = "http://gateway.example.test"; // plain http to a non-loopback host
    const r = await SA(TEST, "POST", su());
    assert.equal(r.body.code, "invalid_gateway_url");
    assert.equal(gw.calls.length, 0);
  } finally {
    restore();
  }
});

test("test connection is rate limited per admin (5 per 10 minutes)", async () => {
  gw.reset();
  mpgs.resetGatewayHealth();
  process.env.RATE_LIMIT_DISABLED = "false";
  try {
    const seen = [];
    for (let i = 0; i < 7; i++) seen.push((await SA(TEST, "POST", su())).status);
    assert.ok(seen.includes(429), `expected a 429 in ${seen.join(",")}`);
    assert.ok(seen.filter((s) => s === 200).length <= 5);
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
  }
});
