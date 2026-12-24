// Pure unit tests: money conversion, order assessment, notification secret,
// and the CSP builder. No server, no database, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

process.env.MPGS_WEBHOOK_SECRET = "fake-unit-secret";
process.env.MPGS_API_PASSWORD = "fake-unit-password";
const mpgs = (await import("./mpgs.js")).default;
const { buildCsp } = await import("./csp.js");

test("minor units <-> decimal strings use no floating point", () => {
  assert.equal(mpgs.minorToDecimal(14900), "149.00");
  assert.equal(mpgs.minorToDecimal(5), "0.05");
  assert.equal(mpgs.minorToDecimal(10), "0.10");
  assert.throws(() => mpgs.minorToDecimal(1.5));
  assert.throws(() => mpgs.minorToDecimal(-1));
  assert.equal(mpgs.decimalToMinor("149.00"), 14900);
  assert.equal(mpgs.decimalToMinor(149), 14900);
  assert.equal(mpgs.decimalToMinor("0.29"), 29);
  assert.equal(mpgs.decimalToMinor("19.999"), null, "sub-piaster precision is not an EGP amount");
  assert.equal(mpgs.decimalToMinor("19.990"), 1999);
  for (const bad of ["abc", "-1", "1e3", "", null, undefined, "1,5"]) assert.equal(mpgs.decimalToMinor(bad), null, String(bad));
  assert.equal(mpgs.decimalToMinor("1234567890.12"), 123456789012);
});

const ORDER = { id: "o1", amount: "149.00", currency: "EGP", status: "CAPTURED", result: "SUCCESS", totalCapturedAmount: "149.00", transaction: [{ result: "SUCCESS", transaction: { id: "t1", type: "PAYMENT" } }] };
const EXPECT = { orderId: "o1", amountMinor: 14900, currency: "EGP" };

test("assessOrder: paid only for a captured SUCCESS order with exact amount, currency and id", () => {
  assert.deepEqual(mpgs.assessOrder(ORDER, EXPECT), { state: "paid", reason: "captured", transactionId: "t1" });
  assert.equal(mpgs.assessOrder(null, EXPECT).state, "pending");
  assert.equal(mpgs.assessOrder({ ...ORDER, id: "o2" }, EXPECT).reason, "order_id_mismatch");
  assert.equal(mpgs.assessOrder({ ...ORDER, currency: "USD" }, EXPECT).reason, "currency_mismatch");
  assert.equal(mpgs.assessOrder({ ...ORDER, totalCapturedAmount: "148.00" }, EXPECT).reason, "amount_mismatch");
  assert.equal(mpgs.assessOrder({ ...ORDER, amount: "150.00" }, EXPECT).reason, "amount_mismatch");
  assert.equal(mpgs.assessOrder({ ...ORDER, totalCapturedAmount: "oops" }, EXPECT).reason, "amount_mismatch");
  assert.equal(mpgs.assessOrder({ ...ORDER, result: "PENDING" }, EXPECT).state, "pending");
  for (const status of ["INITIATED", "AUTHORIZED", "AUTHENTICATED", "VERIFIED"])
    assert.equal(mpgs.assessOrder({ ...ORDER, status, result: "UNKNOWN" }, EXPECT).state, "pending", status);
  for (const status of ["FAILED", "CANCELLED"]) assert.equal(mpgs.assessOrder({ ...ORDER, status, result: "FAILURE" }, EXPECT).state, "failed");
  assert.equal(mpgs.assessOrder({ ...ORDER, status: "REFUNDED" }, EXPECT).state, "mismatch");
});

test("notification secret: exact match only, constant-time path handles any length", () => {
  assert.equal(mpgs.verifyNotificationSecret("fake-unit-secret"), true);
  for (const bad of [undefined, "", "fake-unit-secre", "fake-unit-secret ", "x".repeat(5000)]) assert.equal(mpgs.verifyNotificationSecret(bad), false);
});

const ON = { enabled: true, gatewayUrl: "https://test-gateway.example.com" };
const dirOf = (csp, name) => csp.split("; ").find((d) => d.startsWith(`${name} `));

test("CSP: payments off or a bad URL means no gateway host anywhere", () => {
  for (const cfg of [
    { enabled: false, gatewayUrl: ON.gatewayUrl },
    { enabled: true, gatewayUrl: "" },
    { enabled: true, gatewayUrl: "not a url" },
    { enabled: true, gatewayUrl: "http://test-gateway.example.com" },
    { enabled: true, gatewayUrl: "http://127.0.0.1:9999" }, // loopback http is for the local mock outside production only
    { enabled: true, gatewayUrl: "https://user:pw@test-gateway.example.com" },
  ]) {
    const csp = buildCsp(cfg, true);
    assert.ok(!csp.includes("test-gateway") && !csp.includes("127.0.0.1"), JSON.stringify(cfg));
    assert.equal(dirOf(csp, "script-src"), "script-src 'self'");
    assert.equal(dirOf(csp, "connect-src"), "connect-src 'self'");
    assert.equal(dirOf(csp, "frame-src"), "frame-src 'none'");
  }
  assert.ok(!/paymob/i.test(buildCsp(ON)));
});

test("CSP: payments on adds exactly the gateway origin to script-src, connect-src and frame-src", () => {
  const csp = buildCsp(ON, true);
  assert.equal(dirOf(csp, "script-src"), "script-src 'self' https://test-gateway.example.com");
  assert.equal(dirOf(csp, "connect-src"), "connect-src 'self' https://test-gateway.example.com");
  assert.equal(dirOf(csp, "frame-src"), "frame-src https://test-gateway.example.com");
  assert.equal(csp.split("test-gateway.example.com").length - 1, 3, "the host appears exactly three times");
  assert.ok(!/unsafe-(inline|eval)/.test(dirOf(csp, "script-src")));
  for (const d of ["default-src", "style-src", "img-src", "font-src", "form-action", "base-uri", "object-src"])
    assert.ok(!dirOf(csp, d).includes("test-gateway"), d);
  // A port is kept; a path is dropped.
  assert.match(buildCsp({ enabled: true, gatewayUrl: "https://gw.example.com:8443/some/path" }, true), /script-src 'self' https:\/\/gw\.example\.com:8443;/);
  // Outside production the local mock (loopback http) is allowed for e2e.
  assert.match(buildCsp({ enabled: true, gatewayUrl: "http://127.0.0.1:4455" }, false), /script-src 'self' http:\/\/127\.0\.0\.1:4455;/);
});

test("server/index.js builds its CSP from the config and no Paymob host is left", () => {
  const src = fs.readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /buildCsp\(config\.mpgs, config\.isProduction\)/);
  assert.ok(!/paymob/i.test(src));
});
