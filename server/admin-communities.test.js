// Admin communities, per-community roles, global content queue and content
// rules (spec section 7, items 7 and 8; migration 0020).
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-admcomm-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, AuditLog, Post, Comment, Community, CommunityRole, ContentRule, MediaAsset } = await import("./db.js");
const { default: app } = await import("./index.js");
const { matchRules, normalizeDomain, BULK_MAX } = await import("./routes/admin-communities.js");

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
  const email = `${key}@admcomm.test`;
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
const mkPost = (community, user, body = "hello world post", status = "published") =>
  Post.create({ body, UserId: id[user], CommunityId: community.id, status });
const mkComment = (post, user, body = "a comment here") => Comment.create({ body, PostId: post.id, UserId: id[user] });
const newCommunity = (slug) =>
  req("/admin/communities", "POST", { slug, nameAr: "مجتمع " + slug, nameEn: "Community " + slug, accent: "#4c7295" }, c.adm);

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const k of ["ali", "bea", "cam"]) await signup(k);
  await signup("mod", "moderator");
  await signup("adm", "admin");
  A = (await newCommunity("alpha-hub")).body.item;
  B = (await newCommunity("beta-hub")).body.item;
  A = await Community.findByPk(A.id);
  B = await Community.findByPk(B.id);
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

// ---------------------------------------------------------------- permissions
test("admin routes: signed-out 401, members 403, moderators cannot manage communities or rules", async () => {
  const routes = [
    ["GET", "/admin/communities"],
    ["POST", "/admin/communities"],
    ["GET", `/admin/communities/${A.id}/roles`],
    ["GET", "/admin/content-rules"],
    ["POST", "/admin/content-rules"],
    ["POST", "/admin/content-rules/test"],
    ["GET", "/admin/content"],
    ["POST", "/admin/content/bulk"],
  ];
  for (const [m, r] of routes) {
    assert.equal((await req(r, m, {})).status, 401, `${m} ${r} anon`);
    assert.equal((await req(r, m, {}, c.ali)).status, 403, `${m} ${r} member`);
  }
  for (const [m, r] of routes.filter(([, p]) => !p.startsWith("/admin/content") || p.includes("rules"))) {
    assert.equal((await req(r, m, {}, c.mod)).status, 403, `${m} ${r} moderator`);
  }
  assert.equal((await req("/admin/content", "GET", undefined, c.mod)).status, 200);
});

// ------------------------------------------------------------- communities
test("create: validation, unique slug, palette, cover reference, audit with before/after, IP and request id", async () => {
  const ok = await req(
    "/admin/communities",
    "POST",
    { slug: "gamma-hub", nameAr: "جاما", nameEn: "Gamma", descriptionEn: "d", rulesAr: "قواعد", rulesEn: "Rules", accent: "#d65b39", visibility: "private" },
    c.adm,
  );
  assert.equal(ok.status, 201);
  assert.equal(ok.body.item.visibility, "private");
  assert.equal((await newCommunity("gamma-hub")).status, 409);
  const bad = (patch) => req("/admin/communities", "POST", { slug: "x-hub", nameAr: "اسم", nameEn: "Name", ...patch }, c.adm);
  assert.equal((await bad({ slug: "Bad Slug!" })).body.error, "invalid_slug");
  assert.equal((await bad({ accent: "#123456" })).body.error, "invalid_color");
  assert.equal((await bad({ nameEn: "" })).body.error, "invalid_name");
  assert.equal((await bad({ visibility: "secret" })).body.error, "invalid_visibility");
  assert.equal((await bad({ coverAssetId: "11111111-1111-4111-8111-111111111111" })).body.error, "invalid_cover");
  const asset = await MediaAsset.create({ UserId: id.adm, storageKey: "k/cover.png", url: "/uploads/cover.png", mimeType: "image/png", sizeBytes: 10 });
  const withCover = await req("/admin/communities", "POST", { slug: "cover-hub", nameAr: "غلاف", nameEn: "Cover", coverAssetId: asset.id }, c.adm);
  assert.equal(withCover.status, 201);
  assert.equal(withCover.body.item.coverAssetId, asset.id);

  const row = await AuditLog.findOne({ where: { action: "create_community", subjectId: ok.body.item.id } });
  const d = JSON.parse(row.details);
  assert.equal(d.before, null);
  assert.equal(d.after.slug, "gamma-hub");
  assert.ok(d.ip && d.requestId, "ip and request id are recorded");
});

