// Round 8, helper B: hashtags, suggestions and recent searches, link-preview
// safety, group-scoped moderators, checklist and prefs, trial, weekly digest,
// banner dismiss key (migration 0038).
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-p1-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Post, Report, Community, CommunityRole, FeatureFlag, Plan, Subscription, SiteSetting, UserPref, Membership, Reaction, Event } = await import("./db.js");
const { default: app } = await import("./index.js");
const { extractHashtags, hashtagParts, tagKey } = await import("../src/hashtags.js");
const lp = await import("./linkpreview.js");
const { buildDigest, sendWeeklyDigests } = await import("./digest.js");
const { config } = await import("./config.js");
const { bannerKey, invalidateSettingsCache } = await import("./site-settings.js");

let server, base, A, B;
const c = {};
const id = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body && method !== "GET" ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function signup(key, role) {
  const email = `${key}@p1.test`;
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
const post = (slug, body, cookie) => req("/posts", "POST", { community: slug, body }, cookie);
const setFlag = (key, enabled) => FeatureFlag.update({ enabled }, { where: { key } });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const k of ["ali", "bea", "cam", "dan"]) await signup(k);
  await signup("mod", "moderator");
  await signup("adm", "admin");
  await signup("sup", "super_admin");
  await User.update({ discoverable: true, emailVerified: true }, { where: {} });
  for (const slug of ["alpha-hub", "beta-hub"]) {
    const r = await req("/admin/communities", "POST", { slug, nameAr: "مجتمع " + slug, nameEn: "Community " + slug, accent: "#4c7295" }, c.adm);
    assert.equal(r.status, 201);
  }
  A = await Community.findOne({ where: { slug: "alpha-hub" } });
  B = await Community.findOne({ where: { slug: "beta-hub" } });
  for (const k of ["ali", "bea", "cam"]) {
    await req("/communities/alpha-hub/join", "POST", { acceptRules: true }, c[k]);
    await req("/communities/beta-hub/join", "POST", { acceptRules: true }, c[k]);
  }
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

// ------------------------------------------------------------------ hashtags
test("hashtag parsing: letters, Arabic, no digits-only, not inside words or URLs, folded and capped", () => {
  assert.deepEqual(extractHashtags("Hello #Launch and #خدمات_عملاء, #123 #a x#notatag http://a.b/#frag #Launch"), ["launch", "خدمات_عملاء"]);
  assert.deepEqual(extractHashtags("#إدارة"), ["اداره"]);
  assert.equal(tagKey("#Launch"), "launch");
  assert.equal(extractHashtags(Array.from({ length: 30 }, (_, i) => `#tag${i}x`).join(" ")).length, 10);
  const parts = hashtagParts("a #One b #two");
  assert.equal(parts.map((p) => p.text).join(""), "a #One b #two");
  assert.deepEqual(parts.filter((p) => p.tag).map((p) => p.tag), ["one", "two"]);
});

