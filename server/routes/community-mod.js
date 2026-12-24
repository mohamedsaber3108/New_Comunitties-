// Group-scoped moderation (round 8, P1 item 10). A member who holds a
// CommunityRole (owner or moderator, migration 0020) of ONE community can work
// the report queue and hide or restore posts of THAT community, without any
// site-wide role. Every route checks the role for the community in the URL
// (canModerateIn) and then checks that the report or post really belongs to
// that community, so a moderator of A can neither use B's URL nor pass B's
// post id under A's URL. Site moderators and above pass in every community.
//   GET   /api/v1/me/mod-communities                      communities I moderate
//   GET   /api/v1/communities/:slug/mod/reports           open reports on this community's posts
//   PATCH /api/v1/communities/:slug/mod/reports/:id       { status: resolved|dismissed }
//   POST  /api/v1/communities/:slug/mod/posts/:id         { action: hide|restore }
// Reporters are never named here; the site-wide queue keeps that view for staff.
import { Op } from "sequelize";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerCommunityModRoutes(app, deps) {
  const { auth, fail, audit, hasRole, canModerateIn, Community, CommunityRole, Post, Report } = deps;

  // Loads the community from the URL and requires moderation rights in it.
  async function scope(req, res) {
    const c = await Community.findOne({ where: { slug: String(req.params.slug || "").slice(0, 64) } });
    if (!c) {
      fail(res, 404, "not_found");
      return null;
    }
    if (!(await canModerateIn(req.user, c.id))) {
      fail(res, 403, "forbidden");
      return null;
    }
    return c;
  }

  app.get("/api/v1/me/mod-communities", auth, async (req, res, next) => {
    try {
      const where = hasRole(req.user, "moderator") ? {} : { id: { [Op.in]: (await CommunityRole.findAll({ where: { userId: req.user.id }, attributes: ["communityId"], raw: true })).map((r) => r.communityId) } };
      const rows = await Community.findAll({ where, attributes: ["id", "slug", "nameAr", "nameEn"], order: [["slug", "ASC"]], limit: 200 });
      res.json({ items: rows.map((c) => ({ slug: c.slug, nameAr: c.nameAr, nameEn: c.nameEn })) });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/communities/:slug/mod/reports", auth, async (req, res, next) => {
    try {
      const c = await scope(req, res);
      if (!c) return;
      const posts = await Post.findAll({ where: { CommunityId: c.id }, attributes: ["id"], order: [["createdAt", "DESC"]], limit: 1000, raw: true });
      const reports = posts.length
        ? await Report.findAll({ where: { status: "open", PostId: { [Op.in]: posts.map((p) => p.id) } }, order: [["createdAt", "DESC"]], limit: 100 })
        : [];
      const bodies = new Map((reports.length ? await Post.findAll({ where: { id: { [Op.in]: reports.map((r) => r.PostId) } }, attributes: ["id", "body", "status"] }) : []).map((p) => [p.id, p]));
      res.json({
        items: reports.map((r) => ({
          id: r.id,
          postId: r.PostId,
          reason: r.reason,
          createdAt: r.createdAt,
          postBody: String(bodies.get(r.PostId)?.body || "").slice(0, 300),
          postStatus: bodies.get(r.PostId)?.status || null,
        })),
      });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/communities/:slug/mod/reports/:id", auth, async (req, res, next) => {
    try {
      const c = await scope(req, res);
      if (!c) return;
      const status = req.body?.status;
      if (!["resolved", "dismissed"].includes(status)) return fail(res, 400, "invalid_status");
      if (!UUID_RE.test(String(req.params.id))) return fail(res, 404, "not_found");
      const r = await Report.findByPk(req.params.id);
      const post = r ? await Post.findByPk(r.PostId, { attributes: ["id", "CommunityId"] }) : null;
      // A report on another community's post looks the same as a missing one.
      if (!r || !post || post.CommunityId !== c.id) return fail(res, 404, "not_found");
      await r.update({ status });
      await audit(req, "community_review_report", "report", r.id, `${c.slug}:${status}`);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/communities/:slug/mod/posts/:id", auth, async (req, res, next) => {
    try {
      const c = await scope(req, res);
      if (!c) return;
      const action = req.body?.action;
      if (!["hide", "restore"].includes(action)) return fail(res, 400, "invalid_action");
      if (!UUID_RE.test(String(req.params.id))) return fail(res, 404, "not_found");
      const post = await Post.findByPk(req.params.id);
      if (!post || post.CommunityId !== c.id) return fail(res, 404, "not_found");
      const from = action === "hide" ? ["published", "held"] : ["hidden", "held"];
      if (!from.includes(post.status)) return fail(res, 409, "invalid_state");
      const to = action === "hide" ? "hidden" : "published";
      const [n] = await Post.update({ status: to }, { where: { id: post.id, status: post.status } });
      if (!n) return fail(res, 409, "state_changed");
      await audit(req, `community_${action}_post`, "post", post.id, `${c.slug}:${post.status}->${to}`);
      res.json({ ok: true, status: to });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerCommunityModRoutes };
