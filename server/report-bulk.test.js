// Item 9: moderator queue bulk actions and saved replies.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-bulk-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AuditLog, Report, Post, Notification, SavedReply, Community } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base, community;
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
  const email = `${key}@bulk.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  assert.ok(r.status < 300, "signup " + key);
  await User.update({ role: role || "member", username: key }, { where: { email } });
  c[key] = cookie;
  id[key] = (await User.findOne({ where: { email } })).id;
}
async function makeReports(n, reason = "spam links") {
  const post = await Post.create({ body: "post body here", UserId: id.ali, CommunityId: community.id, status: "published" });
  const out = [];
  for (let i = 0; i < n; i++) out.push((await Report.create({ UserId: id.bea, PostId: post.id, reason })).id);
  return out;
}
const batch = (who, body) => req("/admin/reports/batch", "POST", body, c[who]);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const k of ["ali", "bea"]) await signup(k);
  await signup("mod", "moderator");
  await signup("mod2", "moderator");
  await signup("adm", "admin");
  community = await Community.findOne();
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("batch: non-moderators and signed-out callers are refused", async () => {
  const ids = await makeReports(1);
  assert.equal((await batch("ali", { ids, status: "resolved" })).status, 403);
  assert.equal((await req("/admin/reports/batch", "POST", { ids, status: "resolved" })).status, 401);
  assert.equal((await Report.findByPk(ids[0])).status, "open");
});

test("batch: limit of 25, input checks", async () => {
  const ids = await makeReports(26);
  const tooMany = await batch("mod", { ids, status: "dismissed" });
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.body.error, "batch_too_large");
  assert.equal(await Report.count({ where: { status: "open", id: ids } }), 26);
  assert.equal((await batch("mod", { ids: ids.slice(0, 25), status: "dismissed" })).body.okCount, 25);
  assert.equal((await batch("mod", { ids: [], status: "resolved" })).body.error, "invalid_ids");
  assert.equal((await batch("mod", { ids: ["nope"], status: "resolved" })).body.error, "invalid_ids");
  assert.equal((await batch("mod", { ids: [ids[25], ids[25]], status: "resolved" })).body.error, "duplicate_ids");
  // Destructive or unknown actions are not accepted in bulk.
  for (const status of ["hidden", "removed", "suspended", "open", undefined])
    assert.equal((await batch("mod", { ids: [ids[25]], status })).body.error, "invalid_status", String(status));
});

test("batch: one audit row per item, with the actor", async () => {
  const ids = await makeReports(3);
  const r = await batch("mod", { ids, status: "resolved" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.results.map((x) => x.id), ids);
  assert.equal(r.body.okCount, 3);
  assert.equal(r.body.failedCount, 0);
  for (const rid of ids) {
    assert.equal((await Report.findByPk(rid)).status, "resolved");
    const rows = await AuditLog.findAll({ where: { action: "review_report", subjectId: rid } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].UserId, id.mod);
    assert.equal(rows[0].details, "bulk:resolved");
  }
});

test("batch: partial failure reports each item and keeps the good ones", async () => {
  const [a, b, held] = [...(await makeReports(2)), ...(await makeReports(1, "new_member_review"))];
  const missing = "00000000-0000-4000-8000-000000000000";
  await batch("mod2", { ids: [b], status: "dismissed" }); // b is closed already
  const r = await batch("mod", { ids: [a, missing, b, held], status: "resolved" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.results, [
    { id: a, ok: true },
    { id: missing, ok: false, error: "not_found" },
    { id: b, ok: false, error: "already_closed" },
    { id: held, ok: false, error: "needs_individual_review" },
  ]);
  assert.equal(r.body.okCount, 1);
  assert.equal(r.body.failedCount, 3);
  assert.equal((await Report.findByPk(a)).status, "resolved");
  assert.equal((await Report.findByPk(b)).status, "dismissed");
  assert.equal((await Report.findByPk(held)).status, "open");
  // Failed items leave no audit row of their own.
  assert.equal(await AuditLog.count({ where: { action: "review_report", subjectId: [missing, held] } }), 0);
  assert.equal(await AuditLog.count({ where: { action: "review_report", subjectId: b, UserId: id.mod } }), 0);
});

test("batch: the saved reply text reaches the reporter", async () => {
  const [one] = await makeReports(1);
  const text = "Thanks, we removed the links.";
  assert.equal((await batch("mod", { ids: [one], status: "resolved", reply: text })).body.okCount, 1);
  const n = await Notification.findOne({ where: { UserId: id.bea, kind: "report_reply" } });
  assert.equal(n.text, text);
});

test("saved replies: moderators create and read; members are refused", async () => {
  assert.equal((await req("/admin/saved-replies", "GET", null, c.ali)).status, 403);
  assert.equal((await req("/admin/saved-replies", "POST", { title: "Spam", body: "We removed it." }, c.ali)).status, 403);
  assert.equal((await req("/admin/saved-replies", "POST", { title: "x", body: "We removed it." }, c.mod)).body.error, "invalid_saved_reply");
  const made = await req("/admin/saved-replies", "POST", { title: "Spam", body: "We removed it." }, c.mod);
  assert.equal(made.status, 201);
  const list = await req("/admin/saved-replies", "GET", null, c.mod2);
  assert.equal(list.status, 200);
  assert.ok(list.body.items.some((s) => s.id === made.body.item.id && s.body === "We removed it."));
  assert.equal(await AuditLog.count({ where: { action: "create_saved_reply", subjectId: made.body.item.id } }), 1);
});

test("saved replies: edit and delete by the creator or an admin only", async () => {
  const made = await req("/admin/saved-replies", "POST", { title: "Off topic", body: "This is off topic." }, c.mod);
  const rid = made.body.item.id;
  const other = await req(`/admin/saved-replies/${rid}`, "PATCH", { title: "Off topic 2", body: "Changed." }, c.mod2);
  assert.equal(other.status, 403);
  assert.equal((await req(`/admin/saved-replies/${rid}`, "DELETE", null, c.mod2)).status, 403);
  assert.equal((await req(`/admin/saved-replies/${rid}`, "PATCH", { title: "Off topic 2", body: "Changed." }, c.ali)).status, 403);
  assert.equal((await SavedReply.findByPk(rid)).body, "This is off topic.");
  const own = await req(`/admin/saved-replies/${rid}`, "PATCH", { title: "Off topic 2", body: "Changed." }, c.mod);
  assert.equal(own.body.item.body, "Changed.");
  const byAdmin = await req(`/admin/saved-replies/${rid}`, "PATCH", { title: "Off topic 3", body: "Admin edit." }, c.adm);
  assert.equal(byAdmin.status, 200);
  assert.equal((await req(`/admin/saved-replies/${rid}`, "PATCH", { title: "", body: "" }, c.mod)).body.error, "invalid_saved_reply");
  assert.equal((await req(`/admin/saved-replies/${rid}`, "DELETE", null, c.adm)).status, 200);
  assert.equal(await SavedReply.count({ where: { id: rid } }), 0);
  assert.equal((await req(`/admin/saved-replies/${rid}`, "DELETE", null, c.adm)).status, 404);
  assert.equal((await req("/admin/saved-replies/not-a-uuid", "DELETE", null, c.adm)).status, 404);
});

test("single resolve still works and can carry a reply", async () => {
  const [one] = await makeReports(1);
  const r = await req(`/admin/reports/${one}`, "PATCH", { status: "dismissed", reply: "Not a violation." }, c.mod);
  assert.equal(r.status, 200);
  assert.equal((await Notification.findOne({ where: { UserId: id.bea, text: "Not a violation." } })).kind, "report_reply");
});
