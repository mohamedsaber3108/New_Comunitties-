// Community detail tabs (spec section 6 item 3). Migration 0027.
//   GET /api/v1/communities/:slug/members            paginated member list, same privacy rules as /members
//   GET /api/v1/communities/:slug/rule-acceptances   admin+: who accepted the current rules
// Posts, events and About come from /posts?community=, /events?community= and
// /communities/:slug. A private community answers 404 to anyone who is not a
// member or staff, on every one of these routes.
import crypto from "node:crypto";
import { Op } from "sequelize";
import { Block, Community, CommunityRuleAcceptance, Membership, User, publicUser, sequelize } from "../db.js";

const STAFF = new Set(["moderator", "admin", "super_admin"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// sha256 of the rules text in both languages: a changed text is a new hash.
export const rulesHash = (c) =>
  crypto.createHash("sha256").update(`${c.rulesAr || ""}\n---\n${c.rulesEn || ""}`).digest("hex");

export async function canSeeCommunity(c, user, joined) {
  if (c.visibility !== "private") return true;
  if (!user) return false;
  if (STAFF.has(user.role)) return true;
  if (joined !== undefined) return !!joined;
  return !!(await Membership.findOne({ where: { CommunityId: c.id, UserId: user.id } }));
}

export function registerCommunityPageRoutes(app, { auth, admin, fail }) {
  app.get("/api/v1/communities/:slug/members", async (req, res, next) => {
    try {
      const c = await Community.findOne({ where: { slug: String(req.params.slug), archivedAt: null } });
      if (!c || !(await canSeeCommunity(c, req.user))) return fail(res, 404, "not_found");
      const pageSize = Math.min(48, Math.max(1, Number.parseInt(req.query.limit, 10) || 24));
      // Only opted-in, active accounts, never people who blocked you or whom you blocked.
      const and = [
        { discoverable: true, isDeleted: false, status: "active" },
        { id: { [Op.in]: sequelize.literal(`(SELECT "UserId" FROM "${Membership.tableName}" WHERE "CommunityId" = ${sequelize.escape(c.id)})`) } },
      ];
      if (req.user) {
        const blocks = await Block.findAll({ where: { [Op.or]: [{ UserId: req.user.id }, { BlockedUserId: req.user.id }] } });
        const ids = blocks.flatMap((b) => [b.UserId, b.BlockedUserId]);
        if (ids.length) and.push({ id: { [Op.notIn]: ids } });
      }
      if (req.query.cursor) {
        let cur;
        try {
          cur = JSON.parse(Buffer.from(String(req.query.cursor), "base64url").toString());
        } catch {
          cur = null;
        }
        const at = new Date(cur?.[0]);
        if (!Array.isArray(cur) || !UUID_RE.test(String(cur[1])) || Number.isNaN(at.getTime())) return fail(res, 400, "invalid_cursor");
        and.push({ [Op.or]: [{ createdAt: { [Op.lt]: at } }, { [Op.and]: [{ createdAt: at }, { id: { [Op.lt]: cur[1] } }] }] });
      }
      const rows = await User.findAll({ where: { [Op.and]: and }, order: [["createdAt", "DESC"], ["id", "DESC"]], limit: pageSize + 1 });
      const hasMore = rows.length > pageSize;
      rows.splice(pageSize);
      const last = rows.at(-1);
      const nextCursor = hasMore ? Buffer.from(JSON.stringify([new Date(last.createdAt).toISOString(), last.id])).toString("base64url") : null;
      res.json({
        items: rows.map(publicUser).map((p) => ({ id: p.id, name: p.name, username: p.username, headline: p.headline, bio: p.bio, persona: p.persona, avatarUrl: p.avatarUrl })),
        hasMore,
        nextCursor,
        total: await Membership.count({ where: { CommunityId: c.id } }),
      });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/communities/:slug/rule-acceptances", auth, admin, async (req, res, next) => {
    try {
      const c = await Community.findOne({ where: { slug: String(req.params.slug) } });
      if (!c) return fail(res, 404, "not_found");
      const hash = rulesHash(c);
      const rows = await CommunityRuleAcceptance.findAll({ where: { CommunityId: c.id }, order: [["acceptedAt", "DESC"]], limit: 100 });
      res.json({
        hasRules: !!(c.rulesAr || c.rulesEn),
        current: rows.filter((r) => r.rulesHash === hash).length,
        outdated: rows.filter((r) => r.rulesHash !== hash).length,
        items: rows.map((r) => ({ userId: r.UserId, acceptedAt: r.acceptedAt, current: r.rulesHash === hash })),
      });
    } catch (e) {
      next(e);
    }
  });
}
