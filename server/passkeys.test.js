// Passkeys (spec section 10, feature 42; migration 0031): register / list / rename / delete with
// step-up, discoverable sign-in, single-use short-lived challenges, counters, origin checks,
// passkey as step-up second factor, staff MFA and the "never lock the last way in" rule.
// A software authenticator (server/test-authenticator.js) feeds the real library.
import { test, before, after } from "node:test";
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
process.env.APP_ORIGIN = "https://hub.example.test";
process.env.MFA_ENCRYPTION_KEY = "ab".repeat(32);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-pk-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");
process.env.MEDIA_ROOT = path.join(temp, "media");
process.env.STORAGE_LOCAL_DIR = path.join(temp, "media");

const db = await import("./db.js");
const { initDb, sequelize, User, Passkey, WebAuthnChallenge, AuditLog } = db;
const { default: app } = await import("./index.js");
const { config } = await import("./config.js");
const { SoftAuthenticator } = await import("./test-authenticator.js");
const { totpAt, currentStep } = await import("./mfa.js");
const { relyingParty } = await import("./passkey-core.js");

let server, base;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
const PW = "abcdef1234";
let n = 0;
async function member(tag, patch = {}) {
  const email = `${tag}${++n}@example.test`;
  const r = await signupLogin(req, { name: "Pk " + tag, email, password: PW, persona: "launchpad" });
  await User.update({ emailVerified: true, ...patch }, { where: { email } });
  return { cookie: r.cookie, email, user: await User.findOne({ where: { email } }) };
}
const authn = () => new SoftAuthenticator(relyingParty());
// Full registration through the API. Returns the authenticator and the saved item.
async function addPasskey(m, a = authn(), extra = {}) {
  const o = await req("/auth/passkeys/register/options", "POST", { password: PW, ...extra }, m.cookie);
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const v = await req("/auth/passkeys/register/verify", "POST", { challengeId: o.body.challengeId, response: a.register(o.body.options), name: extra.name }, m.cookie);
  return { a, v };
}
async function loginWith(a) {
  const o = await req("/auth/passkey/login/options", "POST", {});
  assert.equal(o.status, 200);
  return req("/auth/passkey/login/verify", "POST", { challengeId: o.body.challengeId, response: a.sign(o.body.options) });
}
async function assertion(m, a) {
  const o = await req("/auth/passkeys/assert/options", "POST", {}, m.cookie);
  assert.equal(o.status, 200, JSON.stringify(o.body));
  return { challengeId: o.body.challengeId, response: a.sign(o.body.options) };
}

before(async () => {
  await initDb();
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await sequelize.close();
  await dropTestDb();
});

test("relying party comes from APP_ORIGIN, never a fixed host", () => {
  assert.deepEqual([relyingParty().rpID, relyingParty().origin], ["hub.example.test", "https://hub.example.test"]);
});

test("migration 0031 is additive, idempotent and adds the flags", async () => {
  const mig = await import("./migrations/0031_account_growth.js");
  const { Sequelize } = await import("sequelize");
  const qi = sequelize.getQueryInterface();
  await mig.up(qi, Sequelize, null);
  await mig.up(qi, Sequelize, null);
  assert.equal(mig.name, "0031_account_growth");
  assert.ok((await qi.describeTable("Users")).passkeyCount);
  assert.ok((await qi.describeTable("NotificationPreferences")).push);
  for (const t of ["Passkeys", "WebAuthnChallenges", "ReferralCodes", "Referrals", "PushSubscriptions"]) assert.ok(await qi.describeTable(t), t);
  const on = await db.FeatureFlag.findOne({ where: { key: "referrals.enabled" } });
  const off = await db.FeatureFlag.findOne({ where: { key: "push.enabled" } });
  assert.deepEqual([on.enabled, off.enabled], [true, false]);
  assert.equal(await db.FeatureFlag.count({ where: { key: "push.enabled" } }), 1);
});

test("adding a passkey needs step-up, is audited, and lists without secrets", async () => {
  const m = await member("add");
  assert.equal((await req("/auth/passkeys/register/options", "POST", {}, m.cookie)).status, 401);
  assert.equal((await req("/auth/passkeys/register/options", "POST", { password: "wrong-password-1" }, m.cookie)).status, 401);
  assert.equal((await req("/auth/passkeys/register/options", "POST", { password: PW })).status, 401, "needs a session");
  const { v } = await addPasskey(m, authn(), { name: "My laptop" });
  assert.equal(v.status, 201, JSON.stringify(v.body));
  assert.equal(v.body.item.name, "My laptop");
  const list = await req("/auth/passkeys", "GET", undefined, m.cookie);
  assert.equal(list.body.items.length, 1);
  assert.ok(!JSON.stringify(list.body).includes("publicKey"));
  assert.equal((await User.findByPk(m.user.id)).passkeyCount, 1);
  assert.equal((await req("/me", "GET", undefined, m.cookie)).body.user.passkeyCount, 1);
  const row = await AuditLog.findOne({ where: { action: "passkey_added", UserId: m.user.id } });
  assert.ok(row && JSON.parse(row.details).ip !== undefined);
});