test("tags: indexed on create and edit, tag page, trending, hidden posts and private communities excluded", async () => {
  const p1 = await post("alpha-hub", "Our first #Launch post about #pricing here", c.ali);
  assert.equal(p1.status, 201);
  const p2 = await post("alpha-hub", "Another #launch update from the team", c.bea);
  const p3 = await post("beta-hub", "Third post about #launch in beta", c.cam);
  assert.equal(p3.status, 201);
  const page = await req("/tags/Launch");
  assert.equal(page.status, 200);
  assert.equal(page.body.tag, "launch");
  assert.equal(page.body.items.length, 3);
  const trend = await req("/tags/trending?days=7");
  assert.deepEqual(trend.body.items[0], { tag: "launch", posts: 3 });
  assert.ok(trend.body.items.some((t) => t.tag === "pricing" && t.posts === 1));
  // Edit: tag removed and another added.
  assert.equal((await req(`/posts/${p1.body.id}`, "PATCH", { body: "Edited, now about #roadmap only" }, c.ali)).status, 200);
  assert.equal((await req("/tags/pricing")).body.items.length, 0);
  assert.equal((await req("/tags/roadmap")).body.items.length, 1);
  assert.equal((await req("/tags/launch")).body.items.length, 2);
  // Hidden posts do not count.
  await Post.update({ status: "hidden" }, { where: { id: p2.body.id } });
  assert.equal((await req("/tags/launch")).body.items.length, 1);
  assert.deepEqual((await req("/tags/trending")).body.items.find((t) => t.tag === "launch"), { tag: "launch", posts: 1 });
  // A private community's tags are visible to its members only.
  await Community.update({ visibility: "private" }, { where: { id: B.id } });
  assert.equal((await req("/tags/launch")).body.items.length, 0);
  assert.equal((await req("/tags/launch", "GET", undefined, c.cam)).body.items.length, 1);
  assert.equal((await req("/tags/launch", "GET", undefined, c.dan)).body.items.length, 0);
  await Community.update({ visibility: "public" }, { where: { id: B.id } });
  assert.equal((await req("/tags/!!")).status, 400);
});

// ------------------------------------------------------ suggestions and recent
test("search suggestions: tags, members, events; short queries return nothing; private data never appears", async () => {
  assert.deepEqual((await req("/search/suggest?q=a")).body.items, []);
  const s = await req("/search/suggest?q=road");
  assert.ok(s.body.items.some((i) => i.type === "tag" && i.text === "#roadmap" && i.href === "/tags/roadmap"));
  const m = await req("/search/suggest?q=user%20ali");
  assert.ok(m.body.items.some((i) => i.type === "member" && i.href === "/members/ali"));
  assert.ok(!JSON.stringify(m.body).includes("@p1.test"));
  const t = await req("/search/suggest?q=%23road");
  assert.ok(t.body.items.every((i) => i.type === "tag"));
  await Event.create({ title: "Roadshow Cairo", startsAt: new Date(Date.now() + 3 * 86_400_000), capacity: 10, status: "published", CommunityId: A.id });
  assert.ok((await req("/search/suggest?q=roadsh")).body.items.some((i) => i.type === "event"));
});

test("recent searches: per member, deduplicated, capped at 10, deletable one or all", async () => {
  assert.equal((await req("/me/recent-searches")).status, 401);
  assert.equal((await req("/me/recent-searches", "POST", { q: "x" }, c.ali)).status, 400);
  for (let i = 0; i < 12; i++) await req("/me/recent-searches", "POST", { q: `query ${i}` }, c.ali);
  await req("/me/recent-searches", "POST", { q: "QUERY 5" }, c.ali); // same folded query: bumped, not duplicated
  const list = await req("/me/recent-searches", "GET", undefined, c.ali);
  assert.equal(list.body.items.length, 10);
  assert.equal(list.body.items[0].q, "QUERY 5");
  assert.equal(new Set(list.body.items.map((i) => i.q.toLowerCase())).size, 10);
  // Another member sees none of it and cannot delete it.
  assert.equal((await req("/me/recent-searches", "GET", undefined, c.bea)).body.items.length, 0);
  assert.equal((await req(`/me/recent-searches/${list.body.items[1].id}`, "DELETE", undefined, c.bea)).body.removed, 0);
  assert.equal((await req(`/me/recent-searches/${list.body.items[1].id}`, "DELETE", undefined, c.ali)).body.removed, 1);
  assert.equal((await req("/me/recent-searches", "GET", undefined, c.ali)).body.items.length, 9);
  assert.equal((await req("/me/recent-searches", "DELETE", undefined, c.ali)).body.removed, 9);
});

// -------------------------------------------------------------- link preview
test("link preview: address rules block private, loopback, link-local, metadata and mapped forms", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fc00::1", "fd12::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "64:ff9b::a00:1", "2002:7f00:1::", "not-an-ip"])
    assert.equal(lp.isBlockedIp(ip), true, ip);
  for (const ip of ["8.8.8.8", "93.184.216.34", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) assert.equal(lp.isBlockedIp(ip), false, ip);
});

