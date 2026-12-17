// Product funnel dashboard: GET /admin/analytics/funnel (aggregate only).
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-funnel-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Community, Membership, Post, Comment } = await import("./db.js");
const { default: app } = await import("./index.js");
const { buildFunnel, parseFunnelDays, maskCount } = await import("./analytics.js");

let server, base, adminCookie, memberCookie;
async function req(route, cookie) {
  const r = await fetch(base + "/api/v1" + route, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function signup(email, role) {
  const r = await signupLogin(
    async (route, method, body) => {
      const x = await fetch(base + "/api/v1" + route, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {}),
      });
      return { status: x.status, body: await x.json().catch(() => ({})), cookie: x.headers.get("set-cookie")?.split(";")[0] };
    },
    { name: "U " + email, email, password: "abcdef1234", persona: "launchpad" },
  );
  if (role) await User.update({ role }, { where: { email } });
  return r.cookie;
}

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  adminCookie = await signup("admin@funnel.test", "admin");
  memberCookie = await signup("member@funnel.test");
  // Move the two sign-up accounts out of every window.
  await sequelize.query(`UPDATE "Users" SET "createdAt" = :at`, { replacements: { at: new Date(Date.now() - 400 * 86400_000) } });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("funnel is admin only", async () => {
  assert.equal((await req("/admin/analytics/funnel")).status, 401);
  assert.equal((await req("/admin/analytics/funnel", memberCookie)).status, 403);
  assert.equal((await req("/admin/analytics/funnel", adminCookie)).status, 200);
});

test("range validation: default 30, max 180", async () => {
  assert.equal((await req("/admin/analytics/funnel", adminCookie)).body.periodDays, 30);
  assert.equal((await req("/admin/analytics/funnel?days=180", adminCookie)).body.periodDays, 180);
  for (const bad of ["0", "181", "-3", "abc", "7.5", "1e2", "30x"]) {
    assert.equal((await req(`/admin/analytics/funnel?days=${bad}`, adminCookie)).status, 400, bad);
  }
  assert.equal(parseFunnelDays(undefined), 30);
  assert.equal(parseFunnelDays("1"), 1);
  assert.equal(parseFunnelDays("180"), 180);
  assert.equal(parseFunnelDays("181"), null);
});

test("aggregation is correct on seeded data and masks small cells", async () => {
  const comm = await Community.create({ slug: "funnel-c", nameEn: "F", nameAr: "ف" });
  const users = [];
  // 10 sign-ups in the window; 8 verified; 6 joined; 5 posted; 2 commented.
  for (let i = 0; i < 10; i++) {
    users.push(
      await User.create({
        name: "S" + i, username: "funnel_s" + i, email: `s${i}@funnel-seed.test`,
        passwordHash: "x", emailVerified: i < 8,
      }),
    );
  }
  // An old account and a deleted one are not in the cohort.
  await User.create({ name: "Old", username: "funnel_old", email: "old@funnel-seed.test", passwordHash: "x", emailVerified: true });
  await User.create({ name: "Del", username: "funnel_del", email: "del@funnel-seed.test", passwordHash: "x", isDeleted: true });
  await sequelize.query(`UPDATE "Users" SET "createdAt" = :at WHERE email = 'old@funnel-seed.test'`, { replacements: { at: new Date(Date.now() - 100 * 86400_000) } });
  for (let i = 0; i < 6; i++) await Membership.create({ UserId: users[i].id, CommunityId: comm.id });
  for (let i = 0; i < 5; i++) {
    await Post.create({ UserId: users[i].id, CommunityId: comm.id, body: "p" });
    await Post.create({ UserId: users[i].id, CommunityId: comm.id, body: "p2" });
  }
  const post = await Post.findOne({ where: { UserId: users[0].id } });
  for (let i = 0; i < 2; i++) await Comment.create({ UserId: users[i].id, PostId: post.id, body: "c" });

  const f = (await req("/admin/analytics/funnel?days=30", adminCookie)).body;
  const by = Object.fromEntries(f.steps.map((s) => [s.step, s]));
  assert.equal(by.signedUp.count, 10);
  assert.equal(by.verified.count, 8);
  assert.equal(by.joinedCommunity.count, 6);
  assert.equal(by.firstPost.count, 5, "distinct people, not posts");
  assert.equal(by.firstComment.count, "<5", "2 people is under the minimum cell");
  assert.equal(by.verified.pctOfSignups, 80);
  assert.equal(by.joinedCommunity.pctOfPrevious, 75);
  assert.equal(by.firstComment.pctOfSignups, null, "no percentage for a masked count");
  assert.equal(f.eventsEnabled, false, "events stay off by default");
  assert.equal(f.byDay.length, 30);
  const today = f.byDay.at(-1);
  assert.equal(today.signedUp, 10);
  assert.equal(today.firstComment, "<5");
  assert.equal(f.byDay[0].signedUp, "<5");
  // 100 days ago is outside a 30-day window but inside 180.
  const wide = (await req("/admin/analytics/funnel?days=180", adminCookie)).body;
  assert.equal(wide.steps[0].count, 11);
  // Nothing personal in the payload.
  const text = JSON.stringify(f);
  assert.ok(!text.includes("funnel-seed.test") && !text.includes(users[0].id));
});

test("buildFunnel masks every count below 5 and keeps 5", () => {
  assert.equal(maskCount(4), "<5");
  assert.equal(maskCount(0), "<5");
  assert.equal(maskCount(5), 5);
  const cohort = Array.from({ length: 4 }, (_, i) => ({ id: "u" + i, createdAt: new Date(), emailVerified: true }));
  const f = buildFunnel({ cohort, joined: new Set(), posted: new Set(), commented: new Set(), days: 7, eventsEnabled: true });
  assert.ok(f.steps.every((s) => s.count === "<5" && s.pctOfSignups === null));
  assert.equal(f.eventsEnabled, true);
});
