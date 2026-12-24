// Web push (spec section 10, feature 35; migration 0031): OFF by default, config and flag gates,
// subscription validation (https only, size caps, no private hosts), cleanup of dead endpoints,
// minimal payloads, preferences, rate cap, TTL and urgency, queued through the job runner.
// The push service is a mock (setPushSender); nothing leaves the machine.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-push-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");
process.env.MEDIA_ROOT = path.join(temp, "media");
process.env.STORAGE_LOCAL_DIR = path.join(temp, "media");

const db = await import("./db.js");
const { initDb, sequelize, User, PushSubscription, NotificationPreference, FeatureFlag, OutboxMessage, AuditLog } = db;
const { default: app, routeDeps } = await import("./index.js");
const { config } = await import("./config.js");
const push = await import("./push.js");
const { processBatch } = await import("./jobs.js");
const { generateVAPIDKeys } = await import("web-push");

let server, base;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
let n = 0;
async function member(tag, patch = {}) {
  const email = `${tag}${++n}@example.test`;
  const r = await signupLogin(req, { name: "Secret Name " + tag, email, password: "abcdef1234", persona: "launchpad" });
  await User.update({ emailVerified: true, ...patch }, { where: { email } });
  return { cookie: r.cookie, user: await User.findOne({ where: { email } }) };
}
const keys = generateVAPIDKeys();
const sub = (i = 1, host = "push.example.net") => ({
  endpoint: `https://${host}/send/device-${i}`,
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
});
const sent = [];
let behaviour = () => ({});
async function flush() {
  for (let i = 0; i < 5; i++) if (!(await processBatch())) break;
}
const setFlag = (enabled) => FeatureFlag.update({ enabled }, { where: { key: "push.enabled" } });
const configure = (on) => {
  config.push.publicKey = on ? keys.publicKey : "";
  config.push.privateKey = on ? keys.privateKey : "";
  config.push.subject = on ? "mailto:ops@example.test" : "";
};

before(async () => {
  await initDb();
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  push.setPushSender(async (s, payload, opts) => {
    const out = behaviour(s);
    if (out instanceof Error) throw out;
    sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload), opts });
  });
});
beforeEach(() => {
  sent.length = 0;
  behaviour = () => ({});
  push.resetPushLimits();
});
after(async () => {
  push.setPushSender(null);
  await new Promise((r) => server.close(r));
  await sequelize.close();
  await dropTestDb();
});

test("push is OFF by default: no keys, flag off, nothing is offered or accepted", async () => {
  configure(false);
  assert.equal(push.pushConfigured(), false);
  assert.deepEqual((await req("/push/config")).body, { enabled: false, publicKey: "" });
  const m = await member("off");
  const r = await req("/push/subscriptions", "POST", sub(), m.cookie);
  assert.deepEqual([r.status, r.body.error], [403, "push_disabled"]);
  // Keys set but the flag is still off.
  configure(true);
  assert.equal((await FeatureFlag.findOne({ where: { key: "push.enabled" } })).enabled, false);
  assert.equal((await req("/push/config")).body.enabled, false);
  // Flag on but keys missing.
  await setFlag(true);
  configure(false);
  assert.equal((await req("/push/config")).body.enabled, false);
  // Both: public key only, never the private key.
  configure(true);
  const c = await req("/push/config");
  assert.deepEqual(c.body, { enabled: true, publicKey: keys.publicKey });
  assert.ok(!JSON.stringify(c.body).includes(keys.privateKey));
  // A missing flag row counts as OFF for push.
  await FeatureFlag.destroy({ where: { key: "push.enabled" } });
  assert.equal(await push.pushEnabled(), false);
  await FeatureFlag.create({ key: "push.enabled", enabled: true, description: "x", descriptionEn: "x" });
});