test("link preview: URL shape rules", () => {
  assert.ok(lp.parseTarget("https://example.org/a?b=1#x"));
  for (const bad of ["ftp://example.org", "javascript:alert(1)", "https://u:p@example.org", "https://example.org:8080/", "file:///etc/passwd", "https://exa mple.org", "", "x".repeat(600)])
    assert.equal(lp.parseTarget(bad), null, bad);
});

const okHtml = (extra = "") => `<html><head><title>Hello &amp; welcome</title><meta property="og:description" content="A &lt;b&gt;nice&lt;/b&gt; page"><meta property="og:site_name" content="Ex">${extra}</head></html>`;
const fakeRes = (status, headers, body) => {
  const chunks = Array.isArray(body) ? body : [Buffer.from(body)];
  return Object.assign(chunks[Symbol.iterator] ? (async function* () { for (const x of chunks) yield x; })() : null, { statusCode: status, headers, resume() {}, destroy() {} });
};

test("link preview: DNS result must be public, redirects are re-checked, type and size are limited", async () => {
  const pub = async () => [{ address: "93.184.216.34", family: 4 }];
  const calls = [];
  const once = (map) => async (u, addr) => {
    calls.push(`${u.hostname}@${addr.address}`);
    return map[u.hostname]();
  };
  // Happy path, text only (tags and entities cleaned).
  let r = await lp.fetchPreview("https://a.example/", { lookup: pub, getOnce: once({ "a.example": () => fakeRes(200, { "content-type": "text/html; charset=utf-8" }, okHtml()) }) });
  assert.deepEqual({ ok: r.ok, title: r.title, description: r.description, siteName: r.siteName }, { ok: true, title: "Hello & welcome", description: "A nice page", siteName: "Ex" });
  assert.deepEqual(calls, ["a.example@93.184.216.34"]); // connected to the checked address
  // Host that resolves to a private address, or to a mix: never requested.
  calls.length = 0;
  for (const addrs of [[{ address: "10.0.0.5", family: 4 }], [{ address: "93.184.216.34", family: 4 }, { address: "169.254.169.254", family: 4 }], [{ address: "::1", family: 6 }]]) {
    r = await lp.fetchPreview("https://evil.example/", { lookup: async () => addrs, getOnce: once({}) });
    assert.equal(r.ok, false);
  }
  assert.deepEqual(calls, []);
  // IP literal in the URL.
  assert.equal((await lp.fetchPreview("http://127.0.0.1/", { lookup: pub, getOnce: once({}) })).ok, false);
  assert.equal((await lp.fetchPreview("http://[::1]/", { lookup: pub, getOnce: once({}) })).ok, false);
  // Redirect to a private host (resolved by lookup) is refused; a redirect to a public one is followed.
  const lookup = async (h) => (h === "internal.example" ? [{ address: "192.168.0.9", family: 4 }] : [{ address: "93.184.216.34", family: 4 }]);
  r = await lp.fetchPreview("https://a.example/", { lookup, getOnce: once({ "a.example": () => fakeRes(302, { location: "http://internal.example/admin" }, ""), "internal.example": () => assert.fail("must not connect") }) });
  assert.equal(r.ok, false);
  r = await lp.fetchPreview("https://a.example/", { lookup, getOnce: once({ "a.example": () => fakeRes(301, { location: "https://b.example/x" }, ""), "b.example": () => fakeRes(200, { "content-type": "text/html" }, okHtml()) }) });
  assert.equal(r.ok, true);
  assert.equal(r.url, "https://b.example/x");
  // Redirect to a non-http scheme, to a port, and a redirect loop.
  for (const location of ["file:///etc/passwd", "http://b.example:22/"]) {
    r = await lp.fetchPreview("https://a.example/", { lookup, getOnce: once({ "a.example": () => fakeRes(302, { location }, "") }) });
    assert.equal(r.ok, false, location);
  }
  r = await lp.fetchPreview("https://a.example/", { lookup, getOnce: once({ "a.example": () => fakeRes(302, { location: "https://a.example/" }, "") }) });
  assert.equal(r.ok, false);
  // Wrong content type and bad status.
  r = await lp.fetchPreview("https://a.example/", { lookup, getOnce: once({ "a.example": () => fakeRes(200, { "content-type": "application/pdf" }, "x") }) });
  assert.equal(r.ok, false);
  r = await lp.fetchPreview("https://a.example/", { lookup, getOnce: once({ "a.example": () => fakeRes(500, { "content-type": "text/html" }, okHtml()) }) });
  assert.equal(r.ok, false);
  // Size cap: only the first 256 KB are read, so a title after it is never seen.
  const big = Buffer.alloc(lp.MAX_BYTES + 10, "a");
  r = await lp.fetchPreview("https://a.example/", { lookup, getOnce: once({ "a.example": () => fakeRes(200, { "content-type": "text/html" }, [big, Buffer.from("<title>late</title>")]) }) });
  assert.equal(r.ok, false);
});