test("edit: partial update, slug is fixed, before/after audited", async () => {
  const r = await req(`/admin/communities/${A.id}`, "PATCH", { nameEn: "Alpha Renamed", rulesEn: "Be kind" }, c.adm);
  assert.equal(r.status, 200);
  assert.equal(r.body.item.nameEn, "Alpha Renamed");
  assert.equal(r.body.item.nameAr, A.nameAr);
  assert.equal((await req(`/admin/communities/${A.id}`, "PATCH", { slug: "other" }, c.adm)).body.error, "slug_immutable");
  const d = JSON.parse((await AuditLog.findOne({ where: { action: "update_community", subjectId: A.id } })).details);
  assert.equal(d.before.nameEn, "Community alpha-hub");
  assert.equal(d.after.nameEn, "Alpha Renamed");
  assert.equal((await req("/admin/communities/not-an-id", "PATCH", {}, c.adm)).status, 404);
});

test("archive: hidden from public lists and feeds, data kept, join and posting blocked, restore works", async () => {
  const gone = (await newCommunity("arch-hub")).body.item;
  await req("/communities/arch-hub/join", "POST", { acceptRules: true }, c.ali);
  const arch = await Community.findByPk(gone.id);
  const p = await mkPost(arch, "ali", "post inside archived hub");
  const cm = await mkComment(p, "bea");
  assert.ok((await req("/communities", "GET")).body.items.some((x) => x.slug === "arch-hub"));
  const r = await req(`/admin/communities/${gone.id}/archive`, "POST", {}, c.adm);
  assert.equal(r.status, 200);
  assert.ok(r.body.item.archivedAt);
  assert.equal((await req(`/admin/communities/${gone.id}/archive`, "POST", {}, c.adm)).status, 409);
  assert.ok(!(await req("/communities", "GET")).body.items.some((x) => x.slug === "arch-hub"));
  assert.equal((await req("/communities/arch-hub", "GET")).status, 404);
  assert.equal((await req("/posts?community=arch-hub", "GET")).body.items.length, 0);
  assert.ok(!(await req("/posts", "GET")).body.items.some((x) => x.id === p.id));
  assert.equal((await req("/communities/arch-hub/join", "POST", {}, c.cam)).status, 409);
  assert.equal((await req("/posts", "POST", { community: "arch-hub", body: "new post here" }, c.ali)).status, 409);
  // Data is kept, and the admin list still shows it.
  assert.ok(await Post.findByPk(p.id));
  assert.ok(await Comment.findByPk(cm.id));
  assert.equal(await sequelize.models.Membership.count({ where: { CommunityId: gone.id } }), 1);
  assert.ok((await req("/admin/communities", "GET", undefined, c.adm)).body.items.some((x) => x.slug === "arch-hub" && x.archivedAt));
  const back = await req(`/admin/communities/${gone.id}/unarchive`, "POST", {}, c.adm);
  assert.equal(back.body.item.archivedAt, null);
  assert.ok((await req("/communities", "GET")).body.items.some((x) => x.slug === "arch-hub"));
  assert.ok((await req("/posts", "GET")).body.items.some((x) => x.id === p.id));
  assert.equal((await req(`/admin/communities/${gone.id}/unarchive`, "POST", {}, c.adm)).status, 409);
});

test("private communities are not listed to non-members", async () => {
  const slug = "gamma-hub";
  assert.ok(!(await req("/communities", "GET")).body.items.some((x) => x.slug === slug));
  await req(`/communities/${slug}/join`, "POST", { acceptRules: true }, c.ali);
  assert.ok((await req("/communities", "GET", undefined, c.ali)).body.items.some((x) => x.slug === slug));
});

// ------------------------------------------------------------------- roles
test("community roles: grant, unique per community+user, scoped moderation, revoke", async () => {
  const g = await req(`/admin/communities/${A.id}/roles`, "POST", { userId: id.cam, role: "moderator" }, c.adm);
  assert.equal(g.status, 201);
  assert.equal((await req(`/admin/communities/${A.id}/roles`, "POST", { userId: id.cam, role: "boss" }, c.adm)).body.error, "invalid_role");
  assert.equal((await req(`/admin/communities/${A.id}/roles`, "POST", { userId: "nope", role: "owner" }, c.adm)).status, 400);
  // Same pair again changes the role, never adds a second row.
  await req(`/admin/communities/${A.id}/roles`, "POST", { userId: id.cam, role: "owner" }, c.adm);
  await req(`/admin/communities/${A.id}/roles`, "POST", { userId: id.cam, role: "moderator" }, c.adm);
  assert.equal(await CommunityRole.count({ where: { communityId: A.id, userId: id.cam } }), 1);
  const list = await req(`/admin/communities/${A.id}/roles`, "GET", undefined, c.adm);
  assert.equal(list.body.items.length, 1);
  assert.equal(list.body.items[0].user.username, "cam");
  assert.equal(list.body.items[0].user.email, undefined);

  const pa = await mkPost(A, "ali");
  const pb = await mkPost(B, "ali");
  const ca = await mkComment(pa, "bea");
  const cb = await mkComment(pb, "bea");
  // cam moderates A only.
  assert.equal((await req(`/posts/${pb.id}`, "DELETE", undefined, c.cam)).status, 403);
  assert.equal((await req(`/posts/${pb.id}/comments/${cb.id}`, "DELETE", undefined, c.cam)).status, 403);
  assert.equal((await Post.findByPk(pb.id)).status, "published");
  assert.ok(await Comment.findByPk(cb.id));
  assert.equal((await req(`/posts/${pa.id}/comments/${ca.id}`, "DELETE", undefined, c.cam)).status, 200);
  assert.equal((await Comment.findByPk(ca.id)).status, "deleted"); // soft delete: replies keep their place (migration 0030)
  assert.equal((await req(`/posts/${pa.id}`, "DELETE", undefined, c.cam)).status, 200);
  assert.equal((await Post.findByPk(pa.id)).status, "hidden");
  // A plain member with no role still cannot.
  const pa2 = await mkPost(A, "ali");
  assert.equal((await req(`/posts/${pa2.id}`, "DELETE", undefined, c.bea)).status, 403);
  // Site-wide staff still can, in any community.
  assert.equal((await req(`/posts/${pb.id}`, "DELETE", undefined, c.mod)).status, 200);
  const pb2 = await mkPost(B, "ali");
  assert.equal((await req(`/posts/${pb2.id}`, "DELETE", undefined, c.adm)).status, 200);
  // A moderator of A cannot grant roles; revoke removes the power.
  assert.equal((await req(`/admin/communities/${A.id}/roles`, "POST", { userId: id.bea, role: "moderator" }, c.cam)).status, 403);
  assert.equal((await req(`/admin/communities/${A.id}/roles/${id.cam}`, "DELETE", undefined, c.adm)).status, 200);
  assert.equal((await req(`/posts/${pa2.id}`, "DELETE", undefined, c.cam)).status, 403);
  const revoke = JSON.parse((await AuditLog.findOne({ where: { action: "revoke_community_role", subjectId: A.id } })).details);
  assert.equal(revoke.before.userId, id.cam);
  assert.ok(revoke.ip && revoke.requestId);
});

test("community owner manages roles of their own community only", async () => {
  await req(`/admin/communities/${A.id}/roles`, "POST", { userId: id.cam, role: "owner" }, c.adm);
  assert.equal((await req(`/admin/communities/${A.id}/roles`, "POST", { userId: id.bea, role: "moderator" }, c.cam)).status, 201);
  assert.equal((await req(`/admin/communities/${B.id}/roles`, "POST", { userId: id.bea, role: "moderator" }, c.cam)).status, 403);
  assert.equal((await req(`/admin/communities/${B.id}/roles`, "GET", undefined, c.cam)).status, 403);
  // The only owner cannot be removed by an owner (a site admin can).
  assert.equal((await req(`/admin/communities/${A.id}/roles/${id.cam}`, "DELETE", undefined, c.cam)).status, 409);
  // bea (moderator of A) is scoped to A as well.
  const pb = await mkPost(B, "ali");
  assert.equal((await req(`/posts/${pb.id}`, "DELETE", undefined, c.bea)).status, 403);
  await CommunityRole.destroy({ where: { communityId: A.id } });
});

