// Admin community management, per-community roles, the global content queue
// and keyword/link filter rules (spec section 7, items 7 and 8; migration 0020).
//   GET    /api/v1/admin/communities                   admin+   list, archived too
//   POST   /api/v1/admin/communities                   admin+   create
//   PATCH  /api/v1/admin/communities/:id               admin+   edit (slug is fixed)
//   POST   /api/v1/admin/communities/:id/archive       admin+   archive (data is kept)
//   POST   /api/v1/admin/communities/:id/unarchive     admin+   restore
//   GET    /api/v1/admin/communities/:id/roles         admin+ or that community's owner
//   POST   /api/v1/admin/communities/:id/roles         same     grant {userId, role}
//   DELETE /api/v1/admin/communities/:id/roles/:userId same     revoke
//   GET    /api/v1/admin/content                       moderator+  global queue (filters, pages)
//   POST   /api/v1/admin/content/bulk                  moderator+  hide|unhide|delete, max 50
//   GET/POST/PATCH/DELETE /api/v1/admin/content-rules  admin+   keyword / link rules
//   POST   /api/v1/admin/content-rules/test            admin+   which rules a sample text would hit
// Every write is audited with before/after, IP and request id (JSON in details).
import { release } from "../entitlements.js";
import { Op } from "sequelize";
import { COMMUNITY_ROLES } from "../db.js";
import { checkSecondFactor } from "../mfa.js";
import { normalizeSearch, searchTokens, escapeLike, LIKE_ESCAPE } from "../search-text.js";

export const BULK_MAX = 50;
export const PAGE_MAX = 50;
export const RULE_MAX = 200;
export const COMMUNITY_COLORS = ["#d65b39", "#4c7295", "#7055a3", "#539780", "#b8860b", "#c2477f", "#2f8f9d", "#5c6773"];
export const VISIBILITIES = ["public", "private"];
export const CONTENT_STATUSES = ["published", "hidden", "held", "deleted"];
const RULE_KINDS = ["keyword", "link-domain"];
const RULE_LANGS = ["ar", "en", "any"];
const RULE_ACTIONS = ["hold", "flag"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/;

// ---------------------------------------------------------------------------
// Rule matching (pure functions, used by the post and comment create routes).
// ---------------------------------------------------------------------------
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g;
const fold = (text) =>
  normalizeSearch(String(text ?? "").replace(INVISIBLE, ""))
    .replace(/\[\.\]|\(\.\)|。|｡/g, ".");
const hasArabic = (s) => /[\u0600-\u06FF]/.test(s);
const hasLatin = (s) => /[a-z]/i.test(s);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "https://www.Example.com/path" -> "example.com"; "" when it is not a domain.
export function normalizeDomain(v) {
  const d = fold(v)
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:\s]/)[0]
    .replace(/\.$/, "");
  return DOMAIN_RE.test(d) ? d : "";
}

export function extractHosts(text) {
  const out = new Set();
  const re = /(?:^|[^a-z0-9-])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24})(?![a-z0-9-])/g;
  for (const m of fold(text).matchAll(re)) out.add(m[1].replace(/^www\./, ""));
  return [...out];
}

function ruleApplies(rule, text) {
  if (rule.language === "ar") return hasArabic(text);
  if (rule.language === "en") return hasLatin(text);
  return true;
}

export function ruleMatches(rule, text, hosts) {
  if (!ruleApplies(rule, text)) return false;
  if (rule.kind === "link-domain") {
    const d = normalizeDomain(rule.pattern);
    return !!d && hosts.some((h) => h === d || h.endsWith("." + d));
  }
  const k = fold(rule.pattern);
  if (k.length < 2) return false;
  const t = fold(text);
  // Latin words match on word boundaries ("ass" is not "class"); Arabic
  // keywords match as a substring because prefixes attach to the word.
  if (/^[a-z0-9 ]+$/.test(k)) return new RegExp(`(?<![a-z0-9])${escapeRe(k)}(?![a-z0-9])`).test(t);
  return t.includes(k);
}

// First matching rule, "hold" before "flag"; null when none matches.
export function matchRules(rules, text) {
  const t = fold(text);
  const hosts = extractHosts(text);
  let flag = null;
  for (const r of rules) {
    if (!ruleMatches(r, t, hosts)) continue;
    if (r.action === "hold") return { action: "hold", rule: r };
    flag ||= { action: "flag", rule: r };
  }
  return flag;
}