test("link preview route: needs sign-in, flag OFF by default, rejects bad URLs, never fetches a private address", async () => {
  assert.equal((await req("/link-preview?url=https://example.org/")).status, 401);
  assert.equal((await FeatureFlag.findOne({ where: { key: "linkpreview.enabled" } })).enabled, false);
  assert.equal((await req("/link-preview?url=https://example.org/", "GET", undefined, c.ali)).body.error, "feature_disabled");
  await setFlag("linkpreview.enabled", true);
  try {
    assert.equal((await req("/link-preview?url=javascript:alert(1)", "GET", undefined, c.ali)).status, 400);
    const r = await req("/link-preview?url=http://169.254.169.254/latest/meta-data/", "GET", undefined, c.ali);
    assert.equal(r.status, 200);
    assert.equal(r.body.preview, null);
    const again = await req("/link-preview?url=http://169.254.169.254/latest/meta-data/", "GET", undefined, c.ali); // served from the cache
    assert.equal(again.body.preview, null);
  } finally {
    await setFlag("linkpreview.enabled", false);
  }
});

// ----------------------------------------------------- group-scoped moderators
test("group moderators: a moderator of A works A's reports and posts, never B's", async () => {
  await CommunityRole.create({ communityId: A.id, userId: id.cam, role: "moderator" });
  const pa = await Post.create({ body: "post in alpha", UserId: id.ali, CommunityId: A.id });
  const pb = await Post.create({ body: "post in beta", UserId: id.ali, CommunityId: B.id });
  const ra = await Report.create({ PostId: pa.id, UserId: id.bea, reason: "spam" });
  const rb = await Report.create({ PostId: pb.id, UserId: id.bea, reason: "spam" });
  // Who moderates what.
  assert.deepEqual((await req("/me/mod-communities", "GET", undefined, c.cam)).body.items.map((x) => x.slug), ["alpha-hub"]);
  assert.deepEqual((await req("/me/mod-communities", "GET", undefined, c.ali)).body.items, []);
  // The queue shows only A's reports, without the reporter.
  const q = await req("/communities/alpha-hub/mod/reports", "GET", undefined, c.cam);
  assert.equal(q.status, 200);
  assert.deepEqual(q.body.items.map((x) => x.id), [ra.id]);
  assert.equal(JSON.stringify(q.body).includes(id.bea), false);
  // B's URL is closed to cam.
  assert.equal((await req("/communities/beta-hub/mod/reports", "GET", undefined, c.cam)).status, 403);
  assert.equal((await req(`/communities/beta-hub/mod/reports/${rb.id}`, "PATCH", { status: "resolved" }, c.cam)).status, 403);
  assert.equal((await req(`/communities/beta-hub/mod/posts/${pb.id}`, "POST", { action: "hide" }, c.cam)).status, 403);
  // B's ids under A's URL look missing.
  assert.equal((await req(`/communities/alpha-hub/mod/reports/${rb.id}`, "PATCH", { status: "resolved" }, c.cam)).status, 404);
  assert.equal((await req(`/communities/alpha-hub/mod/posts/${pb.id}`, "POST", { action: "hide" }, c.cam)).status, 404);
  assert.equal((await Report.findByPk(rb.id)).status, "open");
  assert.equal((await Post.findByPk(pb.id)).status, "published");
  // Members without a role, and anonymous callers, get nothing.
  assert.equal((await req("/communities/alpha-hub/mod/reports", "GET", undefined, c.bea)).status, 403);
  assert.equal((await req("/communities/alpha-hub/mod/reports")).status, 401);
  // In A: hide, restore, resolve.
  assert.equal((await req(`/communities/alpha-hub/mod/posts/${pa.id}`, "POST", { action: "hide" }, c.cam)).body.status, "hidden");
  assert.equal((await req(`/communities/alpha-hub/mod/posts/${pa.id}`, "POST", { action: "hide" }, c.cam)).status, 409);
  assert.equal((await req(`/communities/alpha-hub/mod/posts/${pa.id}`, "POST", { action: "restore" }, c.cam)).body.status, "published");
  assert.equal((await req(`/communities/alpha-hub/mod/reports/${ra.id}`, "PATCH", { status: "resolved" }, c.cam)).status, 200);
  assert.equal((await req(`/communities/alpha-hub/mod/reports/${ra.id}`, "PATCH", { status: "bogus" }, c.cam)).status, 400);
  assert.equal((await Report.findByPk(ra.id)).status, "resolved");
  // Site moderators pass everywhere; a revoked role closes the door.
  assert.equal((await req("/communities/beta-hub/mod/reports", "GET", undefined, c.mod)).status, 200);
  await CommunityRole.destroy({ where: { communityId: A.id, userId: id.cam } });
  assert.equal((await req("/communities/alpha-hub/mod/reports", "GET", undefined, c.cam)).status, 403);
});