// ----------------------------------------------------------- content queue
test("content queue: filters, pagination, comments, PII-safe", async () => {
  const k = await Community.create({ slug: "queue-hub", nameAr: "طابور", nameEn: "Queue" });
  const p1 = await mkPost(k, "ali", "needle in a post");
  const p2 = await mkPost(k, "bea", "another post", "hidden");
  const cm = await mkComment(p1, "cam", "needle in a comment");
  await sequelize.models.Report.create({ UserId: id.bea, PostId: p1.id, reason: "spam" });
  const get = (qs) => req("/admin/content?" + qs, "GET", undefined, c.mod);

  const all = await get("community=queue-hub");
  assert.equal(all.status, 200);
  assert.equal(all.body.total, 3);
  assert.deepEqual(new Set(all.body.items.map((x) => x.type)), new Set(["post", "comment"]));
  const text = JSON.stringify(all.body);
  assert.ok(!text.includes("@admcomm.test"), "no email in the queue");
  assert.ok(!text.includes("passwordHash"));
  assert.equal((await get("community=queue-hub&type=comment")).body.items[0].id, cm.id);
  assert.equal((await get("community=queue-hub&type=post&status=hidden")).body.items[0].id, p2.id);
  assert.equal((await get("community=queue-hub&q=needle")).body.total, 2);
  assert.equal((await get("community=queue-hub&author=bea")).body.items.length, 1);
  assert.equal((await get(`community=queue-hub&author=${id.cam}`)).body.items[0].id, cm.id);
  const rep = await get("community=queue-hub&reported=true");
  assert.deepEqual(rep.body.items.map((x) => x.id), [p1.id]);
  assert.equal(rep.body.items[0].reported, true);
  assert.equal((await get("community=queue-hub&from=2999-01-01")).body.total, 0);
  assert.equal((await get("community=queue-hub&from=2000-01-01&to=2999-01-01")).body.total, 3);
  const page1 = await get("community=queue-hub&pageSize=2&page=1");
  const page2 = await get("community=queue-hub&pageSize=2&page=2");
  assert.equal(page1.body.items.length, 2);
  assert.equal(page2.body.items.length, 1);
  assert.equal(new Set([...page1.body.items, ...page2.body.items].map((x) => x.id)).size, 3);
  assert.equal((await get("type=video")).status, 400);
  assert.equal((await get("status=nope")).status, 400);
  assert.equal((await get("from=garbage")).status, 400);
  assert.equal((await get("pageSize=999")).body.pageSize, 50);
  assert.equal((await get("community=missing-hub")).body.total, 0);
  assert.equal((await get("q=%00%ff%25_!")).status, 200, "control characters and LIKE wildcards in q are safe");
});

