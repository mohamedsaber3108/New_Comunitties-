// Public status page and incidents (spec section 6 item 5): what the public
// sees, admin-only writes, audit rows, the last-10 rule and no internals.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-status-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Incident, AuditLog } = await import("./db.js");
const { default: app } = await import("./index.js");
const { overallStatus, validateIncident } = await import("./routes/status-page.js");

let server, base, adminCookie, memberCookie;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), headers: r.headers, cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
const inc = (over = {}) => ({ titleAr: "بطء في الموقع", titleEn: "Slow pages", bodyAr: "نعمل على الحل", bodyEn: "We are working on it", ...over });
before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  memberCookie = (await signupLogin(req, { name: "Plain Member", email: "st1@example.test", password: "abcdef1234", persona: "launchpad" })).cookie;
  adminCookie = (await signupLogin(req, { name: "Status Admin", email: "st2@example.test", password: "abcdef1234", persona: "launchpad" })).cookie;
  await User.update({ role: "admin" }, { where: { email: "st2@example.test" } });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
});

test("overallStatus: database down or a critical incident is an outage, any open incident degrades", () => {
  assert.equal(overallStatus(true, []), "operational");
  assert.equal(overallStatus(true, [{ impact: "minor" }]), "degraded");
  assert.equal(overallStatus(true, [{ impact: "major" }, { impact: "minor" }]), "degraded");
  assert.equal(overallStatus(true, [{ impact: "critical" }]), "outage");
  assert.equal(overallStatus(false, []), "outage");
});

test("validateIncident: titles 3-160 chars, known status and impact, text only", () => {
  assert.equal(validateIncident(inc()).ok, true);
  assert.equal(validateIncident(inc({ titleEn: "x" })).field, "titleEn");
  assert.equal(validateIncident(inc({ titleAr: "y".repeat(161) })).field, "titleAr");
  assert.equal(validateIncident(inc({ status: "weird" })).field, "status");
  assert.equal(validateIncident(inc({ impact: "huge" })).field, "impact");
  assert.equal(validateIncident({ titleEn: 5 }, { partial: true }).field, "titleEn");
  assert.equal(validateIncident({ status: "monitoring" }, { partial: true }).ok, true);
  assert.equal(validateIncident({ titleEn: "ok title" }).field, "titleAr", "a new incident needs both titles");
});

test("the public page works for a guest: operational with no incidents, short cache, no internals", async () => {
  const r = await req("/status");
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "operational");
  assert.deepEqual(r.body.open, []);
  assert.deepEqual(r.body.incidents, []);
  assert.deepEqual(r.body.components.map((c) => c.key).sort(), ["database", "website"]);
  assert.match(r.headers.get("cache-control"), /max-age=\d+/);
  assert.deepEqual(Object.keys(r.body).sort(), ["checkedAt", "components", "incidents", "open", "status"]);
});

test("only admins post or change incidents; members and guests are refused", async () => {
  assert.equal((await req("/admin/incidents", "POST", inc())).status, 401);
  assert.equal((await req("/admin/incidents", "POST", inc(), memberCookie)).status, 403);
  assert.equal((await req("/admin/incidents", "GET", null, memberCookie)).status, 403);
  assert.equal((await Incident.count()), 0);
});

test("posting an incident changes the public status, is audited, and resolving restores it", async () => {
  const bad = await req("/admin/incidents", "POST", inc({ titleEn: "" }), adminCookie);
  assert.equal(bad.status, 400);
  assert.equal(bad.body.field, "titleEn");
  const made = await req("/admin/incidents", "POST", inc({ impact: "major" }), adminCookie);
  assert.equal(made.status, 201);
  const id = made.body.item.id;
  let pub = await req("/status");
  assert.equal(pub.body.status, "degraded");
  assert.equal(pub.body.open.length, 1);
  assert.equal(pub.body.incidents[0].titleEn, "Slow pages");
  assert.ok(!("createdById" in pub.body.incidents[0]), "no internal fields");
  const audit = await AuditLog.findOne({ where: { action: "create_incident", subjectId: id } });
  assert.ok(audit);
  const details = JSON.parse(audit.details);
  assert.ok(details.requestId && "ip" in details && details.diff.created.to.titleEn === "Slow pages");

  const crit = await req(`/admin/incidents/${id}`, "PATCH", { impact: "critical", status: "identified" }, adminCookie);
  assert.equal(crit.body.item.impact, "critical");
  assert.equal((await req("/status")).body.status, "outage");

  const done = await req(`/admin/incidents/${id}`, "PATCH", { status: "resolved", bodyEn: "Fixed" }, adminCookie);
  assert.equal(done.body.item.status, "resolved");
  assert.ok(done.body.item.resolvedAt);
  pub = await req("/status");
  assert.equal(pub.body.status, "operational");
  assert.deepEqual(pub.body.open, []);
  assert.equal(pub.body.incidents[0].bodyEn, "Fixed");
  const upd = await AuditLog.findAll({ where: { action: "update_incident", subjectId: id } });
  assert.equal(upd.length, 2);
  const diff = JSON.parse(upd[0].details).diff.incident;
  assert.ok(diff.from && diff.to);
  // Reopening clears the end time.
  const reopened = await req(`/admin/incidents/${id}`, "PATCH", { status: "monitoring" }, adminCookie);
  assert.equal(reopened.body.item.resolvedAt, null);
  assert.equal((await req("/admin/incidents/not-an-id", "PATCH", { status: "resolved" }, adminCookie)).status, 404);
});

test("the public page lists the last 10 incidents, newest first, and keeps an old open incident visible", async () => {
  await Incident.destroy({ where: {} });
  const old = await Incident.create({ titleAr: "قديم", titleEn: "Old but open", status: "monitoring", impact: "minor", startedAt: new Date(Date.now() - 90 * 86400000) });
  for (let i = 0; i < 12; i++)
    await Incident.create({ titleAr: `حادث ${i}`, titleEn: `Incident ${i}`, status: "resolved", impact: "minor", startedAt: new Date(Date.now() - (i + 1) * 3600000), resolvedAt: new Date() });
  const r = await req("/status");
  assert.equal(r.body.incidents.length, 10);
  assert.equal(r.body.incidents[0].titleEn, "Incident 0");
  assert.ok(r.body.open.some((i) => i.id === old.id), "the old open incident is still shown as ongoing");
  assert.equal(r.body.status, "degraded");
  const list = await req("/admin/incidents", "GET", null, adminCookie);
  assert.equal(list.body.items.length, 13);
});
