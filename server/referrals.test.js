// Referrals and invite links (spec section 10, feature 47; migration 0031): unguessable revocable
// codes, one reward per verified new member, anti-abuse (self, same device, daily cap), the
// referrals.enabled switch, privacy (counts only unless the new member opts in), admin view.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-ref-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");
process.env.MEDIA_ROOT = path.join(temp, "media");
process.env.STORAGE_LOCAL_DIR = path.join(temp, "media");

const db = await import("./db.js");
const { initDb, sequelize, User, Referral, ReferralCode, Notification, FeatureFlag, AuditLog } = db;
const { default: app } = await import("./index.js");
const { config } = await import("./config.js");
const { issueVerificationToken } = await import("./security.js");

let server, base;
async function req(route, method = "GET", body, cookie, ua = "referrer-browser") {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", "User-Agent": ua, ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
const PW = "abcdef1234";
let n = 0;
async function member(tag, patch = {}, ua = "referrer-browser") {
  const email = `${tag}${++n}@example.test`;
  const s = await req("/auth/signup", "POST", { name: "Ref " + tag, email, password: PW, persona: "launchpad" }, undefined, ua);
  assert.equal(s.status, 202);
  await User.update({ emailVerified: true, ...patch }, { where: { email } });
  const l = await req("/auth/login", "POST", { email, password: PW }, undefined, ua);
  return { cookie: l.cookie, email, user: await User.findOne({ where: { email } }) };
}
// A new member who arrives with an invite code, from the given browser. Then verifies the email.
async function join(code, tag, ua, { verify = true } = {}) {
  const email = `${tag}${++n}@example.test`;
  const s = await req("/auth/signup", "POST", { name: "Joined " + tag, email, password: PW, persona: "launchpad", ref: code }, undefined, ua);
  assert.equal(s.status, 202);
  const user = await User.findOne({ where: { email } });
  if (verify) {
    const raw = await issueVerificationToken(db.VerificationToken, user.id, "email_verify", 3600_000);
    assert.equal((await req("/auth/verify-email", "POST", { token: raw })).status, 200);
  }
  return user;
}
const stateOf = async (user) => (await Referral.findOne({ where: { refereeId: user.id } }))?.get({ plain: true });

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

test("each member gets a personal, unguessable, unique code and a link with the app origin", async () => {
  const a = await member("a");
  const b = await member("b");
  const ra = await req("/referrals/me", "GET", undefined, a.cookie);
  const rb = await req("/referrals/me", "GET", undefined, b.cookie);
  assert.equal(ra.status, 200);
  assert.match(ra.body.code, /^[A-Za-z0-9_-]{11}$/);
  assert.notEqual(ra.body.code, rb.body.code);
  assert.equal((await req("/referrals/me", "GET", undefined, a.cookie)).body.code, ra.body.code, "stable");
  assert.equal(ra.body.link, `${config.frontendUrl.replace(/\/$/, "")}/join?ref=${ra.body.code}`);
  const wa = new URL(ra.body.whatsappUrl);
  assert.equal(wa.host, "wa.me");
  assert.ok(wa.searchParams.get("text").includes(ra.body.code));
  assert.equal((await req("/referrals/me")).status, 401);
  assert.equal((await req(`/referrals/code/${ra.body.code}`)).body.valid, true);
  assert.equal((await req("/referrals/code/not-a-real-code")).body.valid, false);
});

test("revoking a code makes the old link dead and issues a new one", async () => {
  const a = await member("rev");
  const old = (await req("/referrals/me", "GET", undefined, a.cookie)).body.code;
  const fresh = await req("/referrals/me/revoke", "POST", {}, a.cookie);
  assert.notEqual(fresh.body.code, old);
  assert.equal((await req(`/referrals/code/${old}`)).body.valid, false);
  assert.equal((await req(`/referrals/code/${fresh.body.code}`)).body.valid, true);
  const user = await join(old, "late", "friend-a");
  assert.equal(await stateOf(user), undefined, "a revoked code stores nothing");
  assert.ok(await AuditLog.findOne({ where: { action: "referral_code_revoked", UserId: a.user.id } }));
});

test("sign-up stores the referrer; one reward when the email is verified; counter, badge, private notification", async () => {
  const a = await member("main", { discoverable: true });
  const code = (await req("/referrals/me", "GET", undefined, a.cookie)).body.code;
  const pending = await join(code, "p1", "friend-1", { verify: false });
  assert.equal((await stateOf(pending)).status, "pending");
  let me = (await req("/referrals/me", "GET", undefined, a.cookie)).body;
  assert.deepEqual([me.invited, me.pending], [0, 1]);
  const raw = await issueVerificationToken(db.VerificationToken, pending.id, "email_verify", 3600_000);
  await req("/auth/verify-email", "POST", { token: raw });
  assert.equal((await stateOf(pending)).status, "rewarded");
  // Verifying again (a second mail) cannot reward twice.
  const raw2 = await issueVerificationToken(db.VerificationToken, pending.id, "email_verify", 3600_000);
  await req("/auth/verify-email", "POST", { token: raw2 });
  me = (await req("/referrals/me", "GET", undefined, a.cookie)).body;
  assert.equal(me.invited, 1);
  assert.deepEqual(me.named, [], "the new member is not named");
  const note = await Notification.findOne({ where: { UserId: a.user.id, kind: "referral" } });
  assert.ok(note && !note.text.includes("Joined"), "no name in the notification");
  // Public profile shows the badge count.
  const prof = await req(`/members/${a.user.username}`);
  assert.equal(prof.body.invited, 1);
  assert.equal((await req(`/members/${(await member("noinv", { discoverable: true })).user.username}`)).body.invited, 0);
  // The new member sees they were referred, can opt in, and only then is named.
  const joinerSession = await req("/auth/login", "POST", { email: pending.email, password: PW }, undefined, "friend-1");
  const mine = (await req("/referrals/me", "GET", undefined, joinerSession.cookie)).body;
  assert.deepEqual(mine.referredBy, { exists: true, nameVisible: false });
  assert.equal((await req("/referrals/me/visibility", "PATCH", { visible: "yes" }, joinerSession.cookie)).status, 400);
  assert.equal((await req("/referrals/me/visibility", "PATCH", { visible: true }, joinerSession.cookie)).status, 200);
  me = (await req("/referrals/me", "GET", undefined, a.cookie)).body;
  assert.deepEqual(me.named.map((x) => x.username), [pending.username]);
});

test("self-referral and same-device duplicates are not rewarded; a different device is", async () => {
  const a = await member("abuse");
  const code = (await req("/referrals/me", "GET", undefined, a.cookie)).body.code;
  // Same browser and network as the referrer's own session.
  const self = await join(code, "self", "referrer-browser");
  assert.deepEqual([(await stateOf(self)).status, (await stateOf(self)).reason], ["rejected", "self_referral"]);
  const one = await join(code, "d1", "friend-x");
  assert.equal((await stateOf(one)).status, "rewarded");
  const twin = await join(code, "d2", "friend-x");
  assert.deepEqual([(await stateOf(twin)).status, (await stateOf(twin)).reason], ["rejected", "duplicate_device"]);
  const other = await join(code, "d3", "friend-y");
  assert.equal((await stateOf(other)).status, "rewarded");
  assert.equal((await req("/referrals/me", "GET", undefined, a.cookie)).body.invited, 2);
});

test("daily cap per referrer (REFERRAL_DAILY_CAP)", async () => {
  assert.equal(config.referralDailyCap, 20, "default");
  const a = await member("cap");
  const code = (await req("/referrals/me", "GET", undefined, a.cookie)).body.code;
  const before = config.referralDailyCap;
  config.referralDailyCap = 2;
  try {
    const r1 = await join(code, "c1", "cap-1");
    const r2 = await join(code, "c2", "cap-2");
    const r3 = await join(code, "c3", "cap-3");
    assert.equal((await stateOf(r1)).status, "rewarded");
    assert.equal((await stateOf(r2)).status, "rewarded");
    assert.deepEqual([(await stateOf(r3)).status, (await stateOf(r3)).reason], ["rejected", "daily_cap"]);
    // Rewards older than a day do not count.
    await Referral.update({ rewardedAt: new Date(Date.now() - 25 * 3600_000) }, { where: { referrerId: a.user.id, status: "rewarded" } });
    const r4 = await join(code, "c4", "cap-4");
    assert.equal((await stateOf(r4)).status, "rewarded");
  } finally {
    config.referralDailyCap = before;
  }
});

test("bad codes, and a deleted or suspended referrer, store nothing", async () => {
  const a = await member("bad");
  const code = (await req("/referrals/me", "GET", undefined, a.cookie)).body.code;
  for (const junk of ["x", "../etc/passwd", "a".repeat(100), { $ne: 1 }, 12345678901]) {
    const u = await join(junk, "j", "junk-ua", { verify: false });
    assert.equal(await stateOf(u), undefined);
  }
  await User.update({ status: "suspended" }, { where: { id: a.user.id } });
  const u = await join(code, "susp", "friend-s", { verify: false });
  assert.equal(await stateOf(u), undefined);
  await User.update({ status: "active" }, { where: { id: a.user.id } });
});

test("without email verification the reward is decided at sign-up", async () => {
  const a = await member("noverify");
  const code = (await req("/referrals/me", "GET", undefined, a.cookie)).body.code;
  config.requireEmailVerification = false;
  try {
    const u = await join(code, "nv", "friend-nv", { verify: false });
    assert.equal((await stateOf(u)).status, "rewarded");
  } finally {
    config.requireEmailVerification = true;
  }
});

test("referrals.enabled switch: off stops codes, sign-up storage and rewards; admin view and switch are audited", async () => {
  const admin = await member("adm", { role: "admin" });
  const a = await member("sw");
  const code = (await req("/referrals/me", "GET", undefined, a.cookie)).body.code;
  const top = await req("/admin/referrals", "GET", undefined, admin.cookie);
  assert.equal(top.status, 200);
  assert.equal(top.body.enabled, true);
  assert.ok(Array.isArray(top.body.top));
  assert.equal((await req("/admin/referrals", "GET", undefined, a.cookie)).status, 403);
  assert.equal((await req("/admin/referrals/enabled", "POST", { enabled: false }, a.cookie)).status, 403);
  assert.equal((await req("/admin/referrals/enabled", "POST", { enabled: "no" }, admin.cookie)).status, 400);
  const pending = await join(code, "before", "friend-sw1", { verify: false });
  assert.equal((await stateOf(pending)).status, "pending");
  assert.equal((await req("/admin/referrals/enabled", "POST", { enabled: false }, admin.cookie)).body.enabled, false);
  assert.equal((await FeatureFlag.findOne({ where: { key: "referrals.enabled" } })).enabled, false);
  assert.ok(await AuditLog.findOne({ where: { action: "update_feature_flag", UserId: admin.user.id } }));
  assert.equal((await req("/referrals/me", "GET", undefined, a.cookie)).body.error, "feature_disabled");
  assert.equal((await req(`/referrals/code/${code}`)).body.valid, false);
  const during = await join(code, "during", "friend-sw2", { verify: false });
  assert.equal(await stateOf(during), undefined);
  const raw = await issueVerificationToken(db.VerificationToken, pending.id, "email_verify", 3600_000);
  await req("/auth/verify-email", "POST", { token: raw });
  assert.equal((await stateOf(pending)).status, "pending", "no reward while off");
  assert.equal((await req(`/members/${a.user.username}`)).body.invited ?? 0, 0);
  // Back on.
  await req("/admin/referrals/enabled", "POST", { enabled: true }, admin.cookie);
  assert.equal((await req("/referrals/me", "GET", undefined, a.cookie)).status, 200);
});

test("admin top referrers list", async () => {
  const admin = await member("adm2", { role: "admin" });
  const a = await member("top");
  const code = (await req("/referrals/me", "GET", undefined, a.cookie)).body.code;
  await join(code, "t1", "top-1");
  await join(code, "t2", "top-2");
  const r = await req("/admin/referrals", "GET", undefined, admin.cookie);
  const row = r.body.top.find((t) => t.userId === a.user.id);
  assert.equal(row.invited, 2);
  assert.ok(r.body.totals.rewarded >= 2);
  assert.ok(Object.keys(r.body.rejectedByReason).length >= 1);
  assert.ok(await ReferralCode.count());
});
