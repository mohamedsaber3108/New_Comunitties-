// Public read routes for the list and detail pages (spec section 6 item 1). No sign-in needed.
//   GET /api/v1/cms/:type            published programs | rooms | partners, in sort order
//   GET /api/v1/cms/:type/:slug      one published item, with up to 3 related items
//   GET /api/v1/organizations/:key   an approved organization by slug (or id), with related ones
//   GET /api/v1/mentors/:id          a published mentor; public profile fields only
//   GET /api/v1/offers/:id           a published offer without its code; "expired" and "remaining" are computed
// Private data never leaves here: no mentor email or requests, no applicant or claim lists, no offer code,
// no organization owner. Anything unpublished, unapproved or missing is the same 404.
import { Op } from "sequelize";
import { CMS_TYPES, TYPE_INFO, SLUG_RE, UUID_RE, entityView, imagesFor } from "../cms.js";

export function registerPublicPageRoutes(app, deps) {
  const { fail, MediaAsset, Organization, Mentor, User, Offer } = deps;
  const noCache = (res) => res.set("Cache-Control", "no-cache");

  app.get("/api/v1/cms/:type", async (req, res, next) => {
    try {
      if (!CMS_TYPES.includes(req.params.type)) return fail(res, 404, "not_found");
      const Model = deps[TYPE_INFO[req.params.type].model];
      const rows = await Model.findAll({ where: { published: true }, order: [["sortOrder", "ASC"], ["createdAt", "ASC"]] });
      const images = await imagesFor(MediaAsset, rows);
      // total counts every row (published or not): 0 means "not set up yet", so the site shows its built-in text.
      const total = await Model.count();
      noCache(res);
      res.json({ total, items: rows.map((r) => entityView(req.params.type, r, images.get(r.imageAssetId) || null)) });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/cms/:type/:slug", async (req, res, next) => {
    try {
      const { type, slug } = req.params;
      if (!CMS_TYPES.includes(type) || !SLUG_RE.test(slug) || slug.length > 64) return fail(res, 404, "not_found");
      const Model = deps[TYPE_INFO[type].model];
      const row = await Model.findOne({ where: { slug, published: true } });
      if (!row) return fail(res, 404, "not_found");
      const others = await Model.findAll({
        where: { published: true, id: { [Op.ne]: row.id } },
        order: [["sortOrder", "ASC"], ["createdAt", "ASC"]],
      });
      // Same persona first, then the rest, three at most.
      const related = [...others.filter((o) => row.persona && o.persona === row.persona), ...others.filter((o) => !(row.persona && o.persona === row.persona))].slice(0, 3);
      const images = await imagesFor(MediaAsset, [row, ...related]);
      noCache(res);
      res.json({
        item: entityView(type, row, images.get(row.imageAssetId) || null),
        related: related.map((r) => entityView(type, r, images.get(r.imageAssetId) || null)),
      });
    } catch (e) {
      next(e);
    }
  });

  // ----- organizations -------------------------------------------------------
  const orgView = (o) => ({ id: o.id, slug: o.slug || null, name: o.name, description: o.description || "", sector: o.sector || "" });
  app.get("/api/v1/organizations/:key", async (req, res, next) => {
    try {
      const key = String(req.params.key);
      const where = UUID_RE.test(key) ? { id: key } : SLUG_RE.test(key) && key.length <= 120 ? { slug: key } : null;
      const org = where ? await Organization.findOne({ where: { ...where, status: "approved" } }) : null;
      if (!org) return fail(res, 404, "not_found");
      const others = await Organization.findAll({ where: { status: "approved", id: { [Op.ne]: org.id } }, order: [["createdAt", "DESC"]], limit: 30 });
      const related = [...others.filter((o) => org.sector && o.sector === org.sector), ...others.filter((o) => !(org.sector && o.sector === org.sector))].slice(0, 3);
      noCache(res);
      res.json({ item: orgView(org), related: related.map(orgView) });
    } catch (e) {
      next(e);
    }
  });

  // ----- mentors -------------------------------------------------------------
  const mentorView = (m) => ({
    id: m.id,
    expertise: m.expertise || "",
    availability: m.availability || "",
    user: m.User ? { name: m.User.name, username: m.User.username, bio: m.User.bio || "", location: m.User.location || "" } : null,
  });
  app.get("/api/v1/mentors/:id", async (req, res, next) => {
    try {
      const include = [{ model: User, attributes: ["name", "username", "bio", "location"] }];
      const m = UUID_RE.test(req.params.id) ? await Mentor.findOne({ where: { id: req.params.id, published: true }, include }) : null;
      if (!m) return fail(res, 404, "not_found");
      const others = await Mentor.findAll({ where: { published: true, id: { [Op.ne]: m.id } }, include, limit: 3, order: [["createdAt", "DESC"]] });
      noCache(res);
      res.json({ item: mentorView(m), related: others.map(mentorView) });
    } catch (e) {
      next(e);
    }
  });

  // ----- offers --------------------------------------------------------------
  const offerView = (o) => ({
    id: o.id,
    title: o.title,
    description: o.description || "",
    terms: o.terms || "",
    quantity: o.quantity,
    remaining: Math.max(0, (o.quantity || 0) - (o.claimedCount || 0)),
    expiresAt: o.expiresAt || null,
    expired: !!(o.expiresAt && new Date(o.expiresAt) < new Date()),
  });
  app.get("/api/v1/offers/:id", async (req, res, next) => {
    try {
      const o = UUID_RE.test(req.params.id) ? await Offer.findOne({ where: { id: req.params.id, status: "published" } }) : null;
      if (!o) return fail(res, 404, "not_found");
      const others = await Offer.findAll({ where: { status: "published", id: { [Op.ne]: o.id } }, order: [["createdAt", "DESC"]], limit: 3 });
      noCache(res);
      res.json({ item: offerView(o), related: others.map(offerView) });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerPublicPageRoutes };
