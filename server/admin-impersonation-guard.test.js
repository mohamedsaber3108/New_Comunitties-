// Impersonation guard on routes other than /me: while an admin views the site as a
// member, every write method is refused on every /api route (posts, billing and
// checkout, admin routes, account settings, unknown paths), GET still works, the
// end endpoint works, and the session stops authenticating after its 15 minutes.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
process.env.MFA_ENCRYPTION_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-impguard-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Session, Post, AuditLog } = await import("./db.js");
const { default: app } = await import("./index.js");
const { generateRecoveryCodes, encryptSecret, base32Encode } = await import("./mfa.js");
const { IMPERSONATION_MS } = await import("./routes/admin-user-actions.js");

let server, base;
const cookies = {};
const ids = {};
let recovery = [];
const PW = "abcdef1234";
const R = "a long enough reason";
async function raw(route, method = "GET", body, cookie, headers = {}) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* empty body */ }
  return { status: r.status, body: json, headers: r.headers, cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function mk(key, role) {
  const email = `${key}@example.test`;
  const r = await signupLogin((route, method, body, cookie) => raw(route, method, body, cookie), { name: "User " + key, email, password: PW, persona: "launchpad" });
  if (role !== "member") await User.update({ role }, { where: { email } });
  cookies[key] = r.cookie;
  ids[key] = (await User.findOne({ where: { email } })).id;
}
// Starts a fresh impersonation of `target` and returns the viewing and return cookies.
async function startViewing(target) {
  const r = await raw(`/admin/users/${ids[target]}/impersonate`, "POST", { reason: R, password: PW, code: recovery.shift() }, cookies.boss);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const set = r.headers.getSetCookie();
  return {
    imp: set.find((c) => c.startsWith("usam_session=")).split(";")[0],
    ret: set.find((c) => c.startsWith("usam_imp_return=")).split(";")[0],
  };
}

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await mk("boss", "admin");
  await mk("viewed", "member");
  await mk("viewed2", "member");
  await mk("other", "member");
  const { codes, hashes } = generateRecoveryCodes(30);
  recovery = codes;
  await User.update(
    { mfaEnabledAt: new Date(), mfaSecretEnc: encryptSecret(base32Encode(crypto.randomBytes(20))), mfaRecoveryHashes: JSON.stringify(hashes) },
    { where: { id: ids.boss } },
  );
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("while impersonating, POST/PUT/PATCH/DELETE are refused on posts, billing, checkout, admin, settings and unknown routes", async () => {
  const { imp } = await startViewing("viewed");
  const before = { posts: await Post.count(), name: (await User.findByPk(ids.viewed)).name };
  const writes = [
    ["POST", "/posts", { body: "written while viewing", community: "launchpad" }],
    ["PATCH", "/posts/00000000-0000-4000-8000-000000000000", { body: "x" }],
    ["DELETE", "/posts/00000000-0000-4000-8000-000000000000"],
    ["PUT", "/posts/00000000-0000-4000-8000-000000000000/reaction", { type: "like" }],
    ["POST", "/subscriptions", { plan: "pro", interval: "monthly" }],
    ["DELETE", "/subscriptions/current"],
    ["POST", "/payments/checkout", { plan: "pro" }],
    ["POST", "/admin/users/bulk", { action: "suspend", ids: [ids.other], confirmCount: 1, reason: R }],
    ["POST", `/admin/users/${ids.other}/ban`, { reason: R }],
    ["PATCH", "/me", { name: "Changed While Viewing" }],
    ["PUT", "/me", { name: "Changed While Viewing" }],
    ["POST", "/auth/logout", {}],
    ["PUT", `/members/${ids.other}/block`, {}],
    ["POST", "/no-such-route-at-all", {}],
  ];
  for (const [method, route, body] of writes) {
    const r = await raw(route, method, body, imp);
    assert.equal(r.status, 403, `${method} ${route}`);
    assert.equal(r.body.error, "impersonation_read_only", `${method} ${route}`);
  }
  assert.equal(await Post.count(), before.posts, "no post was created");
  assert.equal((await User.findByPk(ids.viewed)).name, before.name, "the viewed member was not changed");
  assert.equal((await User.findByPk(ids.other)).status, "active", "the admin route did not run");
  const refused = await AuditLog.count({ where: { action: "impersonation_write_refused", subjectId: ids.viewed } });
  assert.equal(refused, writes.length, "each refused write is audited");

  // Reads still work as the viewed member.
  assert.equal((await raw("/me", "GET", undefined, imp)).body.user.id, ids.viewed);
  assert.equal((await raw("/posts", "GET", undefined, imp)).status, 200);
  assert.equal((await raw("/me", "HEAD", undefined, imp)).status, 200);
  await Session.destroy({ where: { UserId: ids.viewed, impersonatedById: ids.boss } });
});

test("the end endpoint is the one write that works, and it returns to the admin", async () => {
  const { imp, ret } = await startViewing("viewed2");
  assert.equal((await raw("/admin/impersonation/end", "PUT", {}, `${imp}; ${ret}`)).status, 403, "only POST ends it");
  const end = await raw("/admin/impersonation/end", "POST", {}, `${imp}; ${ret}`);
  assert.equal(end.status, 200);
  assert.equal(end.body.returnedToAdmin, true);
  assert.equal((await raw("/me", "GET", undefined, imp)).body.user, null, "the viewing session is gone");
  assert.equal(await Session.count({ where: { UserId: ids.viewed2, impersonatedById: ids.boss } }), 0);
});

test("after the 15 minutes the viewing session no longer authenticates", async () => {
  assert.equal(IMPERSONATION_MS, 15 * 60 * 1000);
  const { imp, ret } = await startViewing("viewed");
  const sess = await Session.findOne({ where: { UserId: ids.viewed, impersonatedById: ids.boss } });
  const ttl = new Date(sess.expiresAt).getTime() - Date.now();
  assert.ok(ttl > 14 * 60_000 && ttl <= 15 * 60_000, `ttl ${ttl}`);
  assert.equal((await raw("/me", "GET", undefined, imp)).body.user.id, ids.viewed, "valid before expiry");

  // One minute before the end it still works; one second after it does not.
  await sess.update({ expiresAt: new Date(Date.now() + 60_000) });
  assert.equal((await raw("/me", "GET", undefined, imp)).body.user.id, ids.viewed);
  await sess.update({ expiresAt: new Date(Date.now() - 1000) });
  const me = await raw("/me", "GET", undefined, imp);
  assert.equal(me.body.user, null, "expired session is anonymous");
  assert.equal(me.body.impersonation, undefined);
  assert.equal((await raw("/me", "PATCH", { name: "Late Write" }, imp)).status, 401, "an expired session cannot write either");
  assert.notEqual((await User.findByPk(ids.viewed)).name, "Late Write");
  // The admin's own session is untouched.
  assert.equal((await raw("/me", "GET", undefined, cookies.boss)).body.user.id, ids.boss);
  void ret;
  await Session.destroy({ where: { UserId: ids.viewed, impersonatedById: ids.boss } });
});
