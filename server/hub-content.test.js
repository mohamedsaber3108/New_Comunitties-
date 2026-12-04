// COM-ADM-11 (matrix ADM-14): hub landing content with draft, preview,
// publish and rollback. Roles, validation, "draft is not public", audit rows,
// stale edits (409) and the write rate limit, on the real routes.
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
// Small staff write limit so the limit test needs only a few real writes.
process.env.RATE_LIMIT_HUB_CONTENT_PER_10MIN = "9";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-hub-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AuditLog, HubContentVersion } = await import("./db.js");
const { default: app } = await import("./index.js");
const { validateHubContent } = await import("./hub-content.js");
const { programs, rooms, partners } = await import("../src/hub-content.js");

let server, base;
const c = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function signup(key, role) {
  const email = `${key}@hub.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  assert.ok(r.status < 300, "signup " + key);
  await User.update({ role: role || "member", username: key }, { where: { email } });
  c[key] = cookie;
}
const builtin = () => JSON.parse(JSON.stringify({ programs, rooms, partners }));
const edited = (title) => {
  const d = builtin();
  d.programs[0].titleEn = title;
  return d;
};
const latest = async () => (await req("/admin/hub-content", "GET", null, c.adm)).body.latestVersion;
const saveDraft = async (who, data, base, note = "") => req("/admin/hub-content/draft", "POST", { data, baseVersion: base ?? (await latest()), note }, c[who]);
const publish = async (who, base, note = "") => req("/admin/hub-content/publish", "POST", { baseVersion: base ?? (await latest()), note }, c[who]);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await signup("ali");
  await signup("mod", "moderator");
  await signup("adm", "admin");
  await signup("sup", "super_admin");
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("COM-ADM-11: shape check: allow-list of keys and lengths, text only", () => {
  assert.deepEqual(validateHubContent(builtin()).data, builtin(), "the built-in text is valid as it is");
  const bad = (mutate, field) => {
    const d = builtin();
    mutate(d);
    assert.ok(validateHubContent(d).fields?.includes(field), field);
  };
  bad((d) => (d.programs[0].titleEn = "<b>Hi</b>"), "programs.0.titleEn");
  bad((d) => (d.programs[0].titleEn = "x".repeat(121)), "programs.0.titleEn");
  bad((d) => (d.programs[0].titleEn = "   "), "programs.0.titleEn");
  bad((d) => (d.programs[0].status = "closed"), "programs.0.status");
  bad((d) => (d.rooms[0].persona = "nope"), "rooms.0.persona");
  bad((d) => (d.rooms[0].imageUrl = "https://x.test/a.png"), "rooms.0.imageUrl");
  bad((d) => (d.partners[1].id = d.partners[0].id), "partners.1.id");
  bad((d) => (d.partners = []), "partners");
  bad((d) => (d.plans = []), "plans");
  bad((d) => (d.programs[0].summaryAr = "a\u0000b"), "programs.0.summaryAr");
  assert.deepEqual(validateHubContent("text").fields, ["data"]);
});

test("COM-ADM-11: roles: member and moderator are refused, admin is let in", async () => {
  for (const who of ["ali", "mod"]) {
    assert.equal((await req("/admin/hub-content", "GET", null, c[who])).status, 403, who);
    assert.equal((await req("/admin/hub-content/preview", "GET", null, c[who])).status, 403, who);
    assert.equal((await saveDraft(who, builtin(), 0)).status, 403, who);
    assert.equal((await publish(who, 0)).status, 403, who);
    assert.equal((await req("/admin/hub-content/rollback", "POST", { baseVersion: 0, versionId: "x" }, c[who])).status, 403, who);
  }
  assert.equal((await req("/admin/hub-content")).status, 401);
  assert.equal((await req("/admin/hub-content", "GET", null, c.adm)).status, 200);
  assert.equal((await req("/admin/hub-content", "GET", null, c.sup)).status, 200);
});

test("COM-ADM-11: a fresh site shows the built-in text", async () => {
  const r = await req("/hub-content");
  assert.equal(r.status, 200);
  assert.equal(r.body.source, "builtin");
  assert.deepEqual({ programs: r.body.programs, rooms: r.body.rooms, partners: r.body.partners }, builtin());
});

test("COM-ADM-11: invalid drafts are 400 and save nothing", async () => {
  const noBase = await req("/admin/hub-content/draft", "POST", { data: builtin() }, c.adm);
  assert.equal(noBase.body.error, "invalid_base_version");
  const html = await saveDraft("adm", edited("<script>x</script>"), 0);
  assert.equal(html.status, 400);
  assert.deepEqual(html.body.fields, ["programs.0.titleEn"]);
  const extra = builtin();
  extra.programs[0].html = "<p>";
  assert.equal((await saveDraft("adm", extra, 0)).status, 400);
  assert.equal((await publish("adm", 0)).body.error, "no_draft");
  assert.equal((await req("/admin/hub-content/preview", "GET", null, c.adm)).status, 404);
  assert.equal(await HubContentVersion.count(), 0);
});

test("COM-ADM-11: a draft is not public; preview shows it; publish makes it public", async () => {
  const d = await saveDraft("adm", edited("Founder Readiness 2"), 0, "new title");
  assert.equal(d.status, 200);
  assert.equal(d.body.item.status, "draft");
  assert.equal((await req("/hub-content")).body.source, "builtin");
  assert.equal((await req("/hub-content")).body.programs[0].titleEn, "Founder Readiness");
  const p = await req("/admin/hub-content/preview", "GET", null, c.adm);
  assert.equal(p.body.source, "draft");
  assert.equal(p.body.programs[0].titleEn, "Founder Readiness 2");
  assert.equal((await req("/admin/hub-content/preview")).status, 401);
  const pub = await publish("adm", d.body.latestVersion, "go live");
  assert.equal(pub.status, 200);
  assert.equal(pub.body.item.status, "published");
  const open = await req("/hub-content");
  assert.equal(open.body.source, "published");
  assert.equal(open.body.programs[0].titleEn, "Founder Readiness 2");
  assert.equal((await req("/admin/hub-content/preview", "GET", null, c.adm)).status, 404, "the draft became the published version");
});

test("COM-ADM-11: a new publish archives the old one; roll back publishes a copy", async () => {
  const v1 = (await req("/admin/hub-content", "GET", null, c.adm)).body.published;
  await saveDraft("adm", edited("Founder Readiness 3"));
  await publish("adm", null, "second");
  assert.equal((await req("/hub-content")).body.programs[0].titleEn, "Founder Readiness 3");
  const list = (await req("/admin/hub-content", "GET", null, c.adm)).body;
  assert.equal(list.items.find((i) => i.id === v1.id).status, "archived");
  assert.equal(list.items.filter((i) => i.status === "published").length, 1);
  const bad = await req("/admin/hub-content/rollback", "POST", { versionId: "nope", baseVersion: list.latestVersion }, c.adm);
  assert.equal(bad.body.error, "invalid_version");
  assert.equal((await req("/admin/hub-content/rollback", "POST", { versionId: list.published.id, baseVersion: list.latestVersion }, c.adm)).body.error, "already_published");
  const rb = await req("/admin/hub-content/rollback", "POST", { versionId: v1.id, baseVersion: list.latestVersion, note: "bad wording" }, c.adm);
  assert.equal(rb.status, 200);
  assert.notEqual(rb.body.item.id, v1.id, "a copy, the old row stays as history");
  assert.equal((await req("/hub-content")).body.programs[0].titleEn, "Founder Readiness 2");
  const after = (await req("/admin/hub-content", "GET", null, c.adm)).body;
  assert.equal(after.items.filter((i) => i.status === "published").length, 1);
  assert.match(after.published.note, /^Rollback to v\d+: bad wording$/);
});

test("COM-ADM-11: two admins: a stale version gets 409 and nothing is overwritten", async () => {
  const seen = await latest();
  assert.equal((await saveDraft("adm", edited("From adm"), seen)).status, 200);
  const stale = await saveDraft("sup", edited("From sup"), seen);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "stale_version");
  assert.equal((await req("/admin/hub-content/preview", "GET", null, c.adm)).body.programs[0].titleEn, "From adm");
  // Publishing from a stale view is refused too: sup has not seen the draft.
  assert.equal((await publish("sup", seen)).status, 409);
  assert.equal((await req("/hub-content")).body.programs[0].titleEn, "Founder Readiness 2");
  assert.equal((await publish("sup", stale.body.latestVersion)).status, 200);
});

test("COM-ADM-11: every write leaves an audit row with who and the note", async () => {
  const rows = await AuditLog.findAll({ where: { subjectType: "hub_content" }, order: [["createdAt", "ASC"]] });
  const actions = rows.map((r) => r.action);
  for (const a of ["hub_content_save_draft", "hub_content_publish", "hub_content_rollback"]) assert.ok(actions.includes(a), a);
  const adm = await User.findOne({ where: { email: "adm@hub.test" } });
  const rb = rows.find((r) => r.action === "hub_content_rollback");
  assert.equal(rb.UserId, adm.id);
  assert.match(rb.details, /bad wording/);
  assert.match(rows.find((r) => r.action === "hub_content_publish").details, /go live/);
});

test("COM-ADM-11: writes are rate limited per staff member; refused ones are not counted", async () => {
  const { resetLimiters } = await import("./ratelimit.js");
  resetLimiters();
  process.env.RATE_LIMIT_DISABLED = "false";
  try {
    // A 400 and a 409 do not use up the count.
    for (let i = 0; i < 12; i++) assert.equal((await saveDraft("sup", edited("<b>"), 0)).status, 400);
    const stale = await saveDraft("sup", edited("Stale"), 0);
    assert.equal(stale.status, 409);
    let ok = 0;
    let limited = null;
    for (let i = 0; i < 12 && !limited; i++) {
      const r = await saveDraft("sup", edited(`Burst ${i}`));
      if (r.status === 429) limited = r;
      else {
        assert.equal(r.status, 200);
        ok++;
      }
    }
    assert.ok(limited, "a 429 came before 12 writes");
    assert.equal(ok, 9, "the limit is the 9 set for this test");
    // Reads, the public page and another staff member are not limited.
    assert.equal((await req("/admin/hub-content", "GET", null, c.sup)).status, 200);
    assert.equal((await req("/hub-content")).status, 200);
    assert.equal((await saveDraft("adm", edited("Adm still ok"))).status, 200);
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
    resetLimiters();
  }
});
