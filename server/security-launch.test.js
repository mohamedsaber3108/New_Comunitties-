// Launch security fixes S2, S3, S5, S6 (S1 is in google.test.js, S4 in
// payments.test.js). Rate limiting is ON here with low thresholds.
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
delete process.env.RATE_LIMIT_DISABLED;
process.env.RATE_LIMIT_AUTH_PER_15MIN = "1000";
process.env.RATE_LIMIT_SIGNUP_PER_IP_HOUR = "5";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-launch-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User } = await import("./db.js");
const { config } = await import("./config.js");
const { normalizeKey, resetLimiters } = await import("./ratelimit.js");
const { default: app } = await import("./index.js");

let server, base;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body == null ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("S2: a locked account answers exactly like a wrong password, even with the right password", async () => {
  const email = "locky@example.test";
  const s = await signupLogin(req, { name: "Locky", email, password: "abcdef1234", persona: "launchpad" });
  assert.equal(s.status, 200);
  const wrong = await req("/auth/login", "POST", { email, password: "wrong-password-1" });
  assert.equal(wrong.status, 401);
  await User.update({ lockedUntil: new Date(Date.now() + 10 * 60_000), failedLoginCount: 10 }, { where: { email } });
  const lockedWrong = await req("/auth/login", "POST", { email, password: "wrong-password-1" });
  const lockedRight = await req("/auth/login", "POST", { email, password: "abcdef1234" });
  for (const r of [lockedWrong, lockedRight]) {
    assert.equal(r.status, wrong.status);
    assert.deepEqual(r.body, wrong.body);
    assert.equal(r.cookie, undefined, "no session while locked");
  }
  // The attempts during the lock do not extend it or change the counter.
  const row = await User.findOne({ where: { email } });
  assert.equal(row.failedLoginCount, 10);
  assert.ok(row.lockedUntil.getTime() < Date.now() + 11 * 60_000);
  // Once the lock has expired the right password works again.
  await User.update({ lockedUntil: new Date(Date.now() - 1000) }, { where: { email } });
  assert.equal((await req("/auth/login", "POST", { email, password: "abcdef1234" })).status, 200);
});

test("S2: unknown email, wrong password and locked account all share one response", async () => {
  const unknown = await req("/auth/login", "POST", { email: "nobody-here@example.test", password: "abcdef1234" });
  const wrong = await req("/auth/login", "POST", { email: "locky@example.test", password: "nope-nope-nope" });
  assert.equal(unknown.status, wrong.status);
  assert.deepEqual(unknown.body, wrong.body);
});

test("S3: normalizeKey trims, strips control and zero-width characters and lowercases", () => {
  assert.equal(normalizeKey("  A@X.com\u0000 "), "a@x.com");
  assert.equal(normalizeKey("a@x.com\n"), "a@x.com");
  assert.equal(normalizeKey("A\u200b@x.COM"), "a@x.com");
  assert.equal(normalizeKey(undefined), "");
  assert.equal(normalizeKey(12345), "12345");
  assert.equal(normalizeKey("x".repeat(500)).length, 254);
});

test("S3: padded or differently cased emails share one forgot-password bucket", async () => {
  resetLimiters();
  const variants = ["Vic@example.test", " vic@example.test", "vic@example.test ", "VIC@EXAMPLE.TEST\u0000", "vic@example.test\t"];
  const codes = [];
  for (const email of variants) codes.push((await req("/auth/password/forgot", "POST", { email })).status);
  assert.ok(codes.includes(429), `expected a 429 after the default cap of 3, got ${codes}`);
  assert.equal(codes.indexOf(429), 3);
});

test("S3: signup is capped per IP whatever the email, and the cap is configurable", async () => {
  resetLimiters();
  const codes = [];
  for (let i = 0; i < 7; i++)
    codes.push((await req("/auth/signup", "POST", { name: "Flood " + i, email: `flood${i}@example.test`, password: "abcdef1234", persona: "launchpad" })).status);
  assert.deepEqual(codes.slice(0, 5), [202, 202, 202, 202, 202]);
  assert.deepEqual(codes.slice(5), [429, 429]);
  resetLimiters();
});

test("S5: hasRole applies the staff MFA rule like atLeast (post removal by a moderator)", async () => {
  resetLimiters();
  const modCookie = (await signupLogin(req, { name: "Mod", email: "mod5@example.test", password: "abcdef1234", persona: "launchpad" })).cookie;
  const authorCookie = (await signupLogin(req, { name: "Author", email: "author5@example.test", password: "abcdef1234", persona: "launchpad" })).cookie;
  await User.update({ role: "moderator" }, { where: { email: "mod5@example.test" } });
  assert.equal((await req("/communities/launchpad/join", "POST", null, authorCookie)).status, 200);
  const mk = async () => {
    const p = await req("/posts", "POST", { body: "A post a moderator may need to remove.", community: "launchpad" }, authorCookie);
    assert.equal(p.status, 201, JSON.stringify(p.body));
    return p.body.id || p.body.item?.id;
  };
  const was = config.mfa.requireForAdmins;
  try {
    config.mfa.requireForAdmins = true;
    const id1 = await mk();
    assert.equal((await req(`/posts/${id1}`, "DELETE", null, modCookie)).status, 403, "moderator without MFA is not staff for this check");
    await User.update({ mfaEnabledAt: new Date() }, { where: { email: "mod5@example.test" } });
    assert.equal((await req(`/posts/${id1}`, "DELETE", null, modCookie)).status, 200, "with MFA enrolled it is allowed");
    config.mfa.requireForAdmins = false;
    await User.update({ mfaEnabledAt: null }, { where: { email: "mod5@example.test" } });
    const id2 = await mk();
    assert.equal((await req(`/posts/${id2}`, "DELETE", null, modCookie)).status, 200, "rule off: unchanged behaviour");
  } finally {
    config.mfa.requireForAdmins = was;
  }
});

test("S6: the server binds to loopback by default and HOST overrides it", async () => {
  assert.equal(config.host, "127.0.0.1");
  const src = fs.readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /app\.listen\(port, config\.host,/);
  assert.doesNotMatch(src, /app\.listen\(port, "0\.0\.0\.0"/);
  const cfgSrc = fs.readFileSync(new URL("./config.js", import.meta.url), "utf8");
  assert.match(cfgSrc, /host: str\(process\.env\.HOST, "127\.0\.0\.1"\)/);
});