test("config check: all three VAPID values or none, and a valid subject", async () => {
  const { assertProductionConfig } = await import("./config.js");
  const keep = { ...config.push };
  config.isProduction = true;
  try {
    config.push.publicKey = "k";
    config.push.privateKey = "";
    config.push.subject = "";
    const r = assertProductionConfig();
    assert.ok(r.errors.some((e) => /VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT/.test(e)));
    config.push.privateKey = "p";
    config.push.subject = "ops@example.test";
    assert.ok(assertProductionConfig().errors.some((e) => /VAPID_SUBJECT must start/.test(e)));
    config.push.subject = "";
    config.push.publicKey = "";
    config.push.privateKey = "";
    const none = assertProductionConfig();
    assert.ok(!none.errors.some((e) => /VAPID/.test(e)));
    assert.ok(none.warnings.some((w) => /VAPID keys are not set/.test(w)));
  } finally {
    config.isProduction = false;
    Object.assign(config.push, keep);
  }
});

test("subscribe validates the endpoint and keys, caps devices, moves a device between members, and unsubscribes", async () => {
  configure(true);
  await setFlag(true);
  const m = await member("sub");
  assert.equal((await req("/push/subscriptions", "POST", sub())).status, 401);
  const bad = [
    { ...sub(), endpoint: "http://push.example.net/x" },
    { ...sub(), endpoint: "https://127.0.0.1/x" },
    { ...sub(), endpoint: "https://10.0.0.5/x" },
    { ...sub(), endpoint: "https://localhost/x" },
    { ...sub(), endpoint: "https://intranet/x" },
    { ...sub(), endpoint: "https://metadata.internal/x" },
    { ...sub(), endpoint: "https://push.example.net:8443/x" },
    { ...sub(), endpoint: "https://user:pw@push.example.net/x" },
    { ...sub(), endpoint: "https://push.example.net/" + "a".repeat(600) },
    { ...sub(), endpoint: 5 },
    { endpoint: sub().endpoint },
    { endpoint: sub().endpoint, keys: { p256dh: "B".repeat(87), auth: "not base64 !" } },
    { endpoint: sub().endpoint, keys: { p256dh: "B".repeat(300), auth: "a".repeat(22) } },
  ];
  for (const b of bad) assert.deepEqual([(await req("/push/subscriptions", "POST", b, m.cookie)).status, b.endpoint], [400, b.endpoint]);
  assert.equal(await PushSubscription.count({ where: { UserId: m.user.id } }), 0);
  assert.equal((await req("/push/subscriptions", "POST", sub(1), m.cookie)).status, 201);
  assert.equal((await req("/push/subscriptions", "POST", sub(1), m.cookie)).status, 201, "same device again is an update");
  assert.equal((await req("/push/subscriptions", "GET", undefined, m.cookie)).body.count, 1);
  for (let i = 2; i <= push.MAX_DEVICES + 2; i++) await req("/push/subscriptions", "POST", sub(i), m.cookie);
  assert.equal(await PushSubscription.count({ where: { UserId: m.user.id } }), push.MAX_DEVICES, "oldest devices are dropped");
  assert.ok(await AuditLog.findOne({ where: { action: "push_subscribed", UserId: m.user.id } }));
  // The same browser now signed in as another member.
  const o = await member("sub2");
  await req("/push/subscriptions", "POST", sub(3), o.cookie);
  assert.equal((await PushSubscription.findOne({ where: { endpoint: sub(3).endpoint } })).UserId, o.user.id);
  // Unsubscribe only removes my own device.
  assert.equal((await req("/push/subscriptions", "DELETE", { endpoint: sub(3).endpoint }, m.cookie)).body.removed, 0);
  assert.equal((await req("/push/subscriptions", "DELETE", { endpoint: sub(3).endpoint }, o.cookie)).body.removed, 1);
  assert.equal((await req("/push/subscriptions", "DELETE", { endpoint: "nope" }, o.cookie)).status, 400);
});

test("notify() queues a push through the job runner; the payload is minimal and has TTL and urgency", async () => {
  configure(true);
  await setFlag(true);
  const m = await member("dm", { language: "en" });
  await req("/push/subscriptions", "POST", sub(21), m.cookie);
  await routeDeps.notify(m.user.id, "message", "New message from Secret Name: my salary is 9000", "/messages/abc");
  assert.equal(await OutboxMessage.count({ where: { kind: "push", status: "pending" } }) >= 1, true);
  assert.equal(sent.length, 0, "nothing is sent inside the request");
  await flush();
  assert.equal(sent.length, 1);
  const p = sent[0];
  assert.deepEqual(p.payload, { title: "USAM", body: "New message", href: "/messages/abc", tag: "usam-message", lang: "en" });
  assert.ok(!JSON.stringify(p.payload).includes("Secret") && !JSON.stringify(p.payload).includes("salary"));
  assert.equal(p.opts.TTL, 3600);
  assert.equal(p.opts.urgency, "high");
  assert.equal(p.opts.vapidDetails.subject, "mailto:ops@example.test");
  await routeDeps.notify(m.user.id, "event_ticket", "Your ticket for Private Founders Dinner is confirmed", "https://evil.test/");
  await flush();
  assert.equal(sent[1].opts.urgency, "normal");
  assert.equal(sent[1].payload.body, "Event update");
  assert.equal(sent[1].payload.href, "/notifications", "an outside link is replaced");
  // Arabic by default.
  const ar = await member("ar");
  await req("/push/subscriptions", "POST", sub(22), ar.cookie);
  await routeDeps.notify(ar.user.id, "message", "x", "/messages/1");
  await flush();
  assert.equal(sent[2].payload.body, "رسالة جديدة");
});

test("nothing is queued without a device, and nothing is sent while push is off", async () => {
  configure(true);
  await setFlag(true);
  const m = await member("nodev");
  const before = await OutboxMessage.count({ where: { kind: "push" } });
  await routeDeps.notify(m.user.id, "message", "x", "/messages/1");
  assert.equal(await OutboxMessage.count({ where: { kind: "push" } }), before);
  await req("/push/subscriptions", "POST", sub(31), m.cookie);
  await routeDeps.notify(m.user.id, "message", "x", "/messages/1");
  await setFlag(false);
  await flush();
  assert.equal(sent.length, 0, "flag turned off before delivery");
  await setFlag(true);
});

test("preferences: push toggle, the kinds allow-list, and suspended members", async () => {
  configure(true);
  await setFlag(true);
  const m = await member("prefs");
  await req("/push/subscriptions", "POST", sub(41), m.cookie);
  assert.equal((await req("/notification-preferences", "GET", undefined, m.cookie)).body.item.push, true);
  await req("/notification-preferences", "PUT", { inApp: true, email: false, digest: "off", push: false, kinds: [] }, m.cookie);
  assert.equal((await req("/notification-preferences", "GET", undefined, m.cookie)).body.item.push, false);
  await routeDeps.notify(m.user.id, "message", "x", "/messages/1");
  await flush();
  assert.equal(sent.length, 0, "push switched off by the member");
  // An older client that does not send `push` keeps the choice.
  await req("/notification-preferences", "PUT", { inApp: true, email: false, digest: "off", kinds: [] }, m.cookie);
  assert.equal((await req("/notification-preferences", "GET", undefined, m.cookie)).body.item.push, false);
  await req("/notification-preferences", "PUT", { inApp: true, email: false, digest: "off", push: true, kinds: ["mention"] }, m.cookie);
  await routeDeps.notify(m.user.id, "message", "x", "/messages/1");
  await flush();
  assert.equal(sent.length, 0, "kind not in the allow-list");
  await routeDeps.notify(m.user.id, "mention", "x", "/feed");
  await flush();
  assert.equal(sent.length, 1);
  await User.update({ status: "suspended" }, { where: { id: m.user.id } });
  await routeDeps.notify(m.user.id, "mention", "x", "/feed");
  await flush();
  assert.equal(sent.length, 1, "suspended members get nothing");
});

test("dead endpoints (404/410) are deleted; other failures are counted and eventually dropped", async () => {
  configure(true);
  await setFlag(true);
  const m = await member("dead");
  for (const i of [51, 52, 53]) await req("/push/subscriptions", "POST", sub(i), m.cookie);
  behaviour = (s) =>
    s.endpoint.endsWith("51") ? Object.assign(new Error("gone"), { statusCode: 410 }) : s.endpoint.endsWith("52") ? Object.assign(new Error("nf"), { statusCode: 404 }) : {};
  const r = await push.deliverPush({ userId: m.user.id, kind: "mention", href: "/feed" });
  assert.deepEqual(r, { sent: 1, removed: 2, failed: 0 });
  assert.equal(await PushSubscription.count({ where: { UserId: m.user.id } }), 1);
  behaviour = () => Object.assign(new Error("server error"), { statusCode: 500 });
  push.resetPushLimits();
  await push.deliverPush({ userId: m.user.id, kind: "mention", href: "/feed" });
  assert.equal((await PushSubscription.findOne({ where: { UserId: m.user.id } })).failureCount, 1);
  for (let i = 0; i < 8; i++) await push.deliverPush({ userId: m.user.id, kind: "mention", href: "/feed" });
  assert.equal(await PushSubscription.count({ where: { UserId: m.user.id } }), 0, "dropped after repeated failures");
});

test("per-user hourly cap", async () => {
  configure(true);
  await setFlag(true);
  const m = await member("cap");
  await req("/push/subscriptions", "POST", sub(61), m.cookie);
  for (let i = 0; i < push.HOURLY_CAP + 5; i++) await push.deliverPush({ userId: m.user.id, kind: "mention", href: "/feed" });
  assert.equal(sent.length, push.HOURLY_CAP);
});

test("test push route: signed-in, 3 per hour, off when push is off", async () => {
  configure(true);
  await setFlag(true);
  const m = await member("test");
  assert.equal((await req("/push/test", "POST", {})).status, 401);
  await req("/push/subscriptions", "POST", sub(71), m.cookie);
  const r = await req("/push/test", "POST", {}, m.cookie);
  assert.equal(r.body.sent, 1);
  assert.equal(sent[0].payload.body, "إشعار تجريبي: الإشعارات تعمل");
  await setFlag(false);
  assert.equal((await req("/push/test", "POST", {}, m.cookie)).body.error, "push_disabled");
  await setFlag(true);
  process.env.RATE_LIMIT_DISABLED = "false";
  try {
    let last;
    for (let i = 0; i < 4; i++) last = await req("/push/test", "POST", {}, m.cookie);
    assert.equal(last.status, 429);
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
  }
});

test("account deletion removes push devices; the VAPID script prints a fresh pair", async () => {
  configure(true);
  await setFlag(true);
  const m = await member("gone");
  await req("/push/subscriptions", "POST", sub(81), m.cookie);
  const r = await req("/users/me", "DELETE", { confirm: "DELETE", password: "abcdef1234" }, m.cookie);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await PushSubscription.count({ where: { UserId: m.user.id } }), 0);
  assert.ok((await NotificationPreference.count()) >= 0);
  const { execFileSync } = await import("node:child_process");
  const out = execFileSync(process.execPath, ["scripts/generate-vapid-keys.mjs", "mailto:owner@example.test"], { cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), ".."), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  assert.match(out, /^VAPID_PUBLIC_KEY=[A-Za-z0-9_-]{80,}$/m);
  assert.match(out, /^VAPID_PRIVATE_KEY=[A-Za-z0-9_-]{40,}$/m);
  assert.match(out, /^VAPID_SUBJECT=mailto:owner@example.test$/m);
});
