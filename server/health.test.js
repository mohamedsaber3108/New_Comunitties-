// COM-ADM-10 (matrix ADM-10): community health baseline. Admin only; weekly
// active members, week-4 return of one joining week, reports per 100 posts.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-health-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Post, Report } = await import("./db.js");
const { default: app } = await import("./index.js");

const DAY = 86400_000;
let server, base;
const c = {};
const id = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function signup(key, role) {
  const email = `${key}@health.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  assert.ok(r.status < 300, "signup " + key);
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  await User.update({ role: role || "member", username: key }, { where: { email } });
  c[key] = cookie;
  id[key] = (await User.findOne({ where: { email } })).id;
}
// Move a row back in time (createdAt is set by Sequelize on create).
const backdate = (table, rowId, daysAgo) =>
  sequelize.query(`UPDATE "${table}" SET "createdAt" = :d WHERE "id" = :id`, {
    replacements: { d: new Date(Date.now() - daysAgo * DAY), id: rowId },
  });
async function post(key, body) {
  const r = await req("/posts", "POST", { community: "launchpad", body }, c[key]);
  assert.ok(r.status < 300, "post " + key + " " + JSON.stringify(r.body));
  return (await Post.findOne({ where: { UserId: id[key] }, order: [["createdAt", "DESC"]] })).id;
}

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const k of ["mem", "cara", "dino"]) await signup(k);
  await signup("adm", "admin");
  await signup("mod", "moderator");
  for (const k of ["mem", "cara", "dino"]) await req("/communities/launchpad/join", "POST", null, c[k]);
  // Cara and Dino joined in the week that started 35 days ago.
  await backdate("Users", id.cara, 30);
  await backdate("Users", id.dino, 31);
  // Cara posted in her 4th week (days 21 to 28 after joining = 9 to 2 days ago).
  await backdate("Posts", await post("cara", "Week four post"), 5);
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("COM-ADM-10: health is for admins only", async () => {
  assert.equal((await req("/admin/health")).status, 401, "signed out");
  assert.equal((await req("/admin/health", "GET", null, c.mem)).status, 403);
  assert.equal((await req("/admin/health", "GET", null, c.mod)).status, 403);
  const r = await req("/admin/health", "GET", null, c.adm);
  assert.equal(r.status, 200);
  assert.equal(r.body.target, null, "baseline only, no target");
  assert.equal(r.body.timezone, "UTC");
  for (const k of ["weeklyActive", "week4Return", "reportsPer100Posts"]) assert.ok(r.body.definitions[k], "definition for " + k);
});

test("COM-ADM-10: week-4 return counts one joining week and only activity in days 21 to 28", async () => {
  const before = (await req("/admin/health", "GET", null, c.adm)).body;
  assert.equal(before.week4Return.cohortSize, 2);
  assert.equal(before.week4Return.returned, 1);
  assert.equal(before.week4Return.ratePct, 50);
  // Dino posts today: that is after his 4th week, so he does not count as returned,
  // but he is now active this week.
  await post("dino", "Back today");
  const after = (await req("/admin/health", "GET", null, c.adm)).body;
  assert.equal(after.week4Return.returned, 1);
  assert.equal(after.weeklyActive, before.weeklyActive + 1);
  assert.equal(after.weeklyActiveByWeek.length, 8);
  assert.equal(after.weeklyActiveByWeek.at(-1).value, after.weeklyActive);
});

test("COM-ADM-10: reports per 100 posts uses the last 28 days", async () => {
  const before = (await req("/admin/health", "GET", null, c.adm)).body.reportsPer100Posts;
  const postId = await post("mem", "Please review me");
  await Report.create({ PostId: postId, reason: "spam" });
  const r = (await req("/admin/health", "GET", null, c.adm)).body.reportsPer100Posts;
  assert.equal(r.periodDays, 28);
  assert.equal(r.reports, before.reports + 1);
  assert.equal(r.posts, before.posts + 1);
  assert.equal(r.value, Math.round((r.reports / r.posts) * 1000) / 10);
  // A report older than 28 days is left out.
  const old = await Report.create({ PostId: postId, reason: "old" });
  await backdate("Reports", old.id, 40);
  assert.equal((await req("/admin/health", "GET", null, c.adm)).body.reportsPer100Posts.reports, r.reports);
});

// Set a row's createdAt to an exact time.
const setAt = (table, rowId, when) =>
  sequelize.query(`UPDATE "${table}" SET "createdAt" = :d WHERE "id" = :id`, { replacements: { d: when, id: rowId } });

test("COM-ADM-10: the week-4 window includes day 21 and leaves out day 28; a small cohort is flagged", async () => {
  const before = (await req("/admin/health", "GET", null, c.adm)).body.week4Return;
  for (const k of ["eve", "fay"]) {
    await signup(k);
    await req("/communities/launchpad/join", "POST", null, c[k]);
  }
  await backdate("Users", id.eve, 33);
  await backdate("Users", id.fay, 32);
  const joined = async (k) => new Date((await User.findByPk(id[k])).createdAt).getTime();
  // Eve posts exactly 28 days after joining: outside her 4th week.
  await setAt("Posts", await post("eve", "Day 28"), new Date((await joined("eve")) + 28 * DAY));
  // Fay posts exactly 21 days after joining: inside her 4th week.
  await setAt("Posts", await post("fay", "Day 21"), new Date((await joined("fay")) + 21 * DAY));
  const after = (await req("/admin/health", "GET", null, c.adm)).body.week4Return;
  assert.equal(after.cohortSize, before.cohortSize + 2);
  assert.equal(after.returned, before.returned + 1, "day 21 counts, day 28 does not");
  assert.equal(after.smallCohort, true);
});
