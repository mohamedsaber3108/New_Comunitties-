// Member-created communities (flag communities.member_create, OFF by default).
//   POST /api/v1/communities                       signed in + verified   propose a community
//   POST /api/v1/admin/communities/:id/approve     admin+                 publish a proposed community
//   POST /api/v1/admin/communities/:id/reject      admin+                 keep it hidden, mark rejected
//
// Flag OFF: POST /api/v1/communities answers 404 not_found, exactly like before
// this feature existed (a flag row that is missing counts as OFF here, unlike
// other flags). Flag ON: the community is stored archived with reviewStatus
// "pending", so every public list, page, join and search already ignores it.
// The proposer becomes its owner and first member. An admin approves it (it
// goes live) or rejects it. Limits: 3 proposals per member per day, at most 3
// waiting at once, the admin keyword rules apply to the texts.
import { evaluateFlag } from "../flags.js";
import { checkContent, COMMUNITY_COLORS, VISIBILITIES } from "./admin-communities.js";

export const MEMBER_PENDING_MAX = 3;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function memberCreateEnabled(FeatureFlag, user) {
  const flag = await FeatureFlag.findOne({ where: { key: "communities.member_create" } });
  return !!flag && evaluateFlag(flag, user);
}

export function registerMemberCommunityRoutes(app, deps) {
  const { sequelize, Op, auth, admin, requireVerified, fail, clean, FeatureFlag, Community, Membership, CommunityRole, ContentRule, AuditLog, hasRole, communityCreateLimiter } = deps;

  const record = (req, action, id, before, after, transaction) =>
    AuditLog.create(
      {
        UserId: req.user.id,
        action,
        subjectType: "community",
        subjectId: String(id),
        details: JSON.stringify({ before: before ?? null, after: after ?? null, ip: req.ip || "", requestId: req.id || "" }),
      },
      { transaction },
    );
  const view = (c) => ({ id: c.id, slug: c.slug, nameAr: c.nameAr, nameEn: c.nameEn, visibility: c.visibility, reviewStatus: c.reviewStatus || null, archivedAt: c.archivedAt || null });

  // The flag is checked first, before the limiter, so an OFF flag costs nothing.
  const flagGate = async (req, res, next) => {
    try {
      return (await memberCreateEnabled(FeatureFlag, req.user)) ? next() : fail(res, 404, "not_found");
    } catch (e) {
      return next(e);
    }
  };

  app.post("/api/v1/communities", flagGate, auth, requireVerified, communityCreateLimiter, async (req, res, next) => {
    try {
      const b = req.body || {};
      const slug = String(b.slug ?? "").trim().toLowerCase();
      if (slug.length < 2 || slug.length > 64 || !SLUG_RE.test(slug)) return fail(res, 400, "invalid_slug");
      const nameAr = clean(b.nameAr, 80), nameEn = clean(b.nameEn, 80);
      if (nameAr.length < 2 || nameEn.length < 2) return fail(res, 400, "invalid_name");
      const descriptionAr = clean(b.descriptionAr, 600), descriptionEn = clean(b.descriptionEn, 600);
      const visibility = String(b.visibility ?? "public");
      if (!VISIBILITIES.includes(visibility)) return fail(res, 400, "invalid_visibility");
      // A member cannot pick a colour outside the palette; the first one is the default.
      const accent = COMMUNITY_COLORS.includes(String(b.accent ?? "").toLowerCase()) ? String(b.accent).toLowerCase() : COMMUNITY_COLORS[0];

      if (!hasRole(req.user, "moderator")) {
        const hit = await checkContent(ContentRule, `${nameAr} ${nameEn} ${descriptionAr} ${descriptionEn}`);
        if (hit?.action === "hold") return fail(res, 400, "content_rejected");
      }
      if (await Community.findOne({ where: { slug }, attributes: ["id"] })) return fail(res, 409, "slug_taken");

      const mine = await CommunityRole.findAll({ where: { userId: req.user.id, role: "owner" }, attributes: ["communityId"], raw: true });
      const waiting = mine.length
        ? await Community.count({ where: { id: { [Op.in]: mine.map((m) => m.communityId) }, reviewStatus: "pending" } })
        : 0;
      if (waiting >= MEMBER_PENDING_MAX) return fail(res, 429, "too_many_pending");

      let c;
      try {
        c = await sequelize.transaction(async (t) => {
          const made = await Community.create(
            { slug, nameAr, nameEn, descriptionAr, descriptionEn, accent, visibility, isOfficial: false, archivedAt: new Date(), reviewStatus: "pending" },
            { transaction: t },
          );
          await CommunityRole.create({ communityId: made.id, userId: req.user.id, role: "owner", grantedBy: req.user.id }, { transaction: t });
          await Membership.create({ CommunityId: made.id, UserId: req.user.id }, { transaction: t });
          await record(req, "propose_community", made.id, null, view(made), t);
          return made;
        });
      } catch (err) {
        if (err?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "slug_taken");
        throw err;
      }
      res.status(201).json({ item: view(c), pendingReview: true });
    } catch (e) {
      next(e);
    }
  });

  const decide = (approve) => async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.id))) return fail(res, 404, "not_found");
      const c = await Community.findByPk(req.params.id);
      if (!c) return fail(res, 404, "not_found");
      if (c.reviewStatus !== "pending") return fail(res, 409, "not_pending");
      const before = view(c);
      await sequelize.transaction(async (t) => {
        await c.update(approve ? { archivedAt: null, reviewStatus: null } : { reviewStatus: "rejected" }, { transaction: t });
        await record(req, approve ? "approve_community" : "reject_community", c.id, before, view(c), t);
      });
      res.json({ item: view(c) });
    } catch (e) {
      next(e);
    }
  };
  app.post("/api/v1/admin/communities/:id/approve", auth, admin, decide(true));
  app.post("/api/v1/admin/communities/:id/reject", auth, admin, decide(false));
}
