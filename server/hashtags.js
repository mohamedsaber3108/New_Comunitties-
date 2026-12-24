// Hashtags, search suggestions and recent searches (round 8, P1 items 8 and
// 19-21; migration 0033). The parsing lives in src/hashtags.js (shared with
// the client).
//   GET    /api/v1/tags/trending?days=7&limit=10   most used tags of public communities
//   GET    /api/v1/tags/:tag?limit=30              published posts with that tag
//   GET    /api/v1/search/suggest?q=               short list of names/titles/tags for autocomplete
//   GET    /api/v1/me/recent-searches              my last 10 searches
//   POST   /api/v1/me/recent-searches              { q } remember one (called when a search is run)
//   DELETE /api/v1/me/recent-searches/:id          forget one
//   DELETE /api/v1/me/recent-searches              forget all
// A tag only counts when its post is published and its community is public
// and not archived (a member also sees tags of communities they joined).
import { Op } from "sequelize";
import { extractHashtags, tagKey, TAG_KEY_RE } from "../src/hashtags.js";
import { normalizeSearch, searchTokens, MAX_QUERY_LENGTH } from "./search-text.js";
import { searchWhere } from "./search.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const RECENT_MAX = 10;
const TREND_ROWS = 5000;

// Replaces the tag rows of one post. Never throws into the caller.
export async function indexPostHashtags({ PostHashtag, logger }, post, text) {
  try {
    const tags = extractHashtags(text);
    const have = await PostHashtag.findAll({ where: { PostId: post.id }, attributes: ["id", "tag"], raw: true });
    const gone = have.filter((h) => !tags.includes(h.tag)).map((h) => h.id);
    if (gone.length) await PostHashtag.destroy({ where: { id: { [Op.in]: gone } } });
    const known = new Set(have.map((h) => h.tag));
    for (const tag of tags)
      if (!known.has(tag)) await PostHashtag.create({ PostId: post.id, CommunityId: post.CommunityId, tag });
  } catch (err) {
    logger?.warn?.("hashtags.index_failed", { error: String(err) });
  }
}

