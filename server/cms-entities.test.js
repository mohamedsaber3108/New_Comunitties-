// CMS entities (spec section 7 item 10, section 6 item 1; migration 0028): programs, rooms and
// partners as database rows, admin CRUD with audit, public list and detail routes, private data
// kept private, offers (edit, delete) and perks (create, edit, delete), seed idempotency, slug
// uniqueness, text escaping rules, sitemap and the 404 check for detail pages.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-cms-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const db = await import("./db.js");
const { initDb, sequelize, User, AuditLog, MediaAsset, CmsProgram, CmsRoom, CmsPartner, Offer, Claim, Perk, PerkApplication, Organization, Mentor } = db;
const { default: app } = await import("./index.js");
const { seedCmsEntities, readEntity } = await import("./cms.js");
const { entityMeta, entityPaths, buildSitemap, applyEntitySeo } = await import("./seo.js");
const { programs, rooms, partners } = await import("../src/hub-content.js");
const { ROUTE_PATHS, isAppRoute } = await import("../src/routePaths.js");

let server, base;
const c = {};
let adminId;
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body && method !== "GET" ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function signup(key, role) {
  const email = `${key}@cms.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  assert.ok(r.status < 300, "signup " + key);
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  await User.update({ role: role || "member", username: key }, { where: { email } });
  c[key] = cookie;
  return (await User.findOne({ where: { email } })).id;
}
const valid = (slug, extra = {}) => ({ slug, titleAr: "عنوان " + slug, titleEn: "Title " + slug, summaryAr: "ملخص", summaryEn: "Summary", ...extra });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await signup("mem");
  await signup("mod", "moderator");
  adminId = await signup("adm", "admin");
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("roles: only admin or above may use the admin CMS routes", async () => {
  for (const [who, want] of [["mem", 403], ["mod", 403]]) {
    assert.equal((await req("/admin/cms/programs", "GET", null, c[who])).status, want, who);
    assert.equal((await req("/admin/cms/programs", "POST", valid("nope-prog"), c[who])).status, want, who);
    assert.equal((await req("/admin/offers", "GET", null, c[who])).status, want, who);
    assert.equal((await req("/admin/perks", "POST", {}, c[who])).status, want, who);
  }
  assert.equal((await req("/admin/cms/programs")).status, 401);
  assert.equal((await req("/admin/cms/nothing", "GET", null, c.adm)).status, 404);
});

test("create, edit, publish, unpublish, delete a program; public sees it only while published; each write is audited", async () => {
  const created = await req("/admin/cms/programs", "POST", valid("cms-prog-1", { persona: "launchpad", lengthAr: "٣ أسابيع", lengthEn: "3 weeks", status: "upcoming", descriptionEn: "Line one\n\nLine two" }), c.adm);
  assert.equal(created.status, 201);
  const id = created.body.item.id;
  assert.equal(created.body.item.published, false);
  // Draft: not in the public list, detail is 404.
  assert.equal((await req("/cms/programs/cms-prog-1")).status, 404);
  assert.ok(!(await req("/cms/programs")).body.items.some((x) => x.slug === "cms-prog-1"));

  assert.equal((await req(`/admin/cms/programs/${id}/publish`, "POST", {}, c.adm)).status, 200);
  const pub = await req("/cms/programs/cms-prog-1");
  assert.equal(pub.status, 200);
  assert.equal(pub.body.item.titleEn, "Title cms-prog-1");
  assert.equal(pub.body.item.status, "upcoming");
  assert.equal(pub.body.item.descriptionEn, "Line one\n\nLine two");
  assert.ok(Array.isArray(pub.body.related));
  assert.ok(pub.body.related.every((x) => x.slug !== "cms-prog-1"));

  const edited = await req(`/admin/cms/programs/${id}`, "PATCH", { titleEn: "Edited title", sortOrder: 3 }, c.adm);
  assert.equal(edited.status, 200);
  assert.equal((await req("/cms/programs/cms-prog-1")).body.item.titleEn, "Edited title");
  assert.equal((await req(`/admin/cms/programs/${id}`, "PATCH", {}, c.adm)).status, 400);

  assert.equal((await req(`/admin/cms/programs/${id}/unpublish`, "POST", {}, c.adm)).status, 200);
  assert.equal((await req("/cms/programs/cms-prog-1")).status, 404);

  assert.equal((await req(`/admin/cms/programs/${id}`, "DELETE", null, c.adm)).status, 200);
  assert.equal((await req(`/admin/cms/programs/${id}`, "GET", null, c.adm)).status, 404);

  const rows = await AuditLog.findAll({ where: { subjectId: id }, order: [["createdAt", "ASC"]] });
  const actions = rows.map((r) => r.action);
  for (const a of ["create_cms_programs", "publish_cms_programs", "update_cms_programs", "unpublish_cms_programs", "delete_cms_programs"]) assert.ok(actions.includes(a), a);
  const upd = JSON.parse(rows.find((r) => r.action === "update_cms_programs").details);
  assert.equal(upd.before.titleEn, "Title cms-prog-1");
  assert.equal(upd.after.titleEn, "Edited title");
  assert.ok("ip" in upd && "requestId" in upd);
  const del = JSON.parse(rows.find((r) => r.action === "delete_cms_programs").details);
  assert.equal(del.after, null);
  assert.ok(del.before.slug);
});

test("rooms and partners work the same way, and a partner link must be http(s)", async () => {
  const room = await req("/admin/cms/rooms", "POST", valid("cms-room-1", { formatEn: "6 members", startsAt: "2030-01-01T10:00:00.000Z", published: true }), c.adm);
  assert.equal(room.status, 201);
  assert.equal((await req("/cms/rooms/cms-room-1")).status, 200);
  const partner = await req("/admin/cms/partners", "POST", valid("cms-partner-1", { websiteUrl: "https://example.com/p", published: true }), c.adm);
  assert.equal(partner.status, 201);
  assert.equal((await req("/cms/partners/cms-partner-1")).body.item.websiteUrl, "https://example.com/p");
  const bad = await req("/admin/cms/partners", "POST", valid("cms-partner-2", { websiteUrl: "javascript:alert(1)" }), c.adm);
  assert.equal(bad.status, 400);
  const badDate = await req("/admin/cms/programs", "POST", valid("cms-prog-dates", { startsAt: "2030-02-01T00:00:00Z", endsAt: "2030-01-01T00:00:00Z" }), c.adm);
  assert.equal(badDate.status, 400);
  // The list of one type never shows the other types or unpublished rows.
  const list = (await req("/cms/rooms")).body;
  assert.ok(list.items.every((x) => x.published === true));
  assert.ok(list.total >= 1);
});

test("slugs are unique, valid and cannot change", async () => {
  assert.equal((await req("/admin/cms/programs", "POST", valid("dup-slug"), c.adm)).status, 201);
  assert.equal((await req("/admin/cms/programs", "POST", valid("dup-slug"), c.adm)).status, 409);
  // The same slug in another type is fine (separate tables, separate addresses).
  assert.equal((await req("/admin/cms/rooms", "POST", valid("dup-slug"), c.adm)).status, 201);
  for (const slug of ["A", "has space", "-lead", "trail-", "a--b", "x", "../x", "a".repeat(65)])
    assert.equal((await req("/admin/cms/programs", "POST", valid(slug), c.adm)).status, 400, slug);
  const row = await CmsProgram.findOne({ where: { slug: "dup-slug" } });
  const r = await req(`/admin/cms/programs/${row.id}`, "PATCH", { slug: "other-slug" }, c.adm);
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "slug_immutable");
  // The same slug in the PATCH body is accepted.
  assert.equal((await req(`/admin/cms/programs/${row.id}`, "PATCH", { slug: "dup-slug", titleEn: "Same slug" }, c.adm)).status, 200);
});

test("text is plain: angle brackets and control characters are refused, so nothing stored can carry markup", async () => {
  for (const [k, v] of [["titleEn", "<script>alert(1)</script>"], ["summaryAr", "x <img src=x onerror=alert(1)>"], ["descriptionEn", "a > b"], ["titleAr", "bad\u0000char"]]) {
    const r = await req("/admin/cms/programs", "POST", valid("xss-prog", { [k]: v }), c.adm);
    assert.equal(r.status, 400, k);
    assert.equal(r.body.field, k);
  }
  assert.equal(await CmsProgram.count({ where: { slug: "xss-prog" } }), 0);
  // Direction marks that hide text are stripped; quotes and ampersands are kept as plain text.
  const ok = await req("/admin/cms/programs", "POST", valid("quote-prog", { titleEn: "\u202eTom & \"Jerry\" 'x'" }), c.adm);
  assert.equal(ok.status, 201);
  assert.equal(ok.body.item.titleEn, "Tom & \"Jerry\" 'x'");
  assert.equal((await req("/admin/cms/programs", "POST", valid("missing-prog", { titleEn: "   " }), c.adm)).status, 400);
  assert.equal((await readEntity("programs", [], {})).error, "invalid_body");
});

test("the sitemap and page meta escape what they print", () => {
  const xml = buildSitemap("https://example.test", [], ["/programs/a-b", "/offers/x&y"]);
  assert.match(xml, /<loc>https:\/\/example\.test\/programs\/a-b<\/loc>/);
  assert.match(xml, /offers\/x&amp;y/);
  const html = '<html><head><meta name="description" content="d"/><meta property="og:title" content="t"/><meta property="og:description" content="d"/><link rel="canonical" href="https://a/"/><meta property="og:url" content="https://a/"/><title>T</title></head></html>';
  const out = applyEntitySeo(html, { title: 'A "quoted" <b>', description: 'x" onload="y' }, { url: "https://a/programs/p" });
  assert.ok(!out.includes("<b>"));
  assert.ok(!out.includes('onload="y'));
  assert.match(out, /<title>A "quoted" &lt;b&gt; · USAM Communities<\/title>/);
  assert.match(out, /<link rel="canonical" href="https:\/\/a\/programs\/p"\/>/);
});

test("images: needs an existing media asset and alt text in both languages; the cleanup job keeps it", async () => {
  const asset = await MediaAsset.create({ UserId: adminId, purpose: "post_image", storageKey: "posts/x/img.png", url: "/uploads/posts/x/img.png", mimeType: "image/png", sizeBytes: 10, width: 640, height: 360 });
  const noAlt = await req("/admin/cms/programs", "POST", valid("img-prog", { imageAssetId: asset.id }), c.adm);
  assert.equal(noAlt.status, 400);
  assert.equal(noAlt.body.field, "imageAltAr");
  const ghost = await req("/admin/cms/programs", "POST", valid("img-prog", { imageAssetId: "00000000-0000-4000-8000-000000000000", imageAltAr: "a", imageAltEn: "a" }), c.adm);
  assert.equal(ghost.status, 400);
  assert.equal(ghost.body.error, "invalid_image");
  const ok = await req("/admin/cms/programs", "POST", valid("img-prog", { imageAssetId: asset.id, imageAltAr: "وصف", imageAltEn: "Description", published: true }), c.adm);
  assert.equal(ok.status, 201);
  const pub = (await req("/cms/programs/img-prog")).body.item;
  assert.deepEqual(pub.image, { url: "/uploads/posts/x/img.png", width: 640, height: 360 });
  assert.equal(pub.imageAltEn, "Description");
  const { protectedAssetIds } = await import("./site-settings.js");
  assert.ok((await protectedAssetIds()).includes(asset.id));
});

test("seed: the static items become published rows, and a second run changes nothing", async () => {
  const models = { CmsProgram, CmsRoom, CmsPartner };
  const first = await seedCmsEntities(models);
  assert.equal(first.programs, programs.length);
  assert.equal(first.rooms, rooms.length);
  assert.equal(first.partners, partners.length);
  const p0 = await CmsProgram.findOne({ where: { slug: programs[0].id } });
  assert.equal(p0.published, true);
  assert.equal(p0.titleAr, programs[0].titleAr);
  assert.equal(p0.lengthEn, programs[0].lengthEn);
  assert.equal(p0.status, programs[0].status);
  // An admin edit survives a second run, and nothing is added twice.
  await p0.update({ titleEn: "Edited by admin" });
  const before = await CmsProgram.count();
  const second = await seedCmsEntities(models);
  assert.deepEqual(second, { programs: 0, rooms: 0, partners: 0 });
  assert.equal(await CmsProgram.count(), before);
  assert.equal((await CmsProgram.findByPk(p0.id)).titleEn, "Edited by admin");
  // Public detail of a seeded item.
  assert.equal((await req(`/cms/programs/${programs[0].id}`)).status, 200);
});

test("migration 0028 runs twice without error and seeds from the published hub-content text", async () => {
  const mig = await import("./migrations/0028_cms_entities.js");
  const { HubContentVersion } = db;
  const custom = JSON.parse(JSON.stringify({ programs, rooms, partners }));
  custom.partners.push({ id: "hub-only-partner", titleAr: "شريك", titleEn: "Hub only partner", summaryAr: "ن", summaryEn: "t" });
  await HubContentVersion.create({ status: "published", version: 1, data: JSON.stringify(custom), createdById: adminId });
  const qi = sequelize.getQueryInterface();
  await mig.up(qi, (await import("sequelize")).Sequelize, null);
  await mig.up(qi, (await import("sequelize")).Sequelize, null);
  assert.equal(await CmsPartner.count({ where: { slug: "hub-only-partner" } }), 1);
  assert.equal(mig.name, "0028_cms_entities");
});

test("organizations get a public slug; only approved ones are public; the owner is not exposed", async () => {
  const owner = await signup("own");
  const o = await Organization.create({ name: "Acme Labs", description: "Makes things", sector: "Tech", OwnerId: owner, status: "approved" });
  const pending = await Organization.create({ name: "Pending Co", description: "x", sector: "Tech", OwnerId: owner });
  const row = await Organization.findByPk(o.id);
  assert.match(row.slug, /^acme-labs-[0-9a-f]{8}$/);
  const bySlug = await req(`/organizations/${row.slug}`);
  assert.equal(bySlug.status, 200);
  assert.equal(bySlug.body.item.name, "Acme Labs");
  assert.ok(!JSON.stringify(bySlug.body).includes(owner));
  assert.equal((await req(`/organizations/${o.id}`)).status, 200);
  assert.equal((await req(`/organizations/${(await Organization.findByPk(pending.id)).slug}`)).status, 404);
  assert.equal((await req("/organizations/no-such-org")).status, 404);
  assert.equal((await req("/organizations/%3Cscript%3E")).status, 404);
  // The list now carries the slug for its links.
  assert.ok((await req("/organizations")).body.items.some((x) => x.slug === row.slug));
});

test("mentors: public profile only; contact details and requests stay private", async () => {
  const uid = await signup("mnt");
  await User.update({ bio: "Bio text", location: "Cairo" }, { where: { id: uid } });
  const m = await Mentor.create({ UserId: uid, expertise: "Pricing", availability: "Weekends", published: true });
  const hidden = await Mentor.create({ UserId: await signup("mnt2"), expertise: "Hidden", published: false });
  const r = await req(`/mentors/${m.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.item.expertise, "Pricing");
  assert.equal(r.body.item.user.name, "User mnt");
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes("@cms.test"), "no email");
  assert.ok(!/passwordHash|phone|email/i.test(text));
  assert.equal((await req(`/mentors/${hidden.id}`)).status, 404);
  assert.equal((await req("/mentors/not-a-uuid")).status, 404);
});