// ------------------------------------------------- prefs, checklist, banner key
test("onboarding checklist: three steps follow real data, dismissible per member", async () => {
  const fresh = await req("/me/checklist", "GET", undefined, c.dan);
  assert.deepEqual(fresh.body.items.map((i) => [i.key, i.done]), [["photo", false], ["community", false], ["post", false]]);
  assert.equal(fresh.body.dismissed, false);
  await req("/communities/alpha-hub/join", "POST", { acceptRules: true }, c.dan);
  await User.update({ avatarUrl: "/uploads/x.png" }, { where: { id: id.dan } });
  await Post.create({ body: "my first post", UserId: id.dan, CommunityId: A.id });
  const done = await req("/me/checklist", "GET", undefined, c.dan);
  assert.equal(done.body.complete, true);
  assert.equal((await req("/me/checklist")).status, 401);
  assert.equal((await req("/me/prefs", "PUT", { checklistDismissed: true }, c.dan)).body.checklistDismissed, true);
  assert.equal((await req("/me/checklist", "GET", undefined, c.dan)).body.dismissed, true);
  assert.equal((await req("/me/checklist", "GET", undefined, c.ali)).body.dismissed, false);
  assert.equal((await req("/me/prefs", "PUT", { checklistDismissed: "yes" }, c.dan)).status, 400);
  assert.equal((await req("/me/prefs", "PUT", {}, c.dan)).status, 400);
});

