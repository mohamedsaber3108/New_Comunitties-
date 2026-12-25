// Admin CMS (spec section 7 item 10; migration 0028). Admin or above, every write audited
// with before/after, IP and request id.
//   GET    /api/v1/admin/cms/:type              list every row (published or not); type = programs | rooms | partners
//   POST   /api/v1/admin/cms/:type              create (published false unless the body says true)
//   GET    /api/v1/admin/cms/:type/:id          one row
//   PATCH  /api/v1/admin/cms/:type/:id          edit the fields sent (the slug cannot change)
//   POST   /api/v1/admin/cms/:type/:id/publish    make it public
//   POST   /api/v1/admin/cms/:type/:id/unpublish  take it off the public site
//   DELETE /api/v1/admin/cms/:type/:id          delete the row (the uploaded image is cleaned up later)
//   GET    /api/v1/admin/offers                 every offer, with its code
//   PATCH  /api/v1/admin/offers/:id             edit title, description, terms, code, quantity, expiry, status
//   DELETE /api/v1/admin/offers/:id             delete; 409 offer_has_claims when members claimed it (unpublish instead)
//   POST   /api/v1/admin/perks                  create a perk
//   PUT    /api/v1/admin/perks/:id              edit a perk (PATCH keeps the quick toggles)
//   DELETE /api/v1/admin/perks/:id              delete; 409 perk_has_applications (archive instead)
import { CMS_TYPES, TYPE_INFO, UUID_RE, SLUG_RE, readEntity, entityView, auditSnapshot, imagesFor } from "../cms.js";

