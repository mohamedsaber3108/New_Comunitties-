// Site settings and feature flags (spec section 7, items 11 and 13; migration 0023).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-sitesettings-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AuditLog, FeatureFlag, SiteSetting, MediaAsset } = await import("./db.js");
const { default: app } = await import("./index.js");
const S = await import("./site-settings.js");
const F = await import("./flags.js");
const { applySeo, sendIndexHtml } = await import("./seo.js");
const { runHousekeeping } = await import("./housekeeping.js");

let server, base;
const c = {};
const id = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body && method !== "GET" ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), headers: r.headers };
}
async function signup(key, role) {
  const email = `${key}@sitesettings.test`;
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
const patch = (body, who = "sup") => req("/admin/settings", "PATCH", body, c[who]);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await signup("mem");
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

// ---- validation (pure) ---------------------------------------------------------
test("text settings: length, control characters and HTML are refused", async () => {
  assert.deepEqual(await S.checkValue("siteNameEn", "  USAM Hub  "), { ok: true, value: "USAM Hub" });
  assert.deepEqual(await S.checkValue("siteNameEn", ""), { ok: true, value: null });
  assert.equal((await S.checkValue("siteNameEn", "x".repeat(61))).error, "invalid_value");
  assert.equal((await S.checkValue("siteNameEn", "a\nb")).error, "invalid_value");
  assert.equal((await S.checkValue("siteNameEn", 42)).error, "invalid_value");
  assert.equal((await S.checkValue("siteNameEn", "<b>x</b>")).error, "html_not_allowed");
  assert.equal((await S.checkValue("legalTermsEn", "Para one\r\n\r\n<script>alert(1)</script>")).error, "html_not_allowed");
  assert.equal((await S.checkValue("legalTermsEn", "x".repeat(S.LEGAL_MAX + 1))).error, "invalid_value");
  assert.deepEqual(await S.checkValue("legalTermsEn", "One\r\n\r\nTwo"), { ok: true, value: "One\n\nTwo" });
  assert.equal((await S.checkValue("nope", "x")).error, "unknown_setting");
});

test("accent comes from the fixed palette; banner level and flag are checked", async () => {
  for (const a of S.ACCENTS) assert.equal((await S.checkValue("accent", a)).ok, true);
  assert.equal((await S.checkValue("accent", "#ff0000")).error, "invalid_accent");
  assert.equal((await S.checkValue("bannerLevel", "danger")).error, "invalid_level");
  assert.equal((await S.checkValue("bannerActive", "yes")).error, "invalid_value");
  assert.equal((await S.checkValue("bannerActive", true)).ok, true);
});

test("social links: https only and each network's own hosts", async () => {
  assert.equal((await S.checkValue("socialLinkedin", "https://www.linkedin.com/company/usam")).ok, true);
  for (const v of [
    "http://www.linkedin.com/company/usam",
    "https://evil.example/linkedin.com",
    "https://linkedin.com.evil.example/x",
    "https://user:pw@www.linkedin.com/x",
    "https://www.linkedin.com:8443/x",
    "javascript:alert(1)",
    "//www.linkedin.com/x",
    "https://www.facebook.com/usam", // a real host, but not LinkedIn's
  ])
    assert.equal((await S.checkValue("socialLinkedin", v)).error, "invalid_url", v);
  assert.equal((await S.checkValue("socialX", "https://twitter.com/usam")).ok, true);
});

test("banner link: https or a site path, never javascript, data or //host", async () => {
  for (const v of ["/pricing", "https://example.com/offer"]) assert.equal((await S.checkValue("bannerLink", v)).ok, true, v);
  for (const v of ["javascript:alert(1)", "data:text/html,x", "//evil.example", "http://example.com", "/\\evil", "/a b"])
    assert.equal((await S.checkValue("bannerLink", v)).error, "invalid_url", v);
});

test("logo must be an existing media asset", async () => {
  const deps = { assetExists: async (x) => x === "11111111-1111-4111-8111-111111111111" };
  assert.equal((await S.checkValue("logoAssetId", "11111111-1111-4111-8111-111111111111", deps)).ok, true);
  assert.equal((await S.checkValue("logoAssetId", "22222222-2222-4222-8222-222222222222", deps)).error, "invalid_logo");
  assert.equal((await S.checkValue("logoAssetId", "not-a-uuid", deps)).error, "invalid_logo");
  assert.equal((await S.checkValue("logoAssetId", null, deps)).value, null);
});

test("banner dates: end after start, and an active banner needs text", async () => {
  const cur = Object.fromEntries(S.SETTING_KEYS.map((k) => [k, null]));
  let r = await S.validatePatch({ bannerStart: "2030-01-02T00:00:00Z", bannerEnd: "2030-01-01T00:00:00Z" }, cur);
  assert.equal(r.error, "invalid_window");
  r = await S.validatePatch({ bannerStart: "garbage" }, cur);
  assert.equal(r.error, "invalid_date");
  r = await S.validatePatch({ bannerActive: true }, cur);
  assert.equal(r.error, "banner_text_required");
  r = await S.validatePatch({ bannerActive: true, bannerTextEn: "Hello" }, cur);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.changes).sort(), ["bannerActive", "bannerTextEn"]);
});

