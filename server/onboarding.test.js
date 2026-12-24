// Onboarding wizard server side (migration 0027), the session hint cookie and
// the landing rule. Spec section 6 item 2.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-onb-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, OnboardingProgress, Community, Membership, Follow } = await import("./db.js");
const { default: app } = await import("./index.js");
const { landingFor } = await import("../src/auth/authFlow.js");
const { sectionForTab, SETTINGS_SECTION_KEYS } = await import("../src/pages/settingsSections.js");

let server, base;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: r.headers.get("set-cookie")?.split(";")[0], setCookies: r.headers.getSetCookie() };
}
const join = async (email, name = "User") => {
  const r = await signupLogin(req, { name, email, password: "abcdef1234", persona: "launchpad" });
  return r;
};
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
});

test("a new member is pending in the login answer and in /me", async () => {
  const r = await join("onb1@example.test");
  assert.equal(r.status, 200);
  assert.equal(r.body.onboarding.pending, true);
  assert.equal(r.body.onboarding.status, "pending");
  const me = await req("/me", "GET", null, r.cookie);
  assert.deepEqual({ ...me.body.onboarding }, { status: "pending", step: 0, pathway: null, pending: true });
  assert.equal((await req("/me")).body.onboarding, null);
});

test("progress is saved on the server and resumes; a bad step or pathway is refused", async () => {
  const { cookie } = await join("onb2@example.test");
  assert.equal((await req("/me/onboarding", "PUT", { step: 9 }, cookie)).status, 400);
  assert.equal((await req("/me/onboarding", "PUT", { step: -1 }, cookie)).status, 400);
  assert.equal((await req("/me/onboarding", "PUT", { pathway: "nope" }, cookie)).status, 400);
  const r = await req("/me/onboarding", "PUT", { step: 1, pathway: "hrconnect" }, cookie);
  assert.equal(r.body.status, "in_progress");
  assert.equal(r.body.pathway, "hrconnect");
  // The pathway is also the persona.
  assert.equal((await req("/me", "GET", null, cookie)).body.user.persona, "hrconnect");
  await req("/me/onboarding", "PUT", { step: 3 }, cookie);
  // Going back never lowers the saved step.
  assert.equal((await req("/me/onboarding", "PUT", { step: 1 }, cookie)).body.step, 3);
  assert.equal((await req("/me/onboarding", "GET", null, cookie)).body.step, 3);
  assert.equal((await req("/me/onboarding")).status, 401);
});

test("complete and skip are stored; a stale tab cannot reopen the wizard", async () => {
  const a = await join("onb3@example.test");
  const done = await req("/me/onboarding/complete", "POST", null, a.cookie);
  assert.equal(done.body.status, "done");
  assert.equal(done.body.pending, false);
  const again = await req("/me/onboarding", "PUT", { step: 0 }, a.cookie);
  assert.equal(again.body.status, "done");
  const user = await User.findOne({ where: { email: "onb3@example.test" } });
  assert.ok((await OnboardingProgress.findOne({ where: { UserId: user.id } })).completedAt);
  const b = await join("onb4@example.test");
  const skipped = await req("/me/onboarding/skip", "POST", null, b.cookie);
  assert.equal(skipped.body.status, "skipped");
  assert.equal(skipped.body.pending, false);
  // A second login does not bring the wizard back.
  const login = await req("/auth/login", "POST", { email: "onb4@example.test", password: "abcdef1234" });
  assert.equal(login.body.onboarding.pending, false);
});

test("ONBOARDING_REDIRECT=false and staff accounts are never sent to the wizard", async () => {
  const { cookie } = await join("onb5@example.test");
  process.env.ONBOARDING_REDIRECT = "false";
  try {
    const me = await req("/me", "GET", null, cookie);
    assert.equal(me.body.onboarding.pending, false);
    assert.equal(me.body.onboarding.status, "pending"); // the page itself still works
  } finally {
    delete process.env.ONBOARDING_REDIRECT;
  }
  await User.update({ role: "admin" }, { where: { email: "onb5@example.test" } });
  assert.equal((await req("/me", "GET", null, cookie)).body.onboarding.pending, false);
});

test("landingFor: a requested page wins, staff go to /admin, new members to /welcome", () => {
  assert.equal(landingFor({ role: "member" }, undefined, { pending: true }), "/welcome");
  assert.equal(landingFor({ role: "member" }, undefined, { pending: false }), "/home");
  assert.equal(landingFor({ role: "member" }, undefined, null), "/home");
  assert.equal(landingFor({ role: "member" }, "/events/1", { pending: true }), "/events/1");
  assert.equal(landingFor({ role: "admin" }, undefined, { pending: true }), "/admin");
  assert.equal(landingFor({ role: "member" }, "//evil.test", { pending: true }), "/welcome");
});

test("suggestions: communities with join state, people who opted in, never yourself or people you follow", async () => {
  const me = await join("onb6@example.test", "Me Suggest");
  const a = await join("onb7@example.test", "Visible A");
  const b = await join("onb8@example.test", "Visible B");
  await join("onb9@example.test", "Hidden C");
  await User.update({ discoverable: true }, { where: { email: ["onb6@example.test", "onb7@example.test", "onb8@example.test"] } });
  const ids = Object.fromEntries((await User.findAll()).map((u) => [u.email, u.id]));
  void a;
  void b;
  let r = await req("/me/onboarding/suggestions", "GET", null, me.cookie);
  assert.equal(r.status, 200);
  const names = r.body.people.map((p) => p.name);
  assert.ok(names.includes("Visible A") && names.includes("Visible B"));
  assert.ok(!names.includes("Me Suggest"), "not yourself");
  assert.ok(!names.includes("Hidden C"), "not people who did not opt in");
  assert.ok(r.body.people.every((p) => !("email" in p)));
  await Follow.create({ FollowerId: ids["onb6@example.test"], FollowingId: ids["onb7@example.test"] });
  r = await req("/me/onboarding/suggestions", "GET", null, me.cookie);
  assert.ok(!r.body.people.map((p) => p.name).includes("Visible A"), "already followed");
  const c = r.body.communities[0];
  assert.ok(c.slug && "joined" in c && "hasRules" in c);
  const com = await Community.findOne({ where: { slug: c.slug } });
  await Membership.create({ UserId: ids["onb6@example.test"], CommunityId: com.id });
  r = await req("/me/onboarding/suggestions", "GET", null, me.cookie);
  assert.equal(r.body.communities.find((x) => x.slug === c.slug).joined, true);
  // The pathway community comes first.
  await req("/me/onboarding", "PUT", { pathway: "studentzone" }, me.cookie);
  r = await req("/me/onboarding/suggestions", "GET", null, me.cookie);
  assert.equal(r.body.communities[0].slug, "studentzone");
});

test("the headline is saved through PATCH /me and shown in the public profile fields", async () => {
  const { cookie } = await join("onb10@example.test");
  const r = await req("/me", "PATCH", { headline: "Founder of a delivery app" }, cookie);
  assert.equal(r.body.user.headline, "Founder of a delivery app");
  const long = await req("/me", "PATCH", { headline: "x".repeat(500) }, cookie);
  assert.equal(long.body.user.headline.length, 120);
});

test("session hint cookie: set with the session, readable by the page, cleared on sign-out, added for old sessions", async () => {
  const login = await join("onb11@example.test");
  const hint = login.setCookies.find((c) => c.startsWith("usam_s="));
  assert.ok(hint, "login sets the hint");
  assert.match(hint, /^usam_s=1;/);
  assert.doesNotMatch(hint, /HttpOnly/i);
  const session = login.setCookies.find((c) => c.startsWith("usam_session="));
  assert.match(session, /HttpOnly/i);
  assert.ok(login.setCookies.indexOf(session) < login.setCookies.indexOf(hint), "session cookie stays first");
  // A page load with a session cookie but no hint (a session from before this change).
  const page = await fetch(base + "/communities/launchpad", { headers: { Cookie: login.cookie } });
  assert.ok((page.headers.getSetCookie() || []).some((c) => c.startsWith("usam_s=1")));
  // With the hint already there nothing is added; without a session nothing is set.
  const again = await fetch(base + "/communities/launchpad", { headers: { Cookie: `${login.cookie}; usam_s=1` } });
  assert.ok(!(again.headers.getSetCookie() || []).some((c) => c.startsWith("usam_s=")));
  const guest = await fetch(base + "/communities/launchpad");
  assert.ok(!(guest.headers.getSetCookie() || []).some((c) => c.startsWith("usam_s=")));
  const out = await req("/auth/logout", "POST", null, login.cookie);
  const cleared = out.setCookies.find((c) => c.startsWith("usam_s="));
  assert.ok(cleared && /Expires=Thu, 01 Jan 1970|Max-Age=0/i.test(cleared), "logout clears the hint");
});

test("settings: every old ?tab= value lands on a real section, unknown values on profile", () => {
  for (const tab of ["moderation", "mfa", "preferences", "notifications", "privacy", "billing", "profile", "MODERATION"]) assert.ok(SETTINGS_SECTION_KEYS.includes(sectionForTab(tab)), tab);
  assert.equal(sectionForTab("moderation"), "account");
  assert.equal(sectionForTab("preferences"), "notifications");
  assert.equal(sectionForTab("whatever"), "profile");
  assert.equal(sectionForTab(null), "profile");
  assert.deepEqual(SETTINGS_SECTION_KEYS, ["profile", "account", "security", "notifications", "privacy", "billing"]);
});

test("migration 0027: adds the tables and marks existing members as onboarded, safe to run twice", async () => {
  const mig = await import("./migrations/0027_onboarding.js");
  const qi = sequelize.getQueryInterface();
  const old = await join("onb12@example.test");
  assert.equal(old.status, 200);
  const user = await User.findOne({ where: { email: "onb12@example.test" } });
  await OnboardingProgress.destroy({ where: { UserId: user.id } });
  const Sequelize = (await import("sequelize")).Sequelize;
  await mig.up(qi, Sequelize);
  const row = await OnboardingProgress.findOne({ where: { UserId: user.id } });
  assert.ok(row.skippedAt, "existing member is marked skipped");
  const before = await OnboardingProgress.count();
  await mig.up(qi, Sequelize);
  assert.equal(await OnboardingProgress.count(), before, "second run adds nothing");
  assert.equal((await req("/me", "GET", null, old.cookie)).body.onboarding.pending, false);
});