test("challenges are single use, expire, and are bound to the member", async () => {
  const m = await member("chal");
  const a = authn();
  const o = await req("/auth/passkeys/register/options", "POST", { password: PW }, m.cookie);
  const resp = a.register(o.body.options);
  const ok = await req("/auth/passkeys/register/verify", "POST", { challengeId: o.body.challengeId, response: resp }, m.cookie);
  assert.equal(ok.status, 201);
  const again = await req("/auth/passkeys/register/verify", "POST", { challengeId: o.body.challengeId, response: resp }, m.cookie);
  assert.equal(again.body.error, "invalid_challenge", "second use of the same challenge");
  // Expired.
  const o2 = await req("/auth/passkeys/register/options", "POST", { password: PW }, m.cookie);
  await WebAuthnChallenge.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { id: o2.body.challengeId } });
  const late = await req("/auth/passkeys/register/verify", "POST", { challengeId: o2.body.challengeId, response: authn().register(o2.body.options) }, m.cookie);
  assert.equal(late.body.error, "invalid_challenge");
  // Another member cannot use my challenge.
  const other = await member("chal2");
  const o3 = await req("/auth/passkeys/register/options", "POST", { password: PW }, m.cookie);
  const stolen = await req("/auth/passkeys/register/verify", "POST", { challengeId: o3.body.challengeId, response: authn().register(o3.body.options) }, other.cookie);
  assert.equal(stolen.body.error, "invalid_challenge");
  // A login challenge is not a registration challenge.
  const lo = await req("/auth/passkey/login/options", "POST", {});
  const wrong = await req("/auth/passkeys/register/verify", "POST", { challengeId: lo.body.challengeId, response: authn().register(o3.body.options) }, m.cookie);
  assert.equal(wrong.body.error, "invalid_challenge");
});

test("registration refuses a wrong origin, a repeated credential and the 10-passkey cap", async () => {
  const m = await member("reg");
  const a = authn();
  const o = await req("/auth/passkeys/register/options", "POST", { password: PW }, m.cookie);
  const bad = await req("/auth/passkeys/register/verify", "POST", { challengeId: o.body.challengeId, response: a.register(o.body.options, { origin: "https://evil.example.test" }) }, m.cookie);
  assert.equal(bad.body.error, "invalid_passkey");
  assert.equal((await addPasskey(m, a)).v.status, 201);
  const o2 = await req("/auth/passkeys/register/options", "POST", { password: PW }, m.cookie);
  assert.deepEqual(o2.body.options.excludeCredentials.map((c) => c.id), [a.id], "already registered keys are excluded");
  const dup = await req("/auth/passkeys/register/verify", "POST", { challengeId: o2.body.challengeId, response: a.register(o2.body.options) }, m.cookie);
  assert.equal(dup.body.error, "passkey_exists");
  for (let i = 0; i < 9; i++) assert.equal((await addPasskey(m)).v.status, 201);
  assert.equal((await req("/auth/passkeys/register/options", "POST", { password: PW }, m.cookie)).body.error, "passkey_limit");
});

test("sign in with a passkey (discoverable): session, counter, replay and tamper checks, audit row", async () => {
  const m = await member("login");
  const { a } = await addPasskey(m);
  const r = await loginWith(a);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user.username, m.user.username);
  assert.ok(r.cookie);
  assert.equal((await req("/me", "GET", undefined, r.cookie)).body.user.username, m.user.username);
  const row = await Passkey.findOne({ where: { credentialId: a.id } });
  assert.equal(Number(row.counter), 1);
  assert.ok(row.lastUsedAt);
  assert.ok(await AuditLog.findOne({ where: { action: "passkey_login", UserId: m.user.id } }));
  // The challenge cannot be used twice.
  const o = await req("/auth/passkey/login/options", "POST", {});
  const resp = a.sign(o.body.options);
  assert.equal((await req("/auth/passkey/login/verify", "POST", { challengeId: o.body.challengeId, response: resp })).status, 200);
  assert.equal((await req("/auth/passkey/login/verify", "POST", { challengeId: o.body.challengeId, response: resp })).status, 401);
  // A counter that does not move forward is refused (cloned authenticator).
  const o2 = await req("/auth/passkey/login/options", "POST", {});
  a.counter = 1;
  const old = a.sign(o2.body.options, { bumpCounter: false });
  assert.equal((await req("/auth/passkey/login/verify", "POST", { challengeId: o2.body.challengeId, response: old })).status, 401);
  // Wrong origin, unknown credential, junk.
  const o3 = await req("/auth/passkey/login/options", "POST", {});
  a.counter = 10;
  assert.equal((await req("/auth/passkey/login/verify", "POST", { challengeId: o3.body.challengeId, response: a.sign(o3.body.options, { origin: "https://evil.example.test" }) })).status, 401);
  const o4 = await req("/auth/passkey/login/options", "POST", {});
  assert.equal((await req("/auth/passkey/login/verify", "POST", { challengeId: o4.body.challengeId, response: authn().sign(o4.body.options) })).status, 401);
  assert.equal((await req("/auth/passkey/login/verify", "POST", { challengeId: "nope", response: { id: 1 } })).status, 401);
  assert.equal((await req("/auth/passkey/login/verify", "POST", {})).status, 401);
  // Options carry no list of credentials (discoverable) and require user verification.
  const o5 = await req("/auth/passkey/login/options", "POST", {});
  assert.equal(o5.body.options.userVerification, "required");
  assert.ok(!o5.body.options.allowCredentials || o5.body.options.allowCredentials.length === 0);
});

test("a passkey without user verification is refused", async () => {
  const m = await member("uv");
  const { a } = await addPasskey(m);
  a.uv = false;
  assert.equal((await loginWith(a)).status, 401);
});

test("suspended and deleted accounts cannot sign in with a passkey; a locked one gets the generic answer", async () => {
  const m = await member("susp");
  const { a } = await addPasskey(m);
  await User.update({ status: "suspended" }, { where: { id: m.user.id } });
  assert.equal((await loginWith(a)).body.error, "account_suspended");
  await User.update({ status: "active", lockedUntil: new Date(Date.now() + 60_000) }, { where: { id: m.user.id } });
  assert.equal((await loginWith(a)).body.error, "invalid_passkey");
  await User.update({ lockedUntil: null, status: "deleted", isDeleted: true }, { where: { id: m.user.id } });
  assert.equal((await loginWith(a)).body.error, "account_deleted");
});

test("rename, and delete needs step-up", async () => {
  const m = await member("del");
  const { v } = await addPasskey(m);
  await addPasskey(m);
  const id = v.body.item.id;
  assert.equal((await req(`/auth/passkeys/${id}`, "PATCH", { name: "" }, m.cookie)).status, 400);
  assert.equal((await req(`/auth/passkeys/${id}`, "PATCH", { name: "Phone" }, m.cookie)).body.item.name, "Phone");
  assert.equal((await req(`/auth/passkeys/${id}`, "DELETE", {}, m.cookie)).status, 401);
  assert.equal((await req(`/auth/passkeys/${id}`, "DELETE", { password: "wrong-password-1" }, m.cookie)).status, 401);
  assert.equal((await req(`/auth/passkeys/${id}`, "DELETE", { password: PW }, m.cookie)).status, 200);
  assert.equal((await User.findByPk(m.user.id)).passkeyCount, 1);
  assert.ok(await AuditLog.findOne({ where: { action: "passkey_deleted", UserId: m.user.id } }));
  // Someone else's passkey is a 404.
  const other = await member("del2");
  const { v: ov } = await addPasskey(other);
  assert.equal((await req(`/auth/passkeys/${ov.body.item.id}`, "DELETE", { password: PW }, m.cookie)).status, 404);
  assert.equal((await req(`/auth/passkeys/${ov.body.item.id}`, "PATCH", { name: "x" }, m.cookie)).status, 404);
});

test("deleting a passkey can never remove the last way to sign in", async () => {
  // No password and no Google link: the passkey is the only way in.
  const only = await member("lock");
  const { v } = await addPasskey(only);
  await User.update({ passwordHash: "!none" }, { where: { id: only.user.id } });
  const r = await req(`/auth/passkeys/${v.body.item.id}`, "DELETE", {}, only.cookie);
  assert.equal(r.body.error, "last_sign_in_method");
  assert.equal(await Passkey.count({ where: { UserId: only.user.id } }), 1);
  // Staff must keep a second factor when REQUIRE_ADMIN_MFA is on.
  const staff = await member("lockstaff", { role: "admin" });
  const { v: sv } = await addPasskey(staff);
  config.mfa.requireForAdmins = true;
  try {
    assert.equal((await req(`/auth/passkeys/${sv.body.item.id}`, "DELETE", { password: PW }, staff.cookie)).body.error, "mfa_required_for_role");
  } finally {
    config.mfa.requireForAdmins = false;
  }
  assert.equal((await req(`/auth/passkeys/${sv.body.item.id}`, "DELETE", { password: PW }, staff.cookie)).status, 200);
});