// -------------------------------------------------------------------- bulk
test("bulk: cap of 50, hide/unhide/delete, partial failure, per-item audit", async () => {
  const k = await Community.create({ slug: "bulk-hub", nameAr: "جملة", nameEn: "Bulk" });
  const bulk = (body, who = "mod") => req("/admin/content/bulk", "POST", body, c[who]);
  const items = (rows, type = "post") => rows.map((r) => ({ type, id: r.id }));
  const many = [];
  for (let i = 0; i < BULK_MAX + 1; i++) many.push({ type: "post", id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}` });
  assert.equal((await bulk({ action: "hide", items: many })).body.error, "batch_too_large");
  assert.equal((await bulk({ action: "hide", items: many.slice(0, BULK_MAX) })).status, 200);
  assert.equal((await bulk({ action: "explode", items: many.slice(0, 1) })).body.error, "invalid_action");
  assert.equal((await bulk({ action: "hide", items: [] })).body.error, "invalid_items");
  assert.equal((await bulk({ action: "hide", items: [{ type: "post", id: "x" }] })).body.error, "invalid_items");
  assert.equal((await bulk({ action: "hide", items: [many[0], many[0]] })).body.error, "duplicate_items");
  assert.equal((await bulk({ action: "hide", items: many.slice(0, 1) }, "ali")).status, 403);

  const p1 = await mkPost(k, "ali");
  const p2 = await mkPost(k, "ali");
  const cm = await mkComment(p1, "bea");
  const r = await bulk({
    action: "hide",
    items: [...items([p1, p2]), ...items([cm], "comment"), { type: "post", id: "22222222-2222-4222-8222-222222222222" }],
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.okCount, 3);
  assert.equal(r.body.failedCount, 1);
  assert.equal(r.body.results[3].error, "not_found");
  assert.equal((await Post.findByPk(p1.id)).status, "hidden");
  assert.equal((await Comment.findByPk(cm.id)).status, "hidden");
  // Hidden comments leave the public post page.
  p1.status = "published";
  await Post.update({ status: "published" }, { where: { id: p1.id } });
  const pub = await req(`/posts/${p1.id}`, "GET");
  assert.equal(pub.body.item.comments.length, 0);
  const row = await AuditLog.findOne({ where: { action: "bulk_hide_post", subjectId: p2.id } });
  const d = JSON.parse(row.details);
  assert.equal(d.before.status, "published");
  assert.equal(d.after.status, "hidden");
  assert.ok(d.ip && d.requestId);

  // Partial failure: a wrong state is reported for that item only.
  const again = await bulk({ action: "hide", items: items([p2, p1]) });
  assert.equal(again.body.results[0].error, "invalid_state");
  assert.equal(again.body.results[1].ok, true);
  assert.equal((await bulk({ action: "unhide", items: [...items([p2]), ...items([cm], "comment")] })).body.okCount, 2);
  assert.equal((await Comment.findByPk(cm.id)).status, "published");

  const del = await bulk({ action: "delete", items: items([p2]) });
  assert.equal(del.body.okCount, 1);
  assert.equal((await Post.findByPk(p2.id)).status, "deleted");
  assert.ok(await Post.findByPk(p2.id), "soft delete keeps the row");
  assert.equal((await bulk({ action: "unhide", items: items([p2]) })).body.results[0].error, "invalid_state");

  // Delete needs the second-factor code for staff who have one enrolled.
  const p3 = await mkPost(k, "ali");
  await User.update({ mfaEnabledAt: new Date() }, { where: { id: id.mod } });
  const noCode = await bulk({ action: "delete", items: items([p3]) });
  assert.equal(noCode.status, 401);
  assert.equal(noCode.body.error, "mfa_code_required");
  assert.equal((await bulk({ action: "delete", items: items([p3]), mfaCode: "000000" })).status, 401);
  assert.equal((await Post.findByPk(p3.id)).status, "published");
  await User.update({ mfaEnabledAt: null }, { where: { id: id.mod } });
});

// ------------------------------------------------------------------- rules
test("rules: admin CRUD, validation, duplicates, audit", async () => {
  const mk = (b) => req("/admin/content-rules", "POST", b, c.adm);
  assert.equal((await mk({ kind: "regex", pattern: "abc", action: "hold" })).body.error, "invalid_kind");
  assert.equal((await mk({ kind: "keyword", pattern: "a", action: "hold" })).body.error, "invalid_pattern");
  assert.equal((await mk({ kind: "keyword", pattern: "spamword", action: "ban" })).body.error, "invalid_action");
  assert.equal((await mk({ kind: "keyword", pattern: "spamword", action: "hold", language: "fr" })).body.error, "invalid_language");
  assert.equal((await mk({ kind: "link-domain", pattern: "not a domain", action: "hold" })).body.error, "invalid_pattern");
  const r = await mk({ kind: "link-domain", pattern: "https://www.Evil-Site.com/path", action: "hold" });
  assert.equal(r.status, 201);
  assert.equal(r.body.item.pattern, "evil-site.com");
  assert.equal(r.body.item.language, "any");
  assert.equal((await mk({ kind: "link-domain", pattern: "evil-site.com", action: "flag" })).status, 409);
  const up = await req(`/admin/content-rules/${r.body.item.id}`, "PATCH", { action: "flag" }, c.adm);
  assert.equal(up.body.item.action, "flag");
  const d = JSON.parse((await AuditLog.findOne({ where: { action: "update_content_rule", subjectId: r.body.item.id } })).details);
  assert.equal(d.before.action, "hold");
  assert.equal(d.after.action, "flag");
  assert.equal((await req("/admin/content-rules", "GET", undefined, c.adm)).body.items.length, 1);
  assert.equal((await req(`/admin/content-rules/${r.body.item.id}`, "DELETE", undefined, c.adm)).status, 200);
  assert.equal(await ContentRule.count(), 0);
  assert.ok(await AuditLog.findOne({ where: { action: "delete_content_rule", subjectId: r.body.item.id } }));
});

test("rule test box: reports the decision and matching rules without saving anything", async () => {
  const mk = (b) => req("/admin/content-rules", "POST", b, c.adm);
  await mk({ kind: "keyword", pattern: "freecash", action: "flag" });
  await mk({ kind: "link-domain", pattern: "shady-test.example", action: "hold" });
  const t = (text) => req("/admin/content-rules/test", "POST", { text }, c.adm);
  const none = await t("hello there");
  assert.equal(none.status, 200);
  assert.equal(none.body.decision, null);
  assert.equal(none.body.matches.length, 0);
  assert.equal((await t("get FreeCash now")).body.decision, "flag");
  const both = await t("freecash at https://www.shady-test.example/x");
  assert.equal(both.body.decision, "hold");
  assert.equal(both.body.matches.length, 2);
  assert.equal((await req("/admin/content-rules/test", "POST", { text: "  " }, c.adm)).body.error, "invalid_text");
  await ContentRule.destroy({ where: {} });
});

test("rule matching: Arabic variants, tashkeel, tatweel, links, word boundaries (pure)", () => {
  const rule = (kind, pattern, action = "hold", language = "any") => ({ id: "r-" + pattern, kind, pattern, action, language });
  const hit = (rules, text) => matchRules(rules, text)?.action ?? null;
  const ar = [rule("keyword", "إعلان")];
  assert.equal(hit(ar, "هذا اعلان مهم"), "hold");
  assert.equal(hit(ar, "هذا أعلان مهم"), "hold");
  assert.equal(hit(ar, "هذا إِعْلَان مهم"), "hold");
  assert.equal(hit(ar, "هذا اعـــلان مهم"), "hold");
  assert.equal(hit(ar, "هذا إ\u200bعلان مهم"), "hold");
  assert.equal(hit([rule("keyword", "مدرسة")], "ذهبت الى المدرسه"), "hold");
  assert.equal(hit([rule("keyword", "على")], "ذهبت علي البيت"), "hold");
  assert.equal(hit(ar, "نص عادي"), null);
  assert.equal(hit([rule("keyword", "free money")], "Get FREE   Money now"), "hold");
  assert.equal(hit([rule("keyword", "ass")], "a class of students"), null);
  assert.equal(hit([rule("keyword", "ass")], "you ass"), "hold");
  assert.equal(hit([rule("keyword", "إعلان", "hold", "en")], "هذا اعلان"), null);
  assert.equal(hit([rule("keyword", "promo", "hold", "ar")], "promo عرض"), "hold");
  assert.equal(hit([rule("keyword", "promo", "hold", "ar")], "promo only"), null);
  const link = [rule("link-domain", "bad.com")];
  assert.equal(hit(link, "see https://bad.com/x"), "hold");
  assert.equal(hit(link, "see HTTP://WWW.Bad.COM"), "hold");
  assert.equal(hit(link, "see sub.bad.com/page"), "hold");
  assert.equal(hit(link, "see bad[.]com"), "hold");
  assert.equal(hit(link, "see notbad.com or bad.com.au"), null);
  assert.equal(hit(link, "no link here"), null);
  assert.equal(hit([rule("keyword", "x1", "flag"), rule("keyword", "x1", "hold")], "has x1 here"), "hold");
  assert.equal(hit([rule("keyword", "x1", "flag")], "has x1 here"), "flag");
  assert.equal(normalizeDomain("https://www.Example.com:8080/a?b"), "example.com");
  assert.equal(normalizeDomain("nodomain"), "");
});

test("rules at creation: hold keeps a post and comment out of public views, flag publishes and marks", async () => {
  await ContentRule.destroy({ where: {} });
  const hold = await req("/admin/content-rules", "POST", { kind: "keyword", pattern: "إعلان", language: "ar", action: "hold" }, c.adm);
  const flag = await req("/admin/content-rules", "POST", { kind: "link-domain", pattern: "shady.example", action: "flag" }, c.adm);
  assert.equal(hold.status, 201);
  assert.equal(flag.status, 201);

  // Arabic variant with tashkeel and a different alef spelling.
  const held = await req("/posts", "POST", { community: "alpha-hub", body: "اِعْلان مهم للجميع" }, c.ali);
  assert.equal(held.status, 201);
  assert.equal(held.body.pendingReview, true);
  assert.equal((await Post.findByPk(held.body.id)).status, "held");
  assert.ok(!(await req("/posts?community=alpha-hub", "GET")).body.items.some((x) => x.id === held.body.id));
  assert.equal((await req(`/posts/${held.body.id}`, "GET")).status, 404);
  const q = await req("/admin/content?status=held&type=post", "GET", undefined, c.mod);
  assert.ok(q.body.items.some((x) => x.id === held.body.id && x.flagged));

  const flagged = await req("/posts", "POST", { community: "alpha-hub", body: "look at https://www.Shady.Example/deal" }, c.ali);
  assert.equal(flagged.status, 201);
  assert.equal(flagged.body.pendingReview, undefined);
  assert.equal((await Post.findByPk(flagged.body.id)).status, "published");
  assert.ok((await req("/admin/content?reported=true&type=post", "GET", undefined, c.mod)).body.items.some((x) => x.id === flagged.body.id));

  const clean = await req("/posts", "POST", { community: "alpha-hub", body: "a perfectly fine post" }, c.ali);
  assert.equal((await Post.findByPk(clean.body.id)).status, "published");
  assert.equal((await Post.findByPk(clean.body.id)).flaggedRuleId, null);

  // Comments: held ones are not shown, and the post's comment count ignores them.
  const hc = await req(`/posts/${clean.body.id}/comments`, "POST", { body: "إعلان هنا" }, c.bea);
  assert.equal(hc.status, 201);
  assert.equal(hc.body.pendingReview, true);
  assert.equal((await Comment.findByPk(hc.body.id)).status, "held");
  const page = await req(`/posts/${clean.body.id}`, "GET");
  assert.equal(page.body.item.comments.length, 0);
  assert.equal(page.body.item.commentsCount, 0);
  assert.ok((await req("/admin/content?type=comment&status=held", "GET", undefined, c.mod)).body.items.some((x) => x.id === hc.body.id));

  // A moderator releases the held items through the bulk route.
  const rel = await req(
    "/admin/content/bulk",
    "POST",
    { action: "unhide", items: [{ type: "post", id: held.body.id }, { type: "comment", id: hc.body.id }] },
    c.mod,
  );
  assert.equal(rel.body.okCount, 2);
  assert.equal((await req(`/posts/${held.body.id}`, "GET")).status, 200);

  // Editing a published post into a match holds it again.
  const ed = await req(`/posts/${clean.body.id}`, "PATCH", { body: "إعلان بعد التعديل" }, c.ali);
  assert.equal(ed.body.pendingReview, true);
  assert.equal((await Post.findByPk(clean.body.id)).status, "held");

  // Site staff are never held.
  const staff = await req("/posts", "POST", { community: "alpha-hub", body: "إعلان من المشرف" }, c.mod);
  assert.equal(staff.status, 403); // not a member of alpha-hub: unrelated to rules
  await req("/communities/alpha-hub/join", "POST", { acceptRules: true }, c.mod);
  const staff2 = await req("/posts", "POST", { community: "alpha-hub", body: "إعلان من المشرف" }, c.mod);
  assert.equal((await Post.findByPk(staff2.body.id)).status, "published");
});

test("existing community routes keep working", async () => {
  const list = await req("/communities", "GET");
  assert.equal(list.status, 200);
  assert.ok(list.body.items.some((x) => x.slug === "launchpad"));
  const one = await req("/communities/launchpad", "GET");
  assert.equal(one.status, 200);
  assert.equal(one.body.item.slug, "launchpad");
});
