// -------------------------------------------------------------------------
// Threaded comments, comment reactions and drafts (spec section 10, features
// 2 and 4; migration 0030_engagement).
//
//   GET    /posts/:id/comments?parent=root|<commentId>&after=<cursor>&limit=   one page of a thread level
//   PUT    /comments/:id/reaction            like a comment (same model as posts)
//   DELETE /comments/:id/reaction
//   GET    /drafts?context=                  my draft for one composer context
//   PUT    /drafts                           { context, body } auto-save (upsert)
//   DELETE /drafts?context=                  discard (also done on publish)
//
// Thread rules in one place (see threadView):
//   - depth is 1 (top level) to 3; a reply to a depth-3 comment is stored as a
//     sibling at depth 3 (the client prefixes an @mention of who it answers).
//   - A comment with status hidden or held hides its whole subtree from view,
//     but the replies are kept and come back when it is released.
//   - A deleted comment keeps its place as a "deleted" placeholder while it has
//     visible replies; with none, it is not listed at all.
//   - Counts only include comments a reader can see.
//   - The page cursor is the last item's (createdAt, id), so it stays stable
//     when comments are added, hidden or deleted between pages.
// -------------------------------------------------------------------------
import { parseRich } from "../../src/richText.js";

export const MAX_DEPTH = 3;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DRAFT_CONTEXT_RE = /^(post:[a-z0-9-]{1,64}|reply:[0-9a-f-]{36}(:[0-9a-f-]{36})?|comment:[0-9a-f-]{36})$/;
export const MAX_DRAFT_CHARS = 20000;
export const MAX_DRAFTS = 30;
const ROW_CAP = 2000;

// rows: [{ id, parentCommentId, status }]. Returns Maps keyed by comment id:
//   live      comment is published and no ancestor is hidden or held
//   shown     live, or a deleted placeholder that has live replies
//   replies   number of live comments below it (all levels)
export function threadView(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const hiddenMemo = new Map();
  const hiddenChain = (r, guard = 0) => {
    if (hiddenMemo.has(r.id)) return hiddenMemo.get(r.id);
    let v = r.status === "hidden" || r.status === "held";
    if (!v && r.parentCommentId && guard < 50) {
      const parent = byId.get(r.parentCommentId);
      if (parent) v = hiddenChain(parent, guard + 1);
    }
    hiddenMemo.set(r.id, v);
    return v;
  };
  const live = new Set();
  const replies = new Map(rows.map((r) => [r.id, 0]));
  for (const r of rows) {
    if (r.status !== "published" || hiddenChain(r)) continue;
    live.add(r.id);
    let p = r.parentCommentId ? byId.get(r.parentCommentId) : null;
    for (let i = 0; p && i < 50; i++) {
      replies.set(p.id, (replies.get(p.id) || 0) + 1);
      p = p.parentCommentId ? byId.get(p.parentCommentId) : null;
    }
  }
  const shown = new Set(live);
  for (const r of rows)
    if (r.status === "deleted" && !hiddenChain(r) && replies.get(r.id) > 0) shown.add(r.id);
  return { live, shown, replies };
}

export async function loadThreadRows(Comment, Op, postIds) {
  return Comment.findAll({
    where: { PostId: { [Op.in]: postIds } },
    attributes: ["id", "PostId", "parentCommentId", "status", "UserId", "createdAt", "depth"],
    order: [["createdAt", "ASC"], ["id", "ASC"]],
    limit: ROW_CAP,
    raw: true,
  });
}

// Number of comments a reader sees on each post (published and not under a
// hidden or held ancestor). One cheap grouped query finds the posts that have
// any hidden or held comment; only those need the per-comment walk.
export async function visibleCommentCounts({ Comment, Op, sequelize }, postIds, counted) {
  const out = new Map(counted);
  if (!postIds.length) return out;
  const flagged = await Comment.findAll({
    attributes: ["PostId", [sequelize.fn("COUNT", sequelize.col("id")), "n"]],
    where: { PostId: { [Op.in]: postIds }, status: { [Op.in]: ["hidden", "held"] } },
    group: ["PostId"],
    raw: true,
  });
  for (const f of flagged) {
    const rows = await loadThreadRows(Comment, Op, [f.PostId]);
    out.set(f.PostId, threadView(rows).live.size);
  }
  return out;
}

export const encodeCursor = (row) =>
  Buffer.from(`${new Date(row.createdAt).toISOString()}|${row.id}`).toString("base64url");
export function decodeCursor(v) {
  if (typeof v !== "string" || !v || v.length > 200) return null;
  try {
    const [iso, id] = Buffer.from(v, "base64url").toString("utf8").split("|");
    const t = Date.parse(iso);
    if (!Number.isFinite(t) || !UUID_RE.test(id || "")) return null;
    return { t, id };
  } catch {
    return null;
  }
}

// One comment as clients see it. `reactions`: Map id -> count; `mine`: Set of ids.
export function commentItem(c, { replies, reactions, mine, viewer }) {
  const deleted = c.status === "deleted";
  return {
    id: c.id,
    parentCommentId: c.parentCommentId || null,
    depth: c.depth || 1,
    body: deleted ? "" : c.body,
    bodyRich: deleted ? null : parseRich(c.bodyRich, 5000),
    createdAt: c.createdAt,
    editedAt: deleted ? null : c.editedAt || null,
    author: deleted ? null : c.User ? { id: c.User.id, name: c.User.name, username: c.User.username } : null,
    deleted,
    replyCount: replies?.get(c.id) || 0,
    reactionsCount: reactions?.get(c.id) || 0,
    liked: !!mine?.has(c.id),
    own: !!viewer && !deleted && c.UserId === viewer.id,
  };
}

export async function reactionMaps({ CommentReaction, Op, sequelize }, ids, viewer) {
  const reactions = new Map();
  const mine = new Set();
  if (!ids.length) return { reactions, mine };
  const counts = await CommentReaction.findAll({
    attributes: ["CommentId", [sequelize.fn("COUNT", sequelize.col("id")), "n"]],
    where: { CommentId: { [Op.in]: ids } },
    group: ["CommentId"],
    raw: true,
  });
  for (const r of counts) reactions.set(r.CommentId, Number(r.n));
  if (viewer) {
    const m = await CommentReaction.findAll({
      attributes: ["CommentId"],
      where: { UserId: viewer.id, CommentId: { [Op.in]: ids } },
      raw: true,
    });
    for (const r of m) mine.add(r.CommentId);
  }
  return { reactions, mine };
}

export function registerEngagementRoutes(app, deps) {
  const { Op, sequelize, auth, requireVerified, fail, clean, Post, Comment, CommentReaction, Draft, User, restriction, restrictedBody, ModerationAction, blocked } = deps;

  async function readablePost(req) {
    if (!UUID_RE.test(String(req.params.id || ""))) return null;
    const p = await Post.findOne({ where: { id: req.params.id, status: "published" } });
    if (!p) return null;
    if (req.user && (await blocked(req.user.id, p.UserId))) return null;
    return p;
  }

  app.get("/api/v1/posts/:id/comments", async (req, res, next) => {
    try {
      const p = await readablePost(req);
      if (!p) return fail(res, 404, "not_found");
      const limit = Math.max(1, Math.min(50, Number.parseInt(req.query.limit, 10) || 20));
      const parent = typeof req.query.parent === "string" && req.query.parent !== "root" ? req.query.parent : null;
      if (parent && !UUID_RE.test(parent)) return fail(res, 400, "invalid_parent");
      const rows = await loadThreadRows(Comment, Op, [p.id]);
      const view = threadView(rows);
      if (parent && !view.shown.has(parent)) return fail(res, 404, "not_found");
      let level = rows.filter((r) => (r.parentCommentId || null) === parent && view.shown.has(r.id));
      const total = level.length;
      if (req.query.after) {
        const cur = decodeCursor(req.query.after);
        if (!cur) return fail(res, 400, "invalid_cursor");
        // Strictly after the cursor's (createdAt, id): stable under inserts and removals.
        level = level.filter((r) => {
          const t = new Date(r.createdAt).getTime();
          return t > cur.t || (t === cur.t && r.id > cur.id);
        });
      }
      const page = level.slice(0, limit);
      const more = level.length > page.length;
      const full = page.length
        ? await Comment.findAll({
            where: { id: { [Op.in]: page.map((r) => r.id) } },
            include: [{ model: User, attributes: ["id", "name", "username"] }],
          })
        : [];
      const byId = new Map(full.map((c) => [c.id, c]));
      const { reactions, mine } = await reactionMaps({ CommentReaction, Op, sequelize }, page.map((r) => r.id), req.user);
      const items = page
        .map((r) => byId.get(r.id))
        .filter(Boolean)
        .map((c) => commentItem(c, { replies: view.replies, reactions, mine, viewer: req.user }));
      res.json({
        items,
        total,
        hasMore: more,
        nextAfter: more ? encodeCursor(page[page.length - 1]) : null,
        count: view.live.size,
      });
    } catch (e) {
      next(e);
    }
  });

  async function reactionTarget(req) {
    if (!UUID_RE.test(String(req.params.id || ""))) return null;
    const c = await Comment.findOne({ where: { id: req.params.id, status: "published" } });
    if (!c) return null;
    const p = await Post.findOne({ where: { id: c.PostId, status: "published" } });
    if (!p) return null;
    if (await blocked(req.user.id, p.UserId)) return null;
    const rows = await loadThreadRows(Comment, Op, [p.id]);
    if (!threadView(rows).live.has(c.id)) return null;
    return { c, p };
  }
  const countOf = (CommentId) => CommentReaction.count({ where: { CommentId } });

  app.put("/api/v1/comments/:id/reaction", auth, requireVerified, async (req, res, next) => {
    try {
      const t = await reactionTarget(req);
      if (!t) return fail(res, 404, "not_found");
      // A ban stops reactions in that community; a mute does not (as for posts).
      const banned = await restriction(ModerationAction, Op, req.user.id, { kinds: ["ban"], communityId: t.p.CommunityId });
      if (banned) return res.status(403).json(restrictedBody(banned));
      await CommentReaction.findOrCreate({ where: { CommentId: t.c.id, UserId: req.user.id } });
      res.json({ liked: true, reactionsCount: await countOf(t.c.id) });
    } catch (e) {
      next(e);
    }
  });
  app.delete("/api/v1/comments/:id/reaction", auth, async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.id || ""))) return fail(res, 404, "not_found");
      await CommentReaction.destroy({ where: { CommentId: req.params.id, UserId: req.user.id } });
      res.json({ liked: false, reactionsCount: await countOf(req.params.id) });
    } catch (e) {
      next(e);
    }
  });

  // ---- drafts --------------------------------------------------------------
  const ctxOf = (v) => (typeof v === "string" && DRAFT_CONTEXT_RE.test(v) ? v : null);
  app.get("/api/v1/drafts", auth, async (req, res, next) => {
    try {
      const context = ctxOf(req.query.context);
      if (!context) return fail(res, 400, "invalid_context");
      const d = await Draft.findOne({ where: { UserId: req.user.id, context } });
      res.json({ draft: d ? { context, body: d.body, updatedAt: d.updatedAt } : null });
    } catch (e) {
      next(e);
    }
  });
  app.put("/api/v1/drafts", auth, async (req, res, next) => {
    try {
      const context = ctxOf(req.body?.context);
      if (!context) return fail(res, 400, "invalid_context");
      // The body is the composer's own JSON ({ text } or { rich }); it is only
      // stored and returned to its owner, never rendered from here.
      const body = clean(typeof req.body?.body === "string" ? req.body.body : "", MAX_DRAFT_CHARS);
      if (!body) {
        await Draft.destroy({ where: { UserId: req.user.id, context } });
        return res.json({ ok: true, saved: false });
      }
      const [d, created] = await Draft.findOrCreate({ where: { UserId: req.user.id, context }, defaults: { body } });
      if (!created) await d.update({ body });
      if (created) {
        const all = await Draft.findAll({ where: { UserId: req.user.id }, order: [["updatedAt", "DESC"]], attributes: ["id"] });
        const extra = all.slice(MAX_DRAFTS).map((x) => x.id);
        if (extra.length) await Draft.destroy({ where: { id: { [Op.in]: extra } } });
      }
      res.json({ ok: true, saved: true });
    } catch (e) {
      next(e);
    }
  });
  app.delete("/api/v1/drafts", auth, async (req, res, next) => {
    try {
      const context = ctxOf(req.query.context);
      if (!context) return fail(res, 400, "invalid_context");
      await Draft.destroy({ where: { UserId: req.user.id, context } });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerEngagementRoutes, threadView, MAX_DEPTH };