// ---- banner date window (pure) -------------------------------------------------
test("banner shows only inside its dates and only when active", () => {
  const base = Object.fromEntries(S.SETTING_KEYS.map((k) => [k, null]));
  const v = { ...base, bannerActive: true, bannerTextEn: "Sale", bannerStart: "2030-01-10T00:00:00.000Z", bannerEnd: "2030-01-20T00:00:00.000Z" };
  const at = (s) => S.publicView(v, null, new Date(s)).banner;
  assert.equal(at("2030-01-09T23:59:59Z"), null, "before start");
  assert.equal(at("2030-01-10T00:00:00Z")?.text.en, "Sale", "at start");
  assert.equal(at("2030-01-19T23:59:59Z")?.text.en, "Sale", "inside");
  assert.equal(at("2030-01-20T00:00:00Z"), null, "end is exclusive");
  assert.equal(S.publicView({ ...v, bannerActive: false }, null, new Date("2030-01-15T00:00:00Z")).banner, null, "switched off");
  const open = { ...base, bannerActive: true, bannerTextAr: "مرحبا" };
  assert.equal(S.publicView(open).banner.level, "info");
  assert.equal(S.publicView(open).banner.text.ar, "مرحبا");
});

// ---- SEO fallback --------------------------------------------------------------
const HTML =
  '<html><head><meta name="description" content="Old desc"/><meta property="og:title" content="USAM Communities"/><meta property="og:description" content="Old og"/><meta property="og:site_name" content="USAM Communities"/><title>USAM Communities</title></head></html>';
const none = () => S.publicView(Object.fromEntries(S.SETTING_KEYS.map((k) => [k, null])));