test("offers: public detail has no code; admin can edit and delete; claims block deletion", async () => {
  const created = await req("/admin/offers", "POST", { title: "Cloud credits", quantity: 5, description: "Free credits", terms: "Terms here", code: "SECRET-CODE-1" }, c.adm);
  assert.equal(created.status, 201);
  const id = created.body.id;
  const pub = await req(`/offers/${id}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.item.remaining, 5);
  assert.ok(!JSON.stringify(pub.body).includes("SECRET-CODE-1"));
  assert.equal(pub.body.item.expired, false);

  const patch = await req(`/admin/offers/${id}`, "PATCH", { title: "Cloud credits 2", quantity: 8, status: "published", expiresAt: "2099-01-01T00:00:00Z" }, c.adm);
  assert.equal(patch.status, 200);
  assert.equal(patch.body.item.title, "Cloud credits 2");
  assert.equal((await req(`/admin/offers/${id}`, "PATCH", { quantity: 0 }, c.adm)).status, 400);
  assert.equal((await req(`/admin/offers/${id}`, "PATCH", { title: "<b>x</b>" }, c.adm)).status, 400);
  assert.equal((await req(`/admin/offers/${id}`, "PATCH", { status: "weird" }, c.adm)).status, 400);
  assert.equal((await req(`/admin/offers/${id}`, "PATCH", {}, c.adm)).status, 400);
  const list = await req("/admin/offers", "GET", null, c.adm);
  assert.equal(list.body.items.find((x) => x.id === id).code, "SECRET-CODE-1", "admins see the code");
  const audit = JSON.parse((await AuditLog.findOne({ where: { action: "update_offer", subjectId: id } })).details);
  assert.equal(audit.before.title, "Cloud credits");
  assert.equal(audit.after.title, "Cloud credits 2");
  assert.ok(!JSON.stringify(audit).includes("SECRET-CODE-1"), "the code is not copied into the audit log");

  // Unpublished offers are 404 for the public.
  await req(`/admin/offers/${id}`, "PATCH", { status: "draft" }, c.adm);
  assert.equal((await req(`/offers/${id}`)).status, 404);
  await req(`/admin/offers/${id}`, "PATCH", { status: "published" }, c.adm);

  // An offer with a claim cannot be deleted; one without can.
  await Claim.create({ OfferId: id, UserId: adminId, claimCode: "claim-1" });
  const blocked = await req(`/admin/offers/${id}`, "DELETE", null, c.adm);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, "offer_has_claims");
  const free = await req("/admin/offers", "POST", { title: "Free offer", quantity: 1 }, c.adm);
  assert.equal((await req(`/admin/offers/${free.body.id}`, "DELETE", null, c.adm)).status, 200);
  assert.equal((await req(`/offers/${free.body.id}`)).status, 404);
  assert.ok(await AuditLog.findOne({ where: { action: "delete_offer", subjectId: free.body.id } }));
});

test("perks: create, edit, delete with audit; applications block deletion", async () => {
  const body = { slug: "new-perk", provider: "Acme", providerGroup: "ecosystem", product: "Credits", category: "cloud", titleAr: "ميزة", titleEn: "Perk", summaryAr: "ملخص", summaryEn: "Summary", valueMinUsd: 10, valueMaxUsd: 100 };
  const created = await req("/admin/perks", "POST", body, c.adm);
  assert.equal(created.status, 201);
  assert.equal(created.body.item.status, "draft");
  assert.equal((await req("/admin/perks", "POST", body, c.adm)).status, 409);
  assert.equal((await req("/admin/perks", "POST", { ...body, slug: "bad-perk", providerGroup: "x" }, c.adm)).status, 400);
  assert.equal((await req("/admin/perks", "POST", { ...body, slug: "bad-perk2", valueMinUsd: 500 }, c.adm)).status, 400);
  const id = created.body.item.id;
  // A draft perk is not on the public list.
  assert.ok(!(await req("/perks")).body.items.some((x) => x.slug === "new-perk"));
  const put = await req(`/admin/perks/${id}`, "PUT", { titleEn: "Perk v2", status: "published", featured: true }, c.adm);
  assert.equal(put.status, 200);
  assert.ok((await req("/perks")).body.items.some((x) => x.slug === "new-perk" && x.titleEn === "Perk v2"));
  assert.equal((await req(`/admin/perks/${id}`, "PUT", { slug: "renamed" }, c.adm)).body.error, "slug_immutable");
  assert.equal((await req(`/admin/perks/${id}`, "PUT", {}, c.adm)).status, 400);
  const a = JSON.parse((await AuditLog.findOne({ where: { action: "update_perk", subjectId: id } })).details);
  assert.equal(a.before.titleEn, "Perk");
  assert.equal(a.after.titleEn, "Perk v2");

  await PerkApplication.create({ PerkId: id, UserId: adminId, startupName: "S", stage: "idea", useCase: "u" });
  const blocked = await req(`/admin/perks/${id}`, "DELETE", null, c.adm);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, "perk_has_applications");
  const p2 = await req("/admin/perks", "POST", { ...body, slug: "temp-perk" }, c.adm);
  assert.equal((await req(`/admin/perks/${p2.body.item.id}`, "DELETE", null, c.adm)).status, 200);
  assert.equal(await Perk.count({ where: { slug: "temp-perk" } }), 0);
});

test("entityMeta and entityPaths: public items get meta, missing ones are flagged, the sitemap lists published slugs only", async () => {
  await req("/admin/cms/programs", "POST", valid("meta-prog", { published: true, summaryAr: "ملخص للبحث" }), c.adm);
  await req("/admin/cms/programs", "POST", valid("meta-draft"), c.adm);
  const deps = { CmsProgram, CmsRoom, CmsPartner, Organization, Mentor, Offer, MediaAsset, User };
  const hit = await entityMeta("/programs/meta-prog", deps);
  assert.equal(hit.title, "عنوان meta-prog");
  assert.equal(hit.description, "ملخص للبحث");
  assert.deepEqual(await entityMeta("/programs/meta-draft", deps), { missing: true });
  assert.deepEqual(await entityMeta("/programs/no-such", deps), { missing: true });
  assert.deepEqual(await entityMeta("/offers/not-a-uuid", deps), { missing: true });
  assert.equal(await entityMeta("/programs", deps), null);
  assert.equal(await entityMeta("/pricing", deps), null);
  const paths = await entityPaths(deps);
  assert.ok(paths.includes("/programs/meta-prog"));
  assert.ok(!paths.includes("/programs/meta-draft"));
  assert.ok(!paths.some((p) => p.includes("pending-co")));
  const res = await fetch(base + "/sitemap.xml");
  const xml = await res.text();
  assert.ok(xml.includes("/programs/meta-prog<"));
  assert.ok(!xml.includes("meta-draft"));
});

test("route table: every new detail route is a client route the server answers with 200", () => {
  for (const p of ["/programs/:slug", "/rooms/:slug", "/partners/:slug", "/organizations/:slug", "/mentors/:id", "/offers/:id"]) assert.ok(ROUTE_PATHS.includes(p), p);
  assert.ok(isAppRoute("/programs/founder-readiness"));
  assert.ok(isAppRoute("/offers/3f0b8c3e-0000-4000-8000-000000000000"));
  assert.ok(!isAppRoute("/programs/a/b"));
  assert.ok(isAppRoute("/admin/growth/content"));
  assert.ok(isAppRoute("/admin/growth/content/programs/new"));
});