export async function checkContent(ContentRule, text) {
  const rules = await ContentRule.findAll({ order: [["createdAt", "ASC"]], limit: RULE_MAX });
  return rules.length ? matchRules(rules, text) : null;
}

// Site moderators and above, or an owner/moderator of THAT community.
export function makeCanModerateIn({ CommunityRole, hasRole }) {
  return async (user, communityId) => {
    if (!user) return false;
    if (hasRole(user, "moderator")) return true;
    if (!communityId) return false;
    return !!(await CommunityRole.findOne({ where: { communityId, userId: user.id }, attributes: ["id"] }));
  };
}

// ---------------------------------------------------------------------------
export function registerAdminCommunityRoutes(app, deps) {
  const {
    sequelize, auth, admin, moderator, fail, clean, hasRole, denyStaff, moderationLimiter,
    User, Community, Membership, Post, Comment, MediaAsset, Report, AuditLog, CommunityRole, ContentRule,
  } = deps;
  const canModerateIn = makeCanModerateIn({ CommunityRole, hasRole });

  const writesOnly = (req, res, next) => (req.method === "GET" ? next() : moderationLimiter(req, res, next));
  for (const p of ["communities", "content", "content-rules"]) app.use(`/api/v1/admin/${p}`, writesOnly);

  // Audit with before/after, IP and request id. Written in the caller's transaction.
  const record = (req, action, type, id, before, after, transaction) =>
    AuditLog.create(
      {
        UserId: req.user.id,
        action,
        subjectType: type,
        subjectId: String(id),
        details: JSON.stringify({ before: before ?? null, after: after ?? null, ip: req.ip || "", requestId: req.id || "" }),
      },
      transaction ? { transaction } : undefined,
    );

  const idOk = (v) => typeof v === "string" && UUID_RE.test(v);

  // ----- communities -------------------------------------------------------
  const communityView = (c, extra = {}) => ({
    id: c.id,
    slug: c.slug,
    nameAr: c.nameAr,
    nameEn: c.nameEn,
    descriptionAr: c.descriptionAr || "",
    descriptionEn: c.descriptionEn || "",
    rulesAr: c.rulesAr || "",
    rulesEn: c.rulesEn || "",
    accent: c.accent,
    coverAssetId: c.coverAssetId || null,
    visibility: c.visibility || "public",
    archivedAt: c.archivedAt || null,
    reviewStatus: c.reviewStatus || null,
    ...extra,
  });

  // Validated fields from a body. `partial` keeps only the keys that were sent.
  async function readCommunity(body, partial, current) {
    const out = {};
    const has = (k) => Object.hasOwn(body, k);
    const text = (k, max, min = 0) => {
      if (!has(k) && partial) return true;
      const v = clean(body[k], max);
      if (v.length < min) return false;
      out[k] = v;
      return true;
    };
    if (!text("nameAr", 80, 2) || !text("nameEn", 80, 2)) return { error: "invalid_name" };
    if (!text("descriptionAr", 600) || !text("descriptionEn", 600)) return { error: "invalid_description" };
    if (!text("rulesAr", 4000) || !text("rulesEn", 4000)) return { error: "invalid_rules" };
    if (has("accent") || !partial) {
      const a = String(body.accent ?? COMMUNITY_COLORS[0]).toLowerCase();
      if (!COMMUNITY_COLORS.includes(a) && a !== String(current?.accent || "").toLowerCase()) return { error: "invalid_color" };
      out.accent = a;
    }
    if (has("visibility") || !partial) {
      const v = String(body.visibility ?? "public");
      if (!VISIBILITIES.includes(v)) return { error: "invalid_visibility" };
      out.visibility = v;
    }
    if (has("coverAssetId")) {
      if (body.coverAssetId === null || body.coverAssetId === "") out.coverAssetId = null;
      else {
        if (!idOk(body.coverAssetId) || !(await MediaAsset.findByPk(body.coverAssetId, { attributes: ["id"] })))
          return { error: "invalid_cover" };
        out.coverAssetId = body.coverAssetId;
      }
    }
    return { out };
  }

  const memberCounts = async (ids) => {
    const m = new Map();
    if (!ids.length) return m;
    const rows = await Membership.findAll({
      attributes: ["CommunityId", [sequelize.fn("COUNT", sequelize.col("id")), "n"]],
      where: { CommunityId: { [Op.in]: ids } },
      group: ["CommunityId"],
      raw: true,
    });
    for (const r of rows) m.set(r.CommunityId, Number(r.n));
    return m;
  };

  app.get("/api/v1/admin/communities", auth, admin, async (req, res, next) => {
    try {
      const rows = await Community.findAll({ order: [["createdAt", "ASC"]] });
      const counts = await memberCounts(rows.map((c) => c.id));
      res.json({ colors: COMMUNITY_COLORS, items: rows.map((c) => communityView(c, { members: counts.get(c.id) || 0 })) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/communities", auth, admin, async (req, res, next) => {
    try {
      const slug = String(req.body.slug ?? "").trim().toLowerCase();
      if (slug.length < 2 || slug.length > 64 || !SLUG_RE.test(slug)) return fail(res, 400, "invalid_slug");
      const r = await readCommunity(req.body, false);
      if (r.error) return fail(res, 400, r.error);
      if (await Community.findOne({ where: { slug }, attributes: ["id"] })) return fail(res, 409, "slug_taken");
      let c;
      try {
        c = await sequelize.transaction(async (t) => {
          const made = await Community.create({ slug, ...r.out, isOfficial: false }, { transaction: t });
          await record(req, "create_community", "community", made.id, null, communityView(made), t);
          return made;
        });
      } catch (err) {
        if (err?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "slug_taken");
        throw err;
      }
      res.status(201).json({ item: communityView(c) });
    } catch (e) {
      next(e);
    }
  });

  async function loadCommunity(req, res) {
    if (!idOk(req.params.id)) return fail(res, 404, "not_found"), null;
    const c = await Community.findByPk(req.params.id);
    if (!c) return fail(res, 404, "not_found"), null;
    return c;
  }

  app.patch("/api/v1/admin/communities/:id", auth, admin, async (req, res, next) => {
    try {
      const c = await loadCommunity(req, res);
      if (!c) return;
      if (Object.hasOwn(req.body, "slug") && String(req.body.slug).toLowerCase() !== c.slug) return fail(res, 400, "slug_immutable");
      const r = await readCommunity(req.body, true, c);
      if (r.error) return fail(res, 400, r.error);
      const before = communityView(c);
      await sequelize.transaction(async (t) => {
        await c.update(r.out, { transaction: t });
        await record(req, "update_community", "community", c.id, before, communityView(c), t);
      });
      res.json({ item: communityView(c) });
    } catch (e) {
      next(e);
    }
  });

  const setArchived = (archive) => async (req, res, next) => {
    try {
      const c = await loadCommunity(req, res);
      if (!c) return;
      if (!!c.archivedAt === archive) return fail(res, 409, archive ? "already_archived" : "not_archived");
      // A proposed community goes live only through /approve.
      if (!archive && c.reviewStatus) return fail(res, 409, "review_pending");
      const before = communityView(c);
      await sequelize.transaction(async (t) => {
        await c.update({ archivedAt: archive ? new Date() : null }, { transaction: t });
        await record(req, archive ? "archive_community" : "unarchive_community", "community", c.id, before, communityView(c), t);
      });
      res.json({ item: communityView(c) });
    } catch (e) {
      next(e);
    }
  };
  app.post("/api/v1/admin/communities/:id/archive", auth, admin, setArchived(true));
  app.post("/api/v1/admin/communities/:id/unarchive", auth, admin, setArchived(false));

  // ----- per-community roles (ADM-06b) -------------------------------------
  // Site admins manage every community; a community owner manages their own.
  async function roleManager(req, res) {
    const c = await loadCommunity(req, res);
    if (!c) return null;
    if (hasRole(req.user, "admin")) return c;
    const mine = await CommunityRole.findOne({ where: { communityId: c.id, userId: req.user.id } });
    if (mine?.role === "owner") return c;
    denyStaff(req, res, "community_owner_required", "admin");
    return null;
  }
  const roleView = (r, u) => ({
    userId: r.userId,
    role: r.role,
    grantedBy: r.grantedBy,
    createdAt: r.createdAt,
    user: u ? { id: u.id, name: u.name, username: u.username } : null,
  });

  app.get("/api/v1/admin/communities/:id/roles", auth, async (req, res, next) => {
    try {
      const c = await roleManager(req, res);
      if (!c) return;
      const rows = await CommunityRole.findAll({ where: { communityId: c.id }, order: [["createdAt", "ASC"]] });
      const users = await User.findAll({ where: { id: { [Op.in]: rows.map((r) => r.userId) } }, attributes: ["id", "name", "username"] });
      const byId = new Map(users.map((u) => [u.id, u]));
      res.json({ roles: COMMUNITY_ROLES, items: rows.map((r) => roleView(r, byId.get(r.userId))) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/communities/:id/roles", auth, async (req, res, next) => {
    try {
      const c = await roleManager(req, res);
      if (!c) return;
      const { userId, role } = req.body;
      if (!COMMUNITY_ROLES.includes(role)) return fail(res, 400, "invalid_role");
      if (!idOk(userId)) return fail(res, 400, "invalid_user");
      const u = await User.findByPk(userId, { attributes: ["id", "name", "username"] });
      if (!u) return fail(res, 404, "user_not_found");
      const existing = await CommunityRole.findOne({ where: { communityId: c.id, userId } });
      if (existing?.role === role) return res.json({ item: roleView(existing, u) });
      // Do not demote the last owner by granting moderator over it.
      if (existing?.role === "owner" && !hasRole(req.user, "admin")) {
        const owners = await CommunityRole.count({ where: { communityId: c.id, role: "owner" } });
        if (owners <= 1) return fail(res, 409, "last_owner");
      }
      const row = await sequelize.transaction(async (t) => {
        const before = existing ? { role: existing.role } : null;
        const saved = existing
          ? await existing.update({ role, grantedBy: req.user.id }, { transaction: t })
          : await CommunityRole.create({ communityId: c.id, userId, role, grantedBy: req.user.id }, { transaction: t });
        await record(req, "grant_community_role", "community", c.id, before, { userId, role }, t);
        return saved;
      });
      res.status(existing ? 200 : 201).json({ item: roleView(row, u) });
    } catch (e) {
      if (e?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "role_exists");
      next(e);
    }
  });

  app.delete("/api/v1/admin/communities/:id/roles/:userId", auth, async (req, res, next) => {
    try {
      const c = await roleManager(req, res);
      if (!c) return;
      if (!idOk(req.params.userId)) return fail(res, 404, "not_found");
      const row = await CommunityRole.findOne({ where: { communityId: c.id, userId: req.params.userId } });
      if (!row) return fail(res, 404, "not_found");
      if (row.role === "owner" && !hasRole(req.user, "admin")) {
        const owners = await CommunityRole.count({ where: { communityId: c.id, role: "owner" } });
        if (owners <= 1) return fail(res, 409, "last_owner");
      }
      await sequelize.transaction(async (t) => {
        await row.destroy({ transaction: t });
        await record(req, "revoke_community_role", "community", c.id, { userId: row.userId, role: row.role }, null, t);
      });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ----- content rules -----------------------------------------------------
  const ruleView = (r) => ({ id: r.id, kind: r.kind, pattern: r.pattern, language: r.language, action: r.action, createdBy: r.createdBy, createdAt: r.createdAt });

  function readRule(body, current) {
    const kind = body.kind ?? current?.kind;
    const language = body.language ?? current?.language ?? "any";
    const action = body.action ?? current?.action;
    if (!RULE_KINDS.includes(kind)) return { error: "invalid_kind" };
    if (!RULE_LANGS.includes(language)) return { error: "invalid_language" };
    if (!RULE_ACTIONS.includes(action)) return { error: "invalid_action" };
    let pattern = body.pattern ?? current?.pattern;
    if (kind === "link-domain") {
      pattern = normalizeDomain(pattern);
      if (!pattern) return { error: "invalid_pattern" };
    } else {
      pattern = clean(pattern, 100);
      if (fold(pattern).length < 2) return { error: "invalid_pattern" };
    }
    return { out: { kind, pattern, language, action } };
  }
  const sameRule = (a, b) => a.kind === b.kind && a.language === b.language && fold(a.pattern) === fold(b.pattern);

  app.get("/api/v1/admin/content-rules", auth, admin, async (req, res, next) => {
    try {
      const rows = await ContentRule.findAll({ order: [["createdAt", "ASC"]], limit: RULE_MAX });
      res.json({ items: rows.map(ruleView) });
    } catch (e) {
      next(e);
    }
  });

  // Rule test box: which rules a sample text would hit, using the same matcher
  // as post and comment creation. Read-only; nothing is saved or audited.
  app.post("/api/v1/admin/content-rules/test", auth, admin, async (req, res, next) => {
    try {
      const text = clean(req.body?.text, 3000);
      if (!text) return fail(res, 400, "invalid_text");
      const rules = await ContentRule.findAll({ order: [["createdAt", "ASC"]], limit: RULE_MAX });
      const folded = fold(text);
      const hosts = extractHosts(text);
      const matches = rules.filter((r) => ruleMatches(r, folded, hosts));
      const decision = matchRules(rules, text);
      res.json({ decision: decision?.action || null, ruleId: decision?.rule?.id || null, matches: matches.map(ruleView) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/content-rules", auth, admin, async (req, res, next) => {
    try {
      const r = readRule(req.body);
      if (r.error) return fail(res, 400, r.error);
      const all = await ContentRule.findAll({ limit: RULE_MAX + 1 });
      if (all.length >= RULE_MAX) return fail(res, 409, "rule_limit");
      if (all.some((x) => sameRule(x, r.out))) return fail(res, 409, "rule_exists");
      const rule = await sequelize.transaction(async (t) => {
        const made = await ContentRule.create({ ...r.out, createdBy: req.user.id }, { transaction: t });
        await record(req, "create_content_rule", "content_rule", made.id, null, ruleView(made), t);
        return made;
      });
      res.status(201).json({ item: ruleView(rule) });
    } catch (e) {
      next(e);
    }
  });

  async function loadRule(req, res) {
    if (!idOk(req.params.id)) return fail(res, 404, "not_found"), null;
    const r = await ContentRule.findByPk(req.params.id);
    if (!r) return fail(res, 404, "not_found"), null;
    return r;
  }

  app.patch("/api/v1/admin/content-rules/:id", auth, admin, async (req, res, next) => {
    try {
      const rule = await loadRule(req, res);
      if (!rule) return;
      const r = readRule(req.body, rule);
      if (r.error) return fail(res, 400, r.error);
      const others = await ContentRule.findAll({ where: { id: { [Op.ne]: rule.id } }, limit: RULE_MAX });
      if (others.some((x) => sameRule(x, r.out))) return fail(res, 409, "rule_exists");
      const before = ruleView(rule);
      await sequelize.transaction(async (t) => {
        await rule.update(r.out, { transaction: t });
        await record(req, "update_content_rule", "content_rule", rule.id, before, ruleView(rule), t);
      });
      res.json({ item: ruleView(rule) });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/admin/content-rules/:id", auth, admin, async (req, res, next) => {
    try {
      const rule = await loadRule(req, res);
      if (!rule) return;
      const before = ruleView(rule);
      await sequelize.transaction(async (t) => {
        await rule.destroy({ transaction: t });
        await record(req, "delete_content_rule", "content_rule", rule.id, before, null, t);
      });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ----- global content queue ----------------------------------------------
  const EXCERPT = 300;
  const likeLiteral = (col, token) =>
    sequelize.literal(`${col} LIKE ${sequelize.escape("%" + escapeLike(token) + "%")} ESCAPE '${LIKE_ESCAPE}'`);

  function dateParam(v) {
    if (v === undefined || v === "") return undefined;
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  app.get("/api/v1/admin/content", auth, moderator, async (req, res, next) => {
    try {
      const q = req.query;
      const one = (k) => (typeof q[k] === "string" ? q[k].trim() : "");
      const type = one("type");
      if (type && !["post", "comment"].includes(type)) return fail(res, 400, "invalid_type");
      const status = one("status");
      if (status && !CONTENT_STATUSES.includes(status)) return fail(res, 400, "invalid_status");
      const page = Math.max(1, Number.parseInt(one("page"), 10) || 1);
      const size = Math.min(PAGE_MAX, Math.max(1, Number.parseInt(one("pageSize"), 10) || 20));
      if (page * size > 2000) return fail(res, 400, "page_too_deep");
      const from = dateParam(q.from);
      const to = dateParam(q.to);
      if (from === null || to === null) return fail(res, 400, "invalid_date");
      const reportedOnly = one("reported") === "true";

      // community: slug or id; author: id or username
      let communityId;
      if (one("community")) {
        const v = one("community");
        const c = await Community.findOne({ where: idOk(v) ? { id: v } : { slug: v.slice(0, 64) }, attributes: ["id"] });
        if (!c) return res.json({ items: [], total: 0, page, pageSize: size });
        communityId = c.id;
      }
      let authorId;
      if (one("author")) {
        const v = one("author");
        const u = await User.findOne({ where: idOk(v) ? { id: v } : { username: v.slice(0, 50) }, attributes: ["id"] });
        if (!u) return res.json({ items: [], total: 0, page, pageSize: size });
        authorId = u.id;
      }

      const created = {};
      if (from) created[Op.gte] = from;
      if (to) created[Op.lte] = to;
      const base = {};
      if (status) base.status = status;
      if (authorId) base.UserId = authorId;
      if (from || to) base.createdAt = created;
      // searchTokens folds the text and drops control characters.
      const tokens = searchTokens(one("q"));
      const reportedSql = `"Post"."id" IN (SELECT "PostId" FROM "${Report.tableName}" WHERE "status" = 'open')`;

      const postWhere = { ...base, [Op.and]: [] };
      if (communityId) postWhere.CommunityId = communityId;
      for (const k of tokens) postWhere[Op.and].push(likeLiteral('"Post"."search_text"', k));
      if (reportedOnly) postWhere[Op.and].push({ [Op.or]: [sequelize.literal(reportedSql), { flaggedRuleId: { [Op.ne]: null } }] });

      const commentWhere = { ...base, [Op.and]: [] };
      for (const k of tokens) commentWhere[Op.and].push(likeLiteral('LOWER("Comment"."body")', k));
      if (reportedOnly) commentWhere.flaggedRuleId = { [Op.ne]: null };

      const wantPosts = type !== "comment";
      const wantComments = type !== "post";
      const commentInclude = [
        { model: User, attributes: ["id", "name", "username"] },
        { model: Post, attributes: ["id", "CommunityId"], ...(communityId ? { where: { CommunityId: communityId }, required: true } : {}) },
      ];
      const [posts, postTotal, comments, commentTotal] = await Promise.all([
        wantPosts
          ? Post.findAll({
              where: postWhere,
              include: [
                { model: User, attributes: ["id", "name", "username"] },
                { model: Community, attributes: ["id", "slug", "nameAr", "nameEn"] },
              ],
              order: [["createdAt", "DESC"], ["id", "ASC"]],
              limit: page * size,
            })
          : [],
        wantPosts ? Post.count({ where: postWhere }) : 0,
        wantComments
          ? Comment.findAll({ where: commentWhere, include: commentInclude, order: [["createdAt", "DESC"], ["id", "ASC"]], limit: page * size })
          : [],
        wantComments ? Comment.count({ where: commentWhere, include: communityId ? [{ model: Post, attributes: [], where: { CommunityId: communityId }, required: true }] : [] }) : 0,
      ]);

      const cids = [...new Set(comments.map((c) => c.Post?.CommunityId).filter(Boolean))];
      const cmap = new Map(
        (cids.length ? await Community.findAll({ where: { id: { [Op.in]: cids } }, attributes: ["id", "slug", "nameAr", "nameEn"] }) : []).map((c) => [c.id, c]),
      );
      const reportedPostIds = new Set();
      if (posts.length) {
        const rs = await Report.findAll({
          where: { PostId: { [Op.in]: posts.map((p) => p.id) }, status: "open" },
          attributes: ["PostId"],
          raw: true,
        });
        for (const r of rs) reportedPostIds.add(r.PostId);
      }
      const comm = (c) => (c ? { id: c.id, slug: c.slug, nameAr: c.nameAr, nameEn: c.nameEn } : null);
      const author = (u) => (u ? { id: u.id, name: u.name, username: u.username } : null);
      const items = [
        ...posts.map((p) => ({
          type: "post",
          id: p.id,
          status: p.status,
          body: String(p.body).slice(0, EXCERPT),
          createdAt: p.createdAt,
          community: comm(p.Community),
          author: author(p.User),
          reported: reportedPostIds.has(p.id),
          flagged: !!p.flaggedRuleId,
        })),
        ...comments.map((c) => ({
          type: "comment",
          id: c.id,
          postId: c.PostId,
          status: c.status,
          body: String(c.body).slice(0, EXCERPT),
          createdAt: c.createdAt,
          community: comm(cmap.get(c.Post?.CommunityId)),
          author: author(c.User),
          reported: false,
          flagged: !!c.flaggedRuleId,
        })),
      ]
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt) || String(a.id).localeCompare(String(b.id)))
        .slice((page - 1) * size, page * size);
      res.json({ items, total: postTotal + commentTotal, page, pageSize: size });
    } catch (e) {
      next(e);
    }
  });

  // ----- bulk actions ------------------------------------------------------
  const TARGET = { hide: "hidden", unhide: "published", delete: "deleted" };
  const FROM = { hide: ["published", "held"], unhide: ["hidden", "held"], delete: ["published", "hidden", "held"] };

  app.post("/api/v1/admin/content/bulk", auth, moderator, async (req, res, next) => {
    try {
      const { action, items } = req.body;
      if (!Object.hasOwn(TARGET, action)) return fail(res, 400, "invalid_action");
      if (!Array.isArray(items) || items.length === 0) return fail(res, 400, "invalid_items");
      if (items.length > BULK_MAX) return fail(res, 400, "batch_too_large");
      const keys = new Set();
      for (const it of items) {
        if (!it || !["post", "comment"].includes(it.type) || !idOk(it.id)) return fail(res, 400, "invalid_items");
        keys.add(`${it.type}:${it.id}`);
      }
      if (keys.size !== items.length) return fail(res, 400, "duplicate_items");
      // Step-up for the destructive action: a current second-factor code.
      if (action === "delete" && req.user.mfaEnabledAt) {
        const code = String(req.body.mfaCode || "").slice(0, 32);
        if (!code.trim()) return fail(res, 401, "mfa_code_required");
        const f = await checkSecondFactor(req.user, code);
        if (!f.ok) return fail(res, 401, "invalid_mfa_code");
      }
      const target = TARGET[action];
      const results = [];
      for (const it of items) {
        const row = { type: it.type, id: it.id };
        try {
          const Model = it.type === "post" ? Post : Comment;
          const found = await Model.findByPk(it.id, it.type === "comment" ? { include: [{ model: Post, attributes: ["CommunityId"] }] } : undefined);
          if (!found) {
            results.push({ ...row, ok: false, error: "not_found" });
            continue;
          }
          const communityId = it.type === "post" ? found.CommunityId : found.Post?.CommunityId;
          if (!(await canModerateIn(req.user, communityId))) {
            results.push({ ...row, ok: false, error: "forbidden" });
            continue;
          }
          const before = found.status;
          if (!FROM[action].includes(before)) {
            results.push({ ...row, ok: false, error: "invalid_state" });
            continue;
          }
          const changed = await sequelize.transaction(async (t) => {
            const [n] = await Model.update({ status: target }, { where: { id: it.id, status: before }, transaction: t });
            if (!n) return false;
            // A post refused before it was ever shown gives its monthly use back.
            if (it.type === "post" && before === "held" && action !== "unhide") await release(found.UserId, "posts.monthly", t, found.createdAt);
            await record(req, `bulk_${action}_${it.type}`, it.type, it.id, { status: before }, { status: target, communityId }, t);
            return true;
          });
          results.push(changed ? { ...row, ok: true } : { ...row, ok: false, error: "state_changed" });
        } catch {
          // One bad item never stops the rest; the cause is not echoed.
          results.push({ ...row, ok: false, error: "failed" });
        }
      }
      const okCount = results.filter((x) => x.ok).length;
      res.json({ results, okCount, failedCount: results.length - okCount });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAdminCommunityRoutes, checkContent, matchRules, makeCanModerateIn };