test("SEO: with nothing saved the page is unchanged; saved values replace it and are escaped", () => {
  assert.equal(applySeo(HTML, none()), HTML);
  assert.equal(applySeo(HTML, null), HTML);
  const v = { ...Object.fromEntries(S.SETTING_KEYS.map((k) => [k, null])), seoTitleEn: 'A "quoted" <title> & more', seoDescriptionEn: "Short \"desc\"" };
  const out = applySeo(HTML, S.publicView(v));
  assert.match(out, /<title>A "quoted" &lt;title&gt; &amp; more<\/title>/);
  assert.match(out, /og:title" content="A &quot;quoted&quot; &lt;title&gt; &amp; more"/);
  assert.match(out, /name="description" content="Short &quot;desc&quot;"/);
  assert.match(out, /og:site_name" content="USAM Communities"/, "site name not saved: kept");
  assert.ok(!out.includes("Old desc"));
  // Arabic wins when both are saved (the page default language).
  const both = applySeo(HTML, S.publicView({ ...v, seoTitleAr: "عنوان" }));
  assert.match(both, /<title>عنوان<\/title>/);
});

test("sendIndexHtml serves the file unchanged until a name or SEO value is saved", async () => {
  const file = path.join(temp, "index.html");
  fs.writeFileSync(file, HTML);
  const mini = express();
  mini.get("/", (req, res) => sendIndexHtml(res, file));
  const s = mini.listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  const url = `http://127.0.0.1:${s.address().port}/`;
  try {
    assert.equal(await fetch(url).then((r) => r.text()), HTML);
    assert.equal((await patch({ seoTitleEn: "Saved title" })).status, 200);
    const html = await fetch(url).then((r) => r.text());
    assert.match(html, /<title>Saved title<\/title>/);
    assert.match(html, /Old desc/, "description not saved: kept");
    assert.equal((await patch({ seoTitleEn: "" })).status, 200);
    assert.equal(await fetch(url).then((r) => r.text()), HTML, "clearing the value restores today's page");
  } finally {
    s.close();
  }
});

// ---- API: who may change settings ----------------------------------------------
test("settings are super_admin only; everyone else is refused", async () => {
  for (const [m, body] of [["GET"], ["PATCH", { siteNameEn: "X" }]]) {
    assert.equal((await req("/admin/settings", m, body)).status, 401, "guest " + m);
    for (const who of ["mem", "mod", "adm"]) {
      const r = await req("/admin/settings", m, body, c[who]);
      assert.equal(r.status, 403, who + " " + m);
      assert.ok(["forbidden", "super_admin_required"].includes(r.body.error), r.body.error);
    }
  }
  assert.equal((await SiteSetting.count({ where: { key: "siteNameEn" } })), 0, "a refused write stores nothing");
  assert.equal((await req("/admin/settings", "GET", null, c.sup)).status, 200);
});

test("PATCH validates, saves, audits before/after and leaves the rest untouched", async () => {
  let r = await patch({ siteNameEn: "<b>x</b>" });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, "siteNameEn");
  r = await patch({ socialLinkedin: "http://www.linkedin.com/x" });
  assert.deepEqual([r.status, r.body.error], [400, "invalid_url"]);
  r = await patch({ nope: 1 });
  assert.equal(r.body.error, "unknown_setting");
  r = await patch({ siteNameEn: "Valid", accent: "magenta" });
  assert.equal(r.status, 400);
  assert.equal(await SiteSetting.count({ where: { key: "siteNameEn" } }), 0, "all or nothing");

  r = await patch({ siteNameAr: "مجتمعات", siteNameEn: "Hub One", accent: "ocean", socialX: "https://x.com/usam" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.changed.sort(), ["accent", "siteNameAr", "siteNameEn", "socialX"]);
  r = await patch({ siteNameEn: "Hub Two" });
  assert.deepEqual(r.body.changed, ["siteNameEn"]);
  const row = (await AuditLog.findAll({ where: { action: "update_site_settings" }, order: [["createdAt", "DESC"]] }))[0];
  const d = JSON.parse(row.details);
  assert.deepEqual(d.diff.siteNameEn, { from: "Hub One", to: "Hub Two" });
  assert.ok(d.ip !== undefined && "requestId" in d);
  assert.equal(row.UserId, id.sup);
  const rows = await AuditLog.count({ where: { action: "update_site_settings" } });
  const same = await patch({ siteNameEn: "Hub Two" });
  assert.deepEqual(same.body.changed, [], "no change, no audit row");
  assert.equal(await AuditLog.count({ where: { action: "update_site_settings" } }), rows);
});

// ---- API: the public view ------------------------------------------------------
test("public /site-settings shows saved values at once and never leaks admin-only data", async () => {
  const logo = await MediaAsset.create({ UserId: id.sup, storageKey: "k/logo.png", url: "/uploads/logo.png", mimeType: "image/png", sizeBytes: 10 });
  const r0 = await patch({
    logoAssetId: logo.id,
    seoTitleEn: "SEO title",
    legalTermsEn: "Line one\n\nLine two",
    bannerTextEn: "SECRET-DRAFT-BANNER",
    bannerActive: false,
  });
  assert.equal(r0.status, 200);
  const pub = await req("/site-settings");
  assert.equal(pub.status, 200);
  assert.equal(pub.body.siteName.en, "Hub Two");
  assert.equal(pub.body.logoUrl, "/uploads/logo.png");
  assert.equal(pub.body.accent, "ocean");
  assert.equal(pub.body.social.x, "https://x.com/usam");
  assert.equal(pub.body.legal.terms.en, "Line one\n\nLine two");
  assert.equal(pub.body.banner, null, "a switched-off banner is not sent");
  const raw = JSON.stringify(pub.body);
  for (const secret of ["SECRET-DRAFT-BANNER", logo.id, id.sup, "updatedBy", "bannerActive", "bannerStart", "logoAssetId", "updatedAt"])
    assert.ok(!raw.includes(secret), "leaked " + secret);
  assert.deepEqual(Object.keys(pub.body).sort(), ["accent", "banner", "legal", "logoUrl", "seo", "siteName", "social"]);
  // No sign-in needed, and the browser must revalidate.
  assert.match(pub.headers.get("cache-control"), /no-cache/);

  // A future window keeps it hidden; an open window shows it.
  await patch({ bannerActive: true, bannerStart: new Date(Date.now() + 3600_000).toISOString() });
  assert.equal((await req("/site-settings")).body.banner, null, "starts in the future");
  await patch({ bannerStart: new Date(Date.now() - 3600_000).toISOString(), bannerEnd: new Date(Date.now() + 3600_000).toISOString(), bannerLevel: "warning", bannerLink: "/pricing" });
  const live = (await req("/site-settings")).body.banner;
  assert.match(live.key, /^[0-9a-f]{16}$/); // round 8: lets a member dismiss this notice
  assert.deepEqual({ ...live, key: undefined }, { text: { ar: null, en: "SECRET-DRAFT-BANNER" }, link: "/pricing", level: "warning", key: undefined });
  await patch({ bannerEnd: new Date(Date.now() - 1000).toISOString(), bannerStart: new Date(Date.now() - 7200_000).toISOString() });
  assert.equal((await req("/site-settings")).body.banner, null, "ended");
});

test("the clean-up job keeps the logo asset but still removes other orphan uploads", async () => {
  const logoId = JSON.parse((await SiteSetting.findOne({ where: { key: "logoAssetId" } })).value);
  const old = new Date(Date.now() - 3 * 86400_000);
  const other = await MediaAsset.create({ UserId: id.sup, storageKey: "k/o.png", url: "/uploads/o.png", mimeType: "image/png", sizeBytes: 10 });
  await sequelize.query('UPDATE "MediaAssets" SET "createdAt" = :d WHERE id IN (:ids)', { replacements: { d: old, ids: [logoId, other.id] } });
  await runHousekeeping({
    Session: sequelize.models.Session,
    VerificationToken: sequelize.models.VerificationToken,
    OutboxMessage: sequelize.models.OutboxMessage,
    WebhookEvent: sequelize.models.WebhookEvent,
    Notification: sequelize.models.Notification,
    MediaAsset,
    User,
    models: sequelize.models,
  });
  assert.ok(await MediaAsset.findByPk(logoId), "logo kept");
  assert.equal(await MediaAsset.findByPk(other.id), null, "other orphan removed");
});

test("migration 0023 is additive and re-runnable", async () => {
  const m = await import("./migrations/0023_site_settings.js");
  assert.equal(m.name, "0023_site_settings");
  const qi = sequelize.getQueryInterface();
  await sequelize.transaction(async (t) => {
    await m.up(qi, sequelize.Sequelize, t);
    await m.up(qi, sequelize.Sequelize, t);
  });
  const cols = await qi.describeTable("FeatureFlags");
  for (const k of ["descriptionAr", "descriptionEn", "roles", "rolloutPercent"]) assert.ok(cols[k], k);
});

// ---- feature flags: evaluation -------------------------------------------------
test("rollout bucket is stable, in 0-99, and differs per flag", () => {
  const u = "6f1c2a52-8f4e-4f43-9f7e-1d2c3b4a5e60";
  const b = F.rolloutBucket(u, "alpha");
  for (let i = 0; i < 5; i++) assert.equal(F.rolloutBucket(u, "alpha"), b);
  assert.ok(Number.isInteger(b) && b >= 0 && b <= 99);
  // Pinned value: changing the hash would silently move every user between groups.
  assert.equal(F.rolloutBucket("user-1", "beta_flag"), F.rolloutBucket("user-1", "beta_flag"));
  assert.equal(F.rolloutBucket("user-1", "beta_flag"), 47);
  let differs = 0;
  for (let i = 0; i < 50; i++) if (F.rolloutBucket(`u${i}`, "alpha") !== F.rolloutBucket(`u${i}`, "other")) differs++;
  assert.ok(differs > 35, "buckets are independent between flags");
});

test("rollout percentage is evenly spread and only grows (no user flips off)", () => {
  const N = 20000;
  const users = Array.from({ length: N }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, role: "member" }));
  const on = (pct) => users.filter((u) => F.evaluateFlag({ key: "gamma", enabled: true, roles: "[]", rolloutPercent: pct }, u));
  for (const pct of [10, 25, 50, 90]) {
    const share = (on(pct).length / N) * 100;
    assert.ok(Math.abs(share - pct) < 1.5, `${pct}% -> ${share.toFixed(2)}%`);
  }
  assert.equal(on(0).length, 0);
  assert.equal(on(100).length, N);
  const at25 = new Set(on(25).map((u) => u.id));
  for (const u of on(50)) at25.delete(u.id);
  assert.equal(at25.size, 0, "everyone on at 25% is still on at 50%");
});