const OFFER_STATUS = ["draft", "published"];
const PERK_STATUS = ["draft", "published", "archived"];
const PERK_AVAIL = ["available", "pilot", "assisted", "targeted", "paused"];
const PERK_GROUPS = ["usam", "ecosystem"];
// eslint-disable-next-line no-control-regex
const BAD_TEXT = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export function registerAdminCmsRoutes(app, deps) {
  const { auth, admin, fail, AuditLog, MediaAsset, Offer, Claim, Perk, PerkApplication, moderationLimiter } = deps;

  const writesOnly = (req, res, next) => (req.method === "GET" ? next() : moderationLimiter ? moderationLimiter(req, res, next) : next());
  for (const p of ["cms", "offers", "perks"]) app.use(`/api/v1/admin/${p}`, writesOnly);

  const record = (req, action, type, id, before, after) =>
    AuditLog.create({
      UserId: req.user.id,
      action,
      subjectType: type,
      subjectId: String(id),
      details: JSON.stringify({ before: before ?? null, after: after ?? null, ip: req.ip || "", requestId: req.id || "" }),
    });
  const assetExists = async (id) => !!(await MediaAsset.findByPk(id, { attributes: ["id"] }));
  const isSlugTaken = (e) => e?.name === "SequelizeUniqueConstraintError";

  const typeOf = (req, res) => {
    if (!CMS_TYPES.includes(req.params.type)) {
      fail(res, 404, "not_found");
      return null;
    }
    return { type: req.params.type, Model: deps[TYPE_INFO[req.params.type].model] };
  };
  const badBody = (res, r) => res.status(400).json({ error: r.error === "invalid_slug" || r.error === "slug_immutable" || r.error === "invalid_image" || r.error === "invalid_date" ? r.error : "invalid_cms_entity", reason: r.error, field: r.field || null });
  const idOk = (v) => typeof v === "string" && UUID_RE.test(v);
  const withImage = async (type, row) => entityView(type, row, (await imagesFor(MediaAsset, [row])).get(row.imageAssetId) || null);

  // ----- programs, rooms, partners -------------------------------------------
  app.get("/api/v1/admin/cms/:type", auth, admin, async (req, res, next) => {
    try {
      const t = typeOf(req, res);
      if (!t) return;
      const rows = await t.Model.findAll({ order: [["sortOrder", "ASC"], ["createdAt", "ASC"]] });
      const images = await imagesFor(MediaAsset, rows);
      res.json({ items: rows.map((r) => entityView(t.type, r, images.get(r.imageAssetId) || null)) });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/admin/cms/:type/:id", auth, admin, async (req, res, next) => {
    try {
      const t = typeOf(req, res);
      if (!t) return;
      const row = idOk(req.params.id) ? await t.Model.findByPk(req.params.id) : null;
      if (!row) return fail(res, 404, "not_found");
      res.json({ item: await withImage(t.type, row) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/cms/:type", auth, admin, async (req, res, next) => {
    try {
      const t = typeOf(req, res);
      if (!t) return;
      const r = await readEntity(t.type, req.body, { partial: false, assetExists });
      if (!r.out) return badBody(res, r);
      const values = { ...r.out };
      values.published = r.out.published === true;
      if (values.published) values.publishedAt = new Date();
      if (await t.Model.findOne({ where: { slug: values.slug }, attributes: ["id"] })) return fail(res, 409, "slug_taken");
      let row;
      try {
        row = await t.Model.create(values);
      } catch (e) {
        if (isSlugTaken(e)) return fail(res, 409, "slug_taken");
        throw e;
      }
      await record(req, `create_cms_${t.type}`, `cms_${t.type}`, row.id, null, auditSnapshot(t.type, row));
      res.status(201).json({ item: await withImage(t.type, row) });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/admin/cms/:type/:id", auth, admin, async (req, res, next) => {
    try {
      const t = typeOf(req, res);
      if (!t) return;
      const row = idOk(req.params.id) ? await t.Model.findByPk(req.params.id) : null;
      if (!row) return fail(res, 404, "not_found");
      const r = await readEntity(t.type, req.body, { partial: true, current: row, assetExists });
      if (!r.out) return badBody(res, r);
      const values = { ...r.out };
      delete values.slug;
      if (!Object.keys(values).length) return fail(res, 400, "nothing_to_update");
      if (values.published === true && !row.published) values.publishedAt = new Date();
      const before = auditSnapshot(t.type, row);
      await row.update(values);
      await record(req, `update_cms_${t.type}`, `cms_${t.type}`, row.id, before, auditSnapshot(t.type, row));
      res.json({ item: await withImage(t.type, row) });
    } catch (e) {
      next(e);
    }
  });

  // One handler for both switches; the routes are written out so the API docs generator can read them.
  const setPublished = (on) => async (req, res, next) => {
    try {
      const t = typeOf(req, res);
      if (!t) return;
      const row = idOk(req.params.id) ? await t.Model.findByPk(req.params.id) : null;
      if (!row) return fail(res, 404, "not_found");
      const before = auditSnapshot(t.type, row);
      if (row.published !== on) await row.update({ published: on, ...(on ? { publishedAt: new Date() } : {}) });
      await record(req, `${on ? "publish" : "unpublish"}_cms_${t.type}`, `cms_${t.type}`, row.id, before, auditSnapshot(t.type, row));
      res.json({ item: await withImage(t.type, row) });
    } catch (e) {
      next(e);
    }
  };
  app.post("/api/v1/admin/cms/:type/:id/publish", auth, admin, setPublished(true));
  app.post("/api/v1/admin/cms/:type/:id/unpublish", auth, admin, setPublished(false));

  app.delete("/api/v1/admin/cms/:type/:id", auth, admin, async (req, res, next) => {
    try {
      const t = typeOf(req, res);
      if (!t) return;
      const row = idOk(req.params.id) ? await t.Model.findByPk(req.params.id) : null;
      if (!row) return fail(res, 404, "not_found");
      const before = auditSnapshot(t.type, row);
      await row.destroy();
      await record(req, `delete_cms_${t.type}`, `cms_${t.type}`, row.id, before, null);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ----- offers --------------------------------------------------------------
  const offerSnap = (o) => ({ title: o.title, description: o.description, terms: o.terms, code: o.code ? "set" : "", quantity: o.quantity, expiresAt: o.expiresAt || null, status: o.status });
  const offerView = (o) => ({ ...o.toJSON(), remaining: Math.max(0, (o.quantity || 0) - (o.claimedCount || 0)) });

  function readOffer(body, partial) {
    const out = {};
    const has = (k) => Object.hasOwn(body, k);
    const text = (k, max, min = 0) => {
      if (!has(k)) return partial ? true : min === 0;
      if (typeof body[k] !== "string") return false;
      const v = body[k].trim();
      if (v.length < min || Array.from(v).length > max || BAD_TEXT.test(v)) return false;
      out[k] = v;
      return true;
    };
    if (!text("title", 160, 3)) return { error: "invalid_offer", field: "title" };
    if (!text("description", 2000)) return { error: "invalid_offer", field: "description" };
    if (!text("terms", 1000)) return { error: "invalid_offer", field: "terms" };
    if (!text("code", 100)) return { error: "invalid_offer", field: "code" };
    if (has("quantity")) {
      const n = Number(body.quantity);
      if (!Number.isInteger(n) || n < 1 || n > 100000) return { error: "invalid_offer", field: "quantity" };
      out.quantity = n;
    } else if (!partial) return { error: "invalid_offer", field: "quantity" };
    if (has("expiresAt")) {
      if (body.expiresAt === null || body.expiresAt === "") out.expiresAt = null;
      else {
        const d = new Date(body.expiresAt);
        if (typeof body.expiresAt !== "string" || Number.isNaN(d.getTime())) return { error: "invalid_date", field: "expiresAt" };
        out.expiresAt = d;
      }
    }
    if (has("status")) {
      if (!OFFER_STATUS.includes(body.status)) return { error: "invalid_status", field: "status" };
      out.status = body.status;
    }
    return { out };
  }

  app.get("/api/v1/admin/offers", auth, admin, async (req, res, next) => {
    try {
      const rows = await Offer.findAll({ order: [["createdAt", "DESC"]], limit: 500 });
      res.json({ items: rows.map(offerView) });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/admin/offers/:id", auth, admin, async (req, res, next) => {
    try {
      const o = idOk(req.params.id) ? await Offer.findByPk(req.params.id) : null;
      if (!o) return fail(res, 404, "not_found");
      const r = readOffer(req.body && typeof req.body === "object" ? req.body : {}, true);
      if (!r.out) return res.status(400).json({ error: r.error, field: r.field });
      if (!Object.keys(r.out).length) return fail(res, 400, "nothing_to_update");
      if (r.out.quantity !== undefined && r.out.quantity < o.claimedCount) return res.status(400).json({ error: "invalid_offer", field: "quantity" });
      const before = offerSnap(o);
      await o.update(r.out);
      await record(req, "update_offer", "offer", o.id, before, offerSnap(o));
      res.json({ item: offerView(o) });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/admin/offers/:id", auth, admin, async (req, res, next) => {
    try {
      const o = idOk(req.params.id) ? await Offer.findByPk(req.params.id) : null;
      if (!o) return fail(res, 404, "not_found");
      if ((await Claim.count({ where: { OfferId: o.id } })) > 0) return fail(res, 409, "offer_has_claims");
      const before = offerSnap(o);
      await o.destroy();
      await record(req, "delete_offer", "offer", o.id, before, null);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ----- perks ---------------------------------------------------------------
  const perkSnap = (p) => ({
    slug: p.slug, provider: p.provider, providerGroup: p.providerGroup, product: p.product, category: p.category,
    titleAr: p.titleAr, titleEn: p.titleEn, summaryAr: p.summaryAr, summaryEn: p.summaryEn, termsAr: p.termsAr, termsEn: p.termsEn,
    valueMinUsd: p.valueMinUsd, valueMaxUsd: p.valueMaxUsd, availability: p.availability, featured: p.featured, status: p.status, requiresPaid: p.requiresPaid,
  });
  const PERK_TEXT = { provider: [120, 1], product: [160, 1], category: [60, 1], titleAr: [200, 1], titleEn: [200, 1], summaryAr: [2000, 1], summaryEn: [2000, 1], termsAr: [2000, 0], termsEn: [2000, 0] };

  function readPerk(body, partial, current) {
    const out = {};
    const has = (k) => Object.hasOwn(body, k);
    if (has("slug") || !partial) {
      const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
      if (slug.length < 2 || slug.length > 64 || !SLUG_RE.test(slug)) return { error: "invalid_slug", field: "slug" };
      if (current && slug !== current.slug) return { error: "slug_immutable", field: "slug" };
      out.slug = slug;
    }
    for (const [k, [max, min]] of Object.entries(PERK_TEXT)) {
      if (!has(k)) {
        if (!partial && min > 0) return { error: "invalid_perk", field: k };
        continue;
      }
      const v = typeof body[k] === "string" ? body[k].trim() : null;
      if (v === null || v.length < min || Array.from(v).length > max || BAD_TEXT.test(v)) return { error: "invalid_perk", field: k };
      out[k] = v;
    }
    if (has("providerGroup") || !partial) {
      if (!PERK_GROUPS.includes(body.providerGroup)) return { error: "invalid_perk", field: "providerGroup" };
      out.providerGroup = body.providerGroup;
    }
    for (const k of ["valueMinUsd", "valueMaxUsd"]) {
      if (!has(k)) continue;
      const n = Number(body[k]);
      if (!Number.isInteger(n) || n < 0 || n > 10_000_000) return { error: "invalid_perk", field: k };
      out[k] = n;
    }
    const lo = out.valueMinUsd ?? current?.valueMinUsd ?? 0;
    const hi = out.valueMaxUsd ?? current?.valueMaxUsd ?? 0;
    if (lo > hi) return { error: "invalid_perk", field: "valueMaxUsd" };
    if (has("availability")) {
      if (!PERK_AVAIL.includes(body.availability)) return { error: "invalid_availability", field: "availability" };
      out.availability = body.availability;
    }
    if (has("status")) {
      if (!PERK_STATUS.includes(body.status)) return { error: "invalid_status", field: "status" };
      out.status = body.status;
    }
    for (const k of ["featured", "requiresPaid"]) {
      if (!has(k)) continue;
      if (typeof body[k] !== "boolean") return { error: "invalid_perk", field: k };
      out[k] = body[k];
    }
    return { out };
  }

  app.post("/api/v1/admin/perks", auth, admin, async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const r = readPerk(body, false, null);
      if (!r.out) return res.status(400).json({ error: r.error, field: r.field });
      if (await Perk.findOne({ where: { slug: r.out.slug }, attributes: ["id"] })) return fail(res, 409, "slug_taken");
      // A new perk starts as a draft unless the form says otherwise.
      const perk = await Perk.create({ status: "draft", ...r.out });
      await record(req, "create_perk", "perk", perk.id, null, perkSnap(perk));
      res.status(201).json({ item: perk });
    } catch (e) {
      if (isSlugTaken(e)) return fail(res, 409, "slug_taken");
      next(e);
    }
  });

  app.put("/api/v1/admin/perks/:id", auth, admin, async (req, res, next) => {
    try {
      const perk = idOk(req.params.id) ? await Perk.findByPk(req.params.id) : null;
      if (!perk) return fail(res, 404, "not_found");
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const r = readPerk(body, true, perk);
      if (!r.out) return res.status(400).json({ error: r.error, field: r.field });
      delete r.out.slug;
      if (!Object.keys(r.out).length) return fail(res, 400, "nothing_to_update");
      const before = perkSnap(perk);
      await perk.update(r.out);
      await record(req, "update_perk", "perk", perk.id, before, perkSnap(perk));
      res.json({ item: perk });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/admin/perks/:id", auth, admin, async (req, res, next) => {
    try {
      const perk = idOk(req.params.id) ? await Perk.findByPk(req.params.id) : null;
      if (!perk) return fail(res, 404, "not_found");
      if ((await PerkApplication.count({ where: { PerkId: perk.id } })) > 0) return fail(res, 409, "perk_has_applications");
      const before = perkSnap(perk);
      await perk.destroy();
      await record(req, "delete_perk", "perk", perk.id, before, null);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAdminCmsRoutes };
