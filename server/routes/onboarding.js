// Onboarding wizard (/welcome), spec section 6 item 2. Migration 0027.
//   GET  /api/v1/me/onboarding              the member's status, step and pathway
//   PUT  /api/v1/me/onboarding              save progress { step 0..3, pathway? }
//   POST /api/v1/me/onboarding/complete     finished
//   POST /api/v1/me/onboarding/skip         skipped (the wizard is not shown again)
//   GET  /api/v1/me/onboarding/suggestions  communities to join, people to follow
// Joining and following use the normal endpoints (/communities/:slug/join and
// /members/:id/follow); this file only stores where the member is.
// ONBOARDING_REDIRECT=false stops the automatic redirect and the tour hold-back
// (the wizard page still works when opened); default is on.
import { Op } from "sequelize";
import { Block, Community, Follow, Membership, OnboardingProgress, User, publicUser } from "../db.js";

export const PATHWAYS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];
const STAFF = new Set(["moderator", "admin", "super_admin"]);

export const redirectEnabled = () => String(process.env.ONBOARDING_REDIRECT ?? "true").toLowerCase() !== "false";

// status: pending (never opened), in_progress, done, skipped. pending (the
// boolean) is what the app uses to send the member to /welcome: the wizard is
// still open, the redirect is on, and the account is not staff.
export function stateFromRow(row, user) {
  const status = row?.completedAt ? "done" : row?.skippedAt ? "skipped" : row && row.step > 0 ? "in_progress" : "pending";
  const open = status === "pending" || status === "in_progress";
  return {
    status,
    step: row?.step || 0,
    pathway: row?.pathway || null,
    pending: open && redirectEnabled() && !STAFF.has(user?.role),
  };
}

export async function onboardingState(user) {
  if (!user) return null;
  const row = await OnboardingProgress.findOne({ where: { UserId: user.id } });
  return stateFromRow(row, user);
}

export function registerOnboardingRoutes(app, { auth, fail, clean }) {
  const ensure = (userId) => OnboardingProgress.findOrCreate({ where: { UserId: userId }, defaults: { UserId: userId, step: 0 } }).then(([r]) => r);

  app.get("/api/v1/me/onboarding", auth, async (req, res, next) => {
    try {
      res.json(await onboardingState(req.user));
    } catch (e) {
      next(e);
    }
  });

  app.put("/api/v1/me/onboarding", auth, async (req, res, next) => {
    try {
      const body = req.body || {};
      const row = await ensure(req.user.id);
      // A finished or skipped wizard is not reopened by a stale tab.
      if (row.completedAt || row.skippedAt) return res.json(stateFromRow(row, req.user));
      const patch = {};
      if (body.step !== undefined) {
        const step = Number(body.step);
        if (!Number.isInteger(step) || step < 0 || step > 3) return fail(res, 400, "invalid_step");
        patch.step = Math.max(row.step, step);
      }
      if (body.pathway !== undefined) {
        const p = clean(body.pathway, 32);
        if (!PATHWAYS.includes(p)) return fail(res, 400, "invalid_pathway");
        patch.pathway = p;
        // The chosen pathway is also the member's persona (the same field Settings edits).
        await req.user.update({ persona: p });
      }
      await row.update(patch);
      res.json(stateFromRow(row, req.user));
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/me/onboarding/complete", auth, async (req, res, next) => {
    try {
      const row = await ensure(req.user.id);
      if (!row.completedAt) await row.update({ completedAt: new Date(), skippedAt: null, step: 3 });
      res.json(stateFromRow(row, req.user));
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/me/onboarding/skip", auth, async (req, res, next) => {
    try {
      const row = await ensure(req.user.id);
      if (!row.completedAt && !row.skippedAt) await row.update({ skippedAt: new Date() });
      res.json(stateFromRow(row, req.user));
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/me/onboarding/suggestions", auth, async (req, res, next) => {
    try {
      const me = req.user.id;
      const mine = new Set((await Membership.findAll({ where: { UserId: me }, attributes: ["CommunityId"], raw: true })).map((m) => m.CommunityId));
      const communities = await Community.findAll({
        where: { archivedAt: null, visibility: "public" },
        order: [["createdAt", "ASC"]],
        limit: 12,
      });
      // The pathway's own community comes first.
      const row = await OnboardingProgress.findOne({ where: { UserId: me } });
      const first = row?.pathway || req.user.persona;
      communities.sort((a, b) => (b.slug === first) - (a.slug === first));
      const counts = new Map();
      for (const c of communities) counts.set(c.id, await Membership.count({ where: { CommunityId: c.id } }));

      const followed = (await Follow.findAll({ where: { FollowerId: me }, attributes: ["FollowingId"], raw: true })).map((f) => f.FollowingId);
      const blocks = await Block.findAll({ where: { [Op.or]: [{ UserId: me }, { BlockedUserId: me }] }, raw: true });
      const skip = new Set([me, ...followed, ...blocks.flatMap((b) => [b.UserId, b.BlockedUserId])]);
      // Same privacy rule as the member directory: opted-in, active accounts only.
      const people = await User.findAll({
        where: { discoverable: true, isDeleted: false, status: "active", id: { [Op.notIn]: [...skip] } },
        order: [["createdAt", "DESC"]],
        limit: 12,
      });
      res.json({
        communities: communities.map((c) => ({
          slug: c.slug,
          nameAr: c.nameAr,
          nameEn: c.nameEn,
          descriptionAr: c.descriptionAr,
          descriptionEn: c.descriptionEn,
          membersCount: counts.get(c.id) || 0,
          joined: mine.has(c.id),
          hasRules: !!(c.rulesAr || c.rulesEn),
        })),
        people: people.map(publicUser).map((p) => ({ id: p.id, name: p.name, username: p.username, headline: p.headline, bio: p.bio, persona: p.persona, avatarUrl: p.avatarUrl })),
      });
    } catch (e) {
      next(e);
    }
  });
}