export function registerHashtagRoutes(app, deps) {
  const { auth, fail, clean, User, Post, Community, Membership, PostHashtag, RecentSearch, Event, getPosts } = deps;

  // Communities whose tags this viewer may see.
  async function visibleCommunityIds(user) {
    const pub = await Community.findAll({ where: { visibility: "public", archivedAt: null }, attributes: ["id"], raw: true });
    const ids = new Set(pub.map((c) => c.id));
    if (user) {
      const mine = await Membership.findAll({ where: { UserId: user.id }, attributes: ["CommunityId"], raw: true });
      for (const m of mine) ids.add(m.CommunityId);
    }
    return [...ids];
  }

  async function countTags(rows) {
    if (!rows.length) return new Map();
    const live = new Set(
      (await Post.findAll({ where: { id: { [Op.in]: [...new Set(rows.map((r) => r.PostId))] }, status: "published" }, attributes: ["id"], raw: true })).map((p) => p.id),
    );
    const counts = new Map();
    for (const r of rows) if (live.has(r.PostId)) counts.set(r.tag, (counts.get(r.tag) || 0) + 1);
    return counts;
  }

  app.get("/api/v1/tags/trending", async (req, res, next) => {
    try {
      const days = Math.max(1, Math.min(30, Number.parseInt(req.query.days, 10) || 7));
      const limit = Math.max(1, Math.min(20, Number.parseInt(req.query.limit, 10) || 10));
      const communityIds = await visibleCommunityIds(req.user);
      if (!communityIds.length) return res.json({ days, items: [] });
      const rows = await PostHashtag.findAll({
        where: { createdAt: { [Op.gte]: new Date(Date.now() - days * 86_400_000) }, CommunityId: { [Op.in]: communityIds } },
        attributes: ["PostId", "tag"],
        order: [["createdAt", "DESC"]],
        limit: TREND_ROWS,
        raw: true,
      });
      const counts = await countTags(rows);
      const items = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, limit)
        .map(([tag, posts]) => ({ tag, posts }));
      res.json({ days, items });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/tags/:tag", async (req, res, next) => {
    try {
      const tag = tagKey(req.params.tag);
      if (!TAG_KEY_RE.test(tag)) return fail(res, 400, "invalid_tag");
      const limit = Math.max(1, Math.min(50, Number.parseInt(req.query.limit, 10) || 30));
      const communityIds = await visibleCommunityIds(req.user);
      const rows = communityIds.length
        ? await PostHashtag.findAll({ where: { tag, CommunityId: { [Op.in]: communityIds } }, attributes: ["PostId"], order: [["createdAt", "DESC"]], limit: 300, raw: true })
        : [];
      const items = rows.length ? await getPosts({ id: { [Op.in]: rows.map((r) => r.PostId) } }, req.user, limit) : [];
      res.json({ tag, items });
    } catch (e) {
      next(e);
    }
  });

  // ---- suggestions -------------------------------------------------------
  // Prefix matches only, a few of each kind, no private data: public member
  // names (discoverable accounts), event titles, tag names. Needs 2+ characters.
  app.get("/api/v1/search/suggest", async (req, res, next) => {
    try {
      const raw = clean(req.query.q, MAX_QUERY_LENGTH);
      const tokens = searchTokens(raw);
      if (tokens.join(" ").length < 2) return res.json({ items: [] });
      const items = [];
      if (raw.startsWith("#") || raw.length >= 2) {
        const prefix = tagKey(raw);
        if (prefix.length >= 2 && TAG_KEY_RE.test(prefix)) {
          const communityIds = await visibleCommunityIds(req.user);
          const rows = communityIds.length
            ? await PostHashtag.findAll({
                where: { tag: { [Op.like]: `${prefix.replace(/[%_]/g, "_")}%` }, CommunityId: { [Op.in]: communityIds } },
                attributes: ["PostId", "tag"],
                limit: 500,
                raw: true,
              })
            : [];
          const counts = await countTags(rows.filter((r) => r.tag.startsWith(prefix)));
          for (const [tag, n] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)) items.push({ type: "tag", text: `#${tag}`, href: `/tags/${encodeURIComponent(tag)}`, count: n });
        }
      }
      if (!raw.startsWith("#")) {
        const [members, events] = await Promise.all([
          User.findAll({
            where: { discoverable: true, isDeleted: false, status: "active", ...searchWhere("User", tokens) },
            attributes: ["id", "name", "username"],
            order: [["createdAt", "DESC"]],
            limit: 4,
          }),
          Event.findAll({ where: { status: "published", ...searchWhere("Event", tokens) }, attributes: ["id", "title"], order: [["createdAt", "DESC"]], limit: 3 }),
        ]);
        for (const m of members) items.push({ type: "member", text: m.name, href: `/members/${m.username || m.id}` });
        for (const ev of events) items.push({ type: "event", text: ev.title, href: `/events/${ev.id}` });
      }
      res.json({ items: items.slice(0, 8) });
    } catch (e) {
      next(e);
    }
  });

  // ---- recent searches ---------------------------------------------------
  app.get("/api/v1/me/recent-searches", auth, async (req, res, next) => {
    try {
      const rows = await RecentSearch.findAll({ where: { UserId: req.user.id }, order: [["updatedAt", "DESC"]], limit: RECENT_MAX });
      res.json({ items: rows.map((r) => ({ id: r.id, q: r.query })) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/me/recent-searches", auth, async (req, res, next) => {
    try {
      const q = clean(req.body?.q, MAX_QUERY_LENGTH);
      const key = normalizeSearch(q).slice(0, 100);
      if (key.length < 2) return fail(res, 400, "invalid_query");
      const [row, created] = await RecentSearch.findOrCreate({ where: { UserId: req.user.id, queryKey: key }, defaults: { UserId: req.user.id, query: q, queryKey: key } });
      if (!created) await RecentSearch.update({ query: q }, { where: { id: row.id } }); // bumps updatedAt
      const all = await RecentSearch.findAll({ where: { UserId: req.user.id }, order: [["updatedAt", "DESC"]], attributes: ["id"] });
      const extra = all.slice(RECENT_MAX).map((r) => r.id);
      if (extra.length) await RecentSearch.destroy({ where: { id: { [Op.in]: extra } } });
      res.status(created ? 201 : 200).json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/me/recent-searches/:id", auth, async (req, res, next) => {
    try {
      if (!UUID_RE.test(req.params.id)) return fail(res, 404, "not_found");
      const n = await RecentSearch.destroy({ where: { id: req.params.id, UserId: req.user.id } });
      res.json({ ok: true, removed: n });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/me/recent-searches", auth, async (req, res, next) => {
    try {
      const n = await RecentSearch.destroy({ where: { UserId: req.user.id } });
      res.json({ ok: true, removed: n });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerHashtagRoutes, indexPostHashtags };