test("site banner: key changes with the notice, dismissal is stored per member", async () => {
  const v = { bannerTextAr: "a", bannerTextEn: "b", bannerLink: "/x", bannerLevel: "info" };
  assert.match(bannerKey(v), /^[0-9a-f]{16}$/);
  assert.notEqual(bannerKey(v), bannerKey({ ...v, bannerTextEn: "c" }));
  const adminPatch = await req("/admin/settings", "PATCH", { bannerTextEn: "Maintenance tonight", bannerActive: true, bannerEnd: new Date(Date.now() + 86_400_000).toISOString() }, c.sup);
  assert.ok(adminPatch.status < 300, JSON.stringify(adminPatch.body));
  invalidateSettingsCache();
  const pub = await req("/site-settings");
  const key = pub.body.banner?.key;
  assert.match(key, /^[0-9a-f]{16}$/);
  assert.equal((await req("/me/prefs", "PUT", { bannerDismissedKey: key }, c.ali)).body.bannerDismissedKey, key);
  assert.equal((await req("/me/prefs", "GET", undefined, c.bea)).body.bannerDismissedKey, null);
  assert.equal((await req("/me/prefs", "PUT", { bannerDismissedKey: "../../x" }, c.ali)).status, 400);
  assert.equal((await req("/me/prefs", "PUT", { bannerDismissedKey: null }, c.ali)).body.bannerDismissedKey, null);
  await req("/admin/settings", "PATCH", { bannerActive: false }, c.sup);
  invalidateSettingsCache();
});

// --------------------------------------------------------------------- trial
test("trial: OFF by default, priced plans only, once per member, no payment rows, days from settings", async () => {
  const [free] = await Plan.findOrCreate({ where: { code: "free" }, defaults: { code: "free", nameAr: "مجاني", nameEn: "Free", monthlyEgp: 0, yearlyEgp: 0 } });
  const priced = await Plan.create({ code: "pro-trial", nameAr: "احترافي", nameEn: "Pro", monthlyEgp: 100, yearlyEgp: 1000 });
  const unpriced = await Plan.create({ code: "gold-unpriced", nameAr: "ذهبي", nameEn: "Gold", monthlyEgp: 0, yearlyEgp: 0 });
  assert.equal((await req("/subscriptions/trial", "POST", { planCode: priced.code }, c.ali)).body.error, "feature_disabled");
  assert.equal((await req("/plans/trial", "GET", undefined, c.ali)).body.enabled, false);
  await setFlag("plans.trial", true);
  try {
    const info = await req("/plans/trial", "GET", undefined, c.ali);
    assert.equal(info.body.enabled, true);
    assert.equal(info.body.days, 7);
    assert.ok(info.body.plans.some((p) => p.code === priced.code));
    assert.ok(!info.body.plans.some((p) => p.code === unpriced.code || p.code === free.code), "unpriced and free plans are not offered");
    assert.equal((await req("/subscriptions/trial", "POST", { planCode: unpriced.code }, c.ali)).body.error, "price_not_set");
    assert.equal((await req("/subscriptions/trial", "POST", { planCode: "free" }, c.ali)).body.error, "invalid_plan");
    assert.equal((await req("/subscriptions/trial", "POST", { planCode: "nope" }, c.ali)).status, 400);
    assert.equal((await req("/subscriptions/trial", "POST", { planCode: priced.code })).status, 401);
    await SiteSetting.create({ key: "trialDays", value: "3" });
    const r = await req("/subscriptions/trial", "POST", { planCode: priced.code }, c.ali);
    assert.equal(r.status, 201);
    const days = (new Date(r.body.endsAt) - Date.now()) / 86_400_000;
    assert.ok(days > 2.9 && days <= 3.01, String(days));
    const sub = await Subscription.findByPk(r.body.subscriptionId);
    assert.deepEqual([sub.status, sub.provider, sub.amountEgp], ["active", "trial", 0]);
    assert.equal((await req("/subscriptions/trial", "POST", { planCode: priced.code }, c.ali)).body.error, "trial_used");
    assert.equal((await req("/plans/trial", "GET", undefined, c.ali)).body.used, true);
    // A member who already pays cannot start one.
    await Subscription.create({ UserId: id.bea, PlanId: priced.id, billingCycle: "monthly", status: "active", amountEgp: 100, provider: "mpgs", startsAt: new Date(), endsAt: new Date(Date.now() + 86_400_000) });
    assert.equal((await req("/subscriptions/trial", "POST", { planCode: priced.code }, c.bea)).body.error, "already_subscribed");
  } finally {
    await setFlag("plans.trial", false);
    await SiteSetting.destroy({ where: { key: "trialDays" } });
  }
  assert.equal((await req("/admin/settings", "PATCH", { trialDays: 99 }, c.sup)).status, 400);
});