test("evaluateFlag: defaults, master switch, roles, guests", () => {
  const f = (o) => ({ key: "delta", enabled: true, roles: "[]", rolloutPercent: 100, ...o });
  const mem = { id: "u-1", role: "member" };
  const adm = { id: "u-2", role: "admin" };
  assert.equal(F.evaluateFlag(null, null), true, "a flag that does not exist is on");
  assert.equal(F.evaluateFlag(f({}), null), true, "no targeting: guests too (old behaviour)");
  assert.equal(F.evaluateFlag(f({ enabled: false }), adm), false);
  assert.equal(F.evaluateFlag(f({ enabled: false, roles: '["admin"]' }), adm), false, "switch beats roles");
  assert.equal(F.evaluateFlag(f({ roles: '["admin","super_admin"]' }), adm), true);
  assert.equal(F.evaluateFlag(f({ roles: '["admin","super_admin"]' }), mem), false);
  assert.equal(F.evaluateFlag(f({ roles: '["admin"]' }), null), false, "guest fails a role list");
  assert.equal(F.evaluateFlag(f({ rolloutPercent: 50 }), null), false, "guest fails a percentage");
  assert.equal(F.evaluateFlag(f({ roles: "not json" }), mem), true, "unreadable roles = untargeted");
  assert.equal(F.evaluateFlag(f({ roles: '["admin"]', rolloutPercent: 0 }), adm), false, "both must pass");
});

// ---- feature flags: API --------------------------------------------------------
const flagReq = (route, method, body, who = "adm") => req("/admin/feature-flags" + route, method, body, c[who]);

test("flag admin API: list shows builtIn, targeting and AR/EN descriptions", async () => {
  const r = await flagReq("", "GET");
  assert.equal(r.status, 200);
  const rooms = r.body.items.find((x) => x.key === "rooms_applications");
  assert.equal(rooms.builtIn, true);
  assert.deepEqual([rooms.roles, rooms.rolloutPercent], [[], 100]);
  assert.equal(rooms.descriptionEn, "Curated room applications", "old description shows as English");
  for (const who of ["mem", "mod"]) assert.equal((await flagReq("", "GET", null, who)).status, 403);
  assert.equal((await req("/admin/feature-flags")).status, 401);
});

test("create validates, rejects duplicates and audits", async () => {
  for (const key of ["", "A", "Bad Key", "1abc", "x", "a-b", "x".repeat(65)]) assert.equal((await flagReq("", "POST", { key })).body.error, "invalid_key", key);
  assert.equal((await flagReq("", "POST", { key: "new_one", roles: ["owner"] })).body.error, "invalid_roles");
  assert.equal((await flagReq("", "POST", { key: "new_one", rolloutPercent: 101 })).body.error, "invalid_percent");
  assert.equal((await flagReq("", "POST", { key: "new_one", rolloutPercent: 12.5 })).body.error, "invalid_percent");
  assert.equal((await flagReq("", "POST", { key: "new_one", rolloutPercent: "50" })).body.error, "invalid_percent");
  assert.equal((await flagReq("", "POST", { key: "new_one", enabled: "yes" })).body.error, "invalid_flag");
  assert.equal((await flagReq("", "POST", { key: "new_one", descriptionAr: "x".repeat(241) })).body.error, "invalid_description");
  assert.equal((await flagReq("", "POST", { key: "new_one" }, "mod")).status, 403);
  const r = await flagReq("", "POST", { key: "new_one", enabled: true, descriptionAr: "ميزة جديدة", descriptionEn: "A new one", roles: ["admin", "moderator"], rolloutPercent: 40 });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.item.roles, ["moderator", "admin"], "stored in role order");
  assert.equal(r.body.item.rolloutPercent, 40);
  assert.equal((await flagReq("", "POST", { key: "new_one" })).status, 409);
  const row = await AuditLog.findOne({ where: { action: "create_feature_flag" } });
  assert.equal(JSON.parse(row.details).after.rolloutPercent, 40);
});

test("update records before/after; the old toggle contract still works", async () => {
  let r = await flagReq("/new_one", "PUT", { enabled: true, rolloutPercent: 75, roles: [] });
  assert.equal(r.status, 200);
  assert.equal(r.body.item.rolloutPercent, 75);
  const row = (await AuditLog.findAll({ where: { action: "update_feature_flag" }, order: [["createdAt", "DESC"]] }))[0];
  const d = JSON.parse(row.details);
  assert.deepEqual(d.diff.rolloutPercent, { from: 40, to: 75 });
  assert.deepEqual(d.diff.roles, { from: ["moderator", "admin"], to: [] });
  assert.equal((await flagReq("/new_one", "PUT", { description: "x" })).body.error, "invalid_flag");
  assert.equal((await flagReq("/new_one", "PUT", { enabled: true, rolloutPercent: -1 })).body.error, "invalid_percent");
  // Old shape: { enabled, description } only; targeting stays as it was.
  r = await flagReq("/new_one", "PUT", { enabled: false, description: "Legacy text" });
  assert.deepEqual([r.status, r.body.enabled], [200, false]);
  assert.equal(r.body.item.rolloutPercent, 75);
  assert.equal(r.body.item.descriptionEn, "Legacy text");
  // Old shape also creates a missing flag, as before.
  assert.equal((await flagReq("/legacy_made", "PUT", { enabled: true, description: "d" })).status, 200);
  assert.ok(await FeatureFlag.findOne({ where: { key: "legacy_made" } }));
});

test("delete: custom flags go, built-in flags are protected, every delete is audited", async () => {
  for (const key of F.BUILTIN_FLAG_KEYS) {
    const r = await flagReq("/" + key, "DELETE");
    assert.deepEqual([r.status, r.body.error], [409, "flag_builtin"], key);
    assert.ok(await FeatureFlag.findOne({ where: { key } }), key + " still exists");
  }
  assert.equal((await flagReq("/new_one", "DELETE", null, "mod")).status, 403);
  assert.equal((await flagReq("/never_existed", "DELETE")).status, 404);
  assert.equal((await flagReq("/new_one", "DELETE")).status, 200);
  assert.equal(await FeatureFlag.findOne({ where: { key: "new_one" } }), null);
  const row = await AuditLog.findOne({ where: { action: "delete_feature_flag" } });
  assert.equal(JSON.parse(row.details).key, "new_one");
  assert.equal(await AuditLog.count({ where: { action: "delete_feature_flag" } }), 1, "refused deletes write nothing");
});

test("existing flag checks use targeting; untargeted flags behave exactly as before", async () => {
  const create = (body) => req("/saved-searches", "POST", { name: "s", query: "q", ...body }, c.mem);
  // Default (enabled, no targeting): the member gets past the flag gate.
  assert.notEqual((await create()).body.error, "feature_disabled");
  await flagReq("/saved_searches", "PUT", { enabled: true, rolloutPercent: 0 });
  assert.equal((await create()).body.error, "feature_disabled", "0% = nobody");
  await flagReq("/saved_searches", "PUT", { enabled: true, rolloutPercent: 100, roles: ["admin"] });
  assert.equal((await create()).body.error, "feature_disabled", "member is not in the role list");
  await flagReq("/saved_searches", "PUT", { enabled: true, roles: ["member"] });
  assert.notEqual((await create()).body.error, "feature_disabled", "member is in the role list");
  // The public config evaluates for the viewer.
  await flagReq("/saved_searches", "PUT", { enabled: true, roles: ["admin"] });
  assert.equal((await req("/platform-config")).body.flags.saved_searches, false, "guest");
  assert.equal((await req("/platform-config", "GET", null, c.mem)).body.flags.saved_searches, false, "member");
  assert.equal((await req("/platform-config", "GET", null, c.adm)).body.flags.saved_searches, true, "admin");
  await flagReq("/saved_searches", "PUT", { enabled: true, roles: [], rolloutPercent: 100 });
  assert.equal((await req("/platform-config")).body.flags.saved_searches, true, "back to everyone");
});

// ---- review fixes (round 1) ----------------------------------------------------
test("setting keys are own properties only (constructor, __proto__, toString are unknown)", async () => {
  for (const k of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
    assert.equal((await S.checkValue(k, "x")).error, "unknown_setting", k);
  }
  const r = await patch(JSON.parse('{"constructor": null}'));
  assert.deepEqual([r.status, r.body.error], [400, "unknown_setting"]);
  assert.equal((await patch(JSON.parse('{"__proto__": "x"}'))).status, 400);
  await SiteSetting.create({ key: "constructor", value: '"junk"' });
  const loaded = await S.loadSettings();
  assert.equal(Object.hasOwn(loaded, "constructor"), false, "stray row is ignored");
  await SiteSetting.destroy({ where: { key: "constructor" } });
});

test("audit keeps a sha256 of old and new long text, so an edit past char 120 shows", async () => {
  const head = "a".repeat(130);
  assert.equal((await patch({ legalTermsEn: head + "1" })).status, 200);
  assert.equal((await patch({ legalTermsEn: head + "2" })).status, 200);
  const rows = await AuditLog.findAll({ where: { action: "update_site_settings" } });
  const d = rows.map((r) => JSON.parse(r.details).diff?.legalTermsEn).find((x) => x?.from && x.to?.includes("(131 chars)") && x.fromSha && x.fromSha !== x.toSha);
  assert.equal(d.from, d.to.replace("2", "1"), "shortened text alone cannot tell them apart");
  const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
  assert.deepEqual([d.fromSha, d.toSha], [sha(head + "1"), sha(head + "2")]);
});

test("logo: png/jpeg/webp only, not attached to a post, uploaded by an admin or the saving admin", async () => {
  const mk = (UserId, mimeType) => MediaAsset.create({ UserId, storageKey: "k/l", url: "/uploads/l", mimeType, sizeBytes: 10 });
  const memPng = await mk(id.mem, "image/png");
  const supSvg = await mk(id.sup, "image/svg+xml");
  const supPdf = await mk(id.sup, "application/pdf");
  const admWebp = await mk(id.adm, "image/webp");
  const supJpeg = await mk(id.sup, "image/jpeg");
  assert.equal((await patch({ logoAssetId: memPng.id })).body.error, "invalid_logo", "member upload");
  assert.equal((await patch({ logoAssetId: supSvg.id })).body.error, "invalid_logo", "svg");
  assert.equal((await patch({ logoAssetId: supPdf.id })).body.error, "invalid_logo", "pdf");
  assert.equal((await patch({ logoAssetId: admWebp.id })).status, 200, "another admin's upload");
  assert.equal((await patch({ logoAssetId: supJpeg.id })).status, 200, "own upload");
  assert.equal(await S.assetExists(memPng.id, id.mem), true, "the uploader may use their own file");
  assert.equal(await S.assetExists(supJpeg.id, null), true, "uploader is a super admin");
  await patch({ logoAssetId: null });
});

