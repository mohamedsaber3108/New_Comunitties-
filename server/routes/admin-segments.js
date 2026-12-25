// Saved user segments for the admin Users list (spec section 7 item 6; migration 0032).
//   GET    /api/v1/admin/user-segments        admin+   every saved segment
//   POST   /api/v1/admin/user-segments        admin+   { name, filters } save one
//   DELETE /api/v1/admin/user-segments/:id    admin+   remove one
// A segment is only a name plus the same filters GET /admin/users accepts
// (plan, status, persona, activity, tags, join date, ...). Unknown filter keys
// and bad values are rejected, so a stored segment can never inject anything
// the list endpoint would not take from the address bar. Segments are shared by
// all admins; every save and delete is audited with who, name and filters.
import { adminUsersLimiter } from "../ratelimit.js";

export const SEGMENT_MAX = 50;
export const SEGMENT_FILTERS = ["q", "role", "status", "plan", "persona", "emailVerified", "tag", "joinFrom", "joinTo", "activity"];
export const ACTIVITY_VALUES = ["active_7d", "active_30d", "inactive_30d", "inactive_90d"];
const ROLES = ["member", "moderator", "admin", "super_admin"];
const STATUSES = ["active", "suspended", "deleted"];
const PERSONAS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Returns { filters } with only valid, non-empty values, or { error }.
export function readSegmentFilters(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "invalid_filters" };
  const out = {};
  for (const [k, raw] of Object.entries(input)) {
    if (!SEGMENT_FILTERS.includes(k)) return { error: "invalid_filters" };
    if (raw === "" || raw === undefined || raw === null) continue;
    if (typeof raw !== "string") return { error: "invalid_filters" };
    const v = raw.trim();
    const ok =
      (k === "q" && v.length <= 80) ||
      (k === "role" && ROLES.includes(v)) ||
      (k === "status" && STATUSES.includes(v)) ||
      (k === "persona" && PERSONAS.includes(v)) ||
      (k === "emailVerified" && ["true", "false"].includes(v)) ||
      (k === "plan" && /^[A-Za-z0-9_-]{1,32}$/.test(v)) ||
      (k === "tag" && UUID_RE.test(v)) ||
      ((k === "joinFrom" || k === "joinTo") && DAY_RE.test(v) && !Number.isNaN(Date.parse(v))) ||
      (k === "activity" && ACTIVITY_VALUES.includes(v));
    if (!ok) return { error: "invalid_filters" };
    out[k] = v;
  }
  if (!Object.keys(out).length) return { error: "empty_filters" };
  return { filters: out };
}

export function registerAdminSegmentRoutes(app, deps) {
  const { auth, admin, fail, clean, audit, AdminSegment } = deps;
  const view = (s) => ({ id: s.id, name: s.name, filters: JSON.parse(s.filters || "{}"), createdById: s.createdById, createdAt: s.createdAt });

  app.get("/api/v1/admin/user-segments", auth, admin, async (req, res, next) => {
    try {
      const rows = await AdminSegment.findAll({ order: [["name", "ASC"]], limit: SEGMENT_MAX });
      res.json({ items: rows.map(view), max: SEGMENT_MAX, activity: ACTIVITY_VALUES });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/user-segments", auth, admin, adminUsersLimiter, async (req, res, next) => {
    try {
      const name = clean(req.body?.name, 60);
      if (name.length < 2) return fail(res, 400, "invalid_name");
      const r = readSegmentFilters(req.body?.filters);
      if (r.error) return fail(res, 400, r.error);
      if ((await AdminSegment.count()) >= SEGMENT_MAX) return fail(res, 409, "too_many_segments");
      const same = (await AdminSegment.findAll({ attributes: ["id", "name"] })).find((s) => s.name.toLowerCase() === name.toLowerCase());
      if (same) return fail(res, 409, "name_taken");
      let row;
      try {
        row = await AdminSegment.create({ name, filters: JSON.stringify(r.filters), createdById: req.user.id });
      } catch (err) {
        if (err?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "name_taken");
        throw err;
      }
      await audit(req, "create_user_segment", "user_segment", row.id, { after: { name, filters: r.filters } });
      res.status(201).json({ item: view(row) });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/admin/user-segments/:id", auth, admin, adminUsersLimiter, async (req, res, next) => {
    try {
      const row = await AdminSegment.findByPk(req.params.id);
      if (!row) return fail(res, 404, "not_found");
      const before = view(row);
      await row.destroy();
      await audit(req, "delete_user_segment", "user_segment", row.id, { before: { name: before.name, filters: before.filters } });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}