// -------------------------------------------------------------------- digest
test("weekly digest: content from the member's communities, preview in admin, sends only with both switches, opt-out respected", async () => {
  // Content: dan joined A; ali's older posts there are visible to dan, dan's own are not.
  const pa = await Post.create({ body: "Popular post for the digest", UserId: id.ali, CommunityId: A.id });
  await Reaction.create({ UserId: id.bea, PostId: pa.id });
  await Post.create({ body: "Quiet post", UserId: id.ali, CommunityId: A.id });
  await Post.create({ body: "Hidden post", UserId: id.ali, CommunityId: A.id, status: "hidden" });
  const d = await buildDigest({ Membership, Post, Reaction, Event }, { id: id.dan });
  assert.equal(d.empty, false);
  assert.equal(d.items.find((i) => i.kind === "post").text, "Popular post for the digest");
  assert.ok(!d.items.some((i) => i.text === "Hidden post" || i.text === "my first post"));
  assert.ok(d.items.some((i) => i.kind === "event" && i.text === "Roadshow Cairo"));
  // Admin preview: admin only, no email address, nothing is sent.
  assert.equal((await req("/admin/digest/preview", "GET", undefined, c.ali)).status, 403);
  const pv = await req(`/admin/digest/preview?userId=${id.dan}`, "GET", undefined, c.adm);
  assert.equal(pv.status, 200);
  assert.equal(pv.body.sent, false);
  assert.ok(pv.body.items.length >= 2);
  assert.ok(!JSON.stringify(pv.body).includes("@p1.test"));
  assert.equal((await req("/admin/digest/preview?userId=zzz", "GET", undefined, c.adm)).status, 400);
  const st = await req("/admin/digest", "GET", undefined, c.adm);
  assert.deepEqual([st.body.flagOn, st.body.emailEnabled, st.body.willSend], [false, false, false]);
  // Sending: nothing unless BOTH the flag and BROADCAST_EMAIL_ENABLED are on.
  const sent = [];
  const deps = { FeatureFlag, User, UserPref, Membership, Post, Reaction, Event, config, enqueueEmail: async (to, tpl, args) => sent.push({ to, tpl, args }) };
  assert.equal((await sendWeeklyDigests(deps)).skipped, true);
  await setFlag("digest.weekly", true);
  const was = config.broadcast.emailEnabled;
  try {
    assert.equal((await sendWeeklyDigests(deps)).skipped, true, "flag alone is not enough");
    config.broadcast.emailEnabled = true;
    await UserPref.create({ UserId: id.dan, key: "digest.optout", value: "1" });
    const out = await sendWeeklyDigests(deps);
    assert.equal(out.skipped, false);
    assert.ok(sent.length >= 1);
    assert.ok(sent.every((m) => m.tpl === "weeklyDigest" && !m.to.startsWith("dan@")), "opted-out member gets nothing");
    // A second run in the same week sends nothing new.
    const before = sent.length;
    await sendWeeklyDigests(deps);
    assert.equal(sent.length, before);
  } finally {
    config.broadcast.emailEnabled = was;
    await setFlag("digest.weekly", false);
  }
  assert.equal((await req("/me/prefs", "PUT", { digestOptOut: false }, c.dan)).body.digestOptOut, false);
  const { templates } = await import("./email.js");
  const mail = templates.weeklyDigest({ name: "<b>x</b>", items: [{ text: "<script>1</script>", href: "/posts/1" }] });
  assert.ok(!mail.html.includes("<script>") && !mail.html.includes("<b>x"));
});