test("the clean-up job protects the logo and community covers without models being passed", async () => {
  const logo = await MediaAsset.create({ UserId: id.sup, storageKey: "k/a", url: "/uploads/a.png", mimeType: "image/png", sizeBytes: 10 });
  const cover = await MediaAsset.create({ UserId: id.sup, storageKey: "k/b", url: "/uploads/b.png", mimeType: "image/png", sizeBytes: 10 });
  const stray = await MediaAsset.create({ UserId: id.sup, storageKey: "k/c", url: "/uploads/c.png", mimeType: "image/png", sizeBytes: 10 });
  assert.equal((await patch({ logoAssetId: logo.id })).status, 200);
  await sequelize.models.Community.create({ slug: "cover-hub", nameAr: "غلاف", nameEn: "Cover", coverAssetId: cover.id });
  const old = new Date(Date.now() - 3 * 86400_000);
  await sequelize.query('UPDATE "MediaAssets" SET "createdAt" = :d WHERE id IN (:ids)', { replacements: { d: old, ids: [logo.id, cover.id, stray.id] } });
  assert.deepEqual((await S.protectedAssetIds()).sort(), [logo.id, cover.id].sort());
  await runHousekeeping({
    Session: sequelize.models.Session,
    VerificationToken: sequelize.models.VerificationToken,
    OutboxMessage: sequelize.models.OutboxMessage,
    WebhookEvent: sequelize.models.WebhookEvent,
    Notification: sequelize.models.Notification,
    MediaAsset,
  });
  assert.ok(await MediaAsset.findByPk(logo.id), "logo kept");
  assert.ok(await MediaAsset.findByPk(cover.id), "cover kept");
  assert.equal(await MediaAsset.findByPk(stray.id), null, "unreferenced orphan removed");
  await patch({ logoAssetId: null });
});

test("a flag created without 'enabled' is OFF", async () => {
  const r = await flagReq("", "POST", { key: "off_by_default" });
  assert.equal(r.status, 201);
  assert.equal(r.body.item.enabled, false);
  assert.equal((await FeatureFlag.findOne({ where: { key: "off_by_default" } })).enabled, false);
  assert.equal((await req("/platform-config")).body.flags.off_by_default, false);
  await FeatureFlag.destroy({ where: { key: "off_by_default" } });
});

test("a legacy flag key that does not match the new pattern can still be toggled; new bad keys cannot be created", async () => {
  await FeatureFlag.create({ key: "Legacy-Flag", enabled: true, description: "old" });
  const r = await flagReq("/Legacy-Flag", "PUT", { enabled: false });
  assert.deepEqual([r.status, r.body.enabled], [200, false]);
  assert.equal((await FeatureFlag.findOne({ where: { key: "Legacy-Flag" } })).enabled, false);
  assert.equal((await flagReq("/Brand-New", "PUT", { enabled: true })).body.error, "invalid_key");
  assert.equal(await FeatureFlag.findOne({ where: { key: "Brand-New" } }), null);
  await FeatureFlag.destroy({ where: { key: "Legacy-Flag" } });
});

test("/platform-config is private, never cached and varies by cookie", async () => {
  for (const cookie of [undefined, c.mem]) {
    const r = await req("/platform-config", "GET", null, cookie);
    assert.match(r.headers.get("cache-control"), /private/);
    assert.match(r.headers.get("cache-control"), /no-store/);
    assert.match(r.headers.get("vary") || "", /cookie/i);
  }
  await FeatureFlag.update({ enabled: true, roles: JSON.stringify(["admin"]) }, { where: { key: "partnership_requests" } });
  assert.equal((await req("/platform-config", "GET", null, c.adm)).body.flags.partnership_requests, true, "optional auth fills req.user");
  assert.equal((await req("/platform-config", "GET", null, c.mem)).body.flags.partnership_requests, false);
  await FeatureFlag.update({ roles: "[]" }, { where: { key: "partnership_requests" } });
});

test("applySeo works on the REAL index.html (and dist/index.html when built)", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const files = [path.join(root, "index.html"), path.join(root, "dist", "index.html")].filter((f) => fs.existsSync(f));
  assert.ok(files.length >= 1);
  const v = { ...Object.fromEntries(S.SETTING_KEYS.map((k) => [k, null])), siteNameEn: "Site X", seoTitleEn: "Title X", seoDescriptionEn: "Desc X" };
  for (const f of files) {
    const html = fs.readFileSync(f, "utf8");
    const out = applySeo(html, S.publicView(v));
    for (const re of [/<title>Title X<\/title>/, /og:title" content="Title X"/, /name="description" content="Desc X"/, /og:description" content="Desc X"/, /og:site_name" content="Site X"/])
      assert.match(out, re, path.basename(path.dirname(f)) + ": " + re);
  }
});