async function enableTotp(m) {
  const setup = await req("/auth/mfa/setup", "POST", {}, m.cookie);
  const code = totpAt(setup.body.secret, currentStep());
  const en = await req("/auth/mfa/enable", "POST", { code }, m.cookie);
  assert.equal(en.status, 200, JSON.stringify(en.body));
  return { secret: setup.body.secret, recovery: en.body.recoveryCodes };
}

test("passkey is a second factor for step-up; TOTP and recovery codes keep working", async () => {
  const m = await member("stepup");
  const t = await enableTotp(m);
  // With TOTP on, adding a passkey needs the password AND a TOTP code.
  assert.equal((await req("/auth/passkeys/register/options", "POST", { password: PW }, m.cookie)).body.error, "invalid_mfa_code");
  const { a, v } = await addPasskey(m, authn(), { code: t.recovery[0] });
  assert.equal(v.status, 201);
  // Step-up with a passkey assertion instead of a code. The password is still required.
  const asrt = await assertion(m, a);
  assert.equal((await req("/auth/mfa/recovery-codes", "POST", { passkey: asrt }, m.cookie)).status, 401, "password still needed");
  const asrt2 = await assertion(m, a);
  const ok = await req("/auth/mfa/recovery-codes", "POST", { password: PW, passkey: asrt2 }, m.cookie);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  // The same assertion cannot be used twice (its challenge is gone).
  assert.equal((await req("/auth/mfa/recovery-codes", "POST", { password: PW, passkey: asrt2 }, m.cookie)).status, 401);
  // Someone else's passkey is not accepted.
  const other = await member("stepup2");
  const { a: oa } = await addPasskey(other);
  const wrong = await req("/auth/passkeys/assert/options", "POST", {}, m.cookie);
  assert.equal((await req("/auth/mfa/recovery-codes", "POST", { password: PW, passkey: { challengeId: wrong.body.challengeId, response: oa.sign(wrong.body.options) } }, m.cookie)).status, 401);
  // TOTP step-up is unchanged: a wrong code fails, a good code works.
  assert.equal((await req("/auth/mfa/recovery-codes", "POST", { password: PW, code: "000000" }, m.cookie)).status, 401);
  const newest = ok.body.recoveryCodes[0];
  assert.equal((await req("/auth/mfa/recovery-codes", "POST", { password: PW, code: newest }, m.cookie)).status, 200, "recovery code still works");
  // Password sign-in of a TOTP member still asks for the code, passkey or not.
  const login = await req("/auth/login", "POST", { email: m.email, password: PW });
  assert.equal(login.body.error, "mfa_required");
  // Passkey sign-in counts as the full second factor (user verified).
  assert.equal((await loginWith(a)).status, 200);
});

test("staff: a passkey counts as MFA for REQUIRE_ADMIN_MFA; password sign-in then needs the passkey", async () => {
  const staff = await member("staff", { role: "admin" });
  assert.equal((await req("/admin/referrals", "GET", undefined, staff.cookie)).status, 200);
  config.mfa.requireForAdmins = true;
  try {
    assert.equal((await req("/admin/referrals", "GET", undefined, staff.cookie)).body.error, "mfa_setup_required", "no factor yet");
    const { a } = await addPasskey(staff);
    assert.equal((await req("/admin/referrals", "GET", undefined, staff.cookie)).status, 200, "passkey satisfies the rule");
    const pwLogin = await req("/auth/login", "POST", { email: staff.email, password: PW });
    assert.equal(pwLogin.status, 401);
    assert.equal(pwLogin.body.error, "passkey_required");
    const pk = await loginWith(a);
    assert.equal(pk.status, 200);
    assert.equal((await req("/admin/referrals", "GET", undefined, pk.cookie)).status, 200);
  } finally {
    config.mfa.requireForAdmins = false;
  }
  assert.equal(config.mfa.requireForAdmins, false, "REQUIRE_ADMIN_MFA stays off by default");
});

test("a super admin can reset a staff member who lost every passkey", async () => {
  const sa = await member("sa", { role: "super_admin" });
  const t = await enableTotp(sa);
  const staff = await member("lost", { role: "moderator" });
  await addPasskey(staff);
  const r = await req(`/admin/users/${staff.user.id}/reset-mfa`, "POST", { password: PW, code: t.recovery[0], reason: "Lost the phone with the passkey" }, sa.cookie);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await Passkey.count({ where: { UserId: staff.user.id } }), 0);
  assert.equal((await User.findByPk(staff.user.id)).passkeyCount, 0);
  assert.equal((await req("/auth/login", "POST", { email: staff.email, password: PW })).status, 200);
});

test("passkey routes are rate limited", async () => {
  process.env.RATE_LIMIT_DISABLED = "false";
  try {
    let last;
    for (let i = 0; i < 45; i++) last = await req("/auth/passkey/login/options", "POST", {});
    assert.equal(last.status, 429);
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
  }
});
