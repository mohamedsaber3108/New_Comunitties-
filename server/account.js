// -------------------------------------------------------------------------
// Account / platform-management routes:
//   - GET  /users/me/export       self-service data export (privacy/GDPR-style),
//                                 including the member's own product events
//   - Admin plan CRUD             dynamic pricing/benefits (no code changes)
//   - Admin user management       list, suspend, reinstate, role change
//   - Admin outbox inspection     view/retry background jobs & email delivery
//
// Plan CRUD makes pricing, billing periods, features and limits fully
// data-driven. Role changes are restricted so only a super_admin can mint
// admins/super_admins (admins can manage members/moderators only).
// -------------------------------------------------------------------------
import { logger } from "./logger.js";
import { ROLE_RANK, ROLES, PERMISSIONS, RULES } from "./roles.js";

export function registerAccountRoutes(app, deps) {
  const {
    sequelize,
    Op,
    User,
    Session,
    Subscription,
    Plan,
    PaymentAttempt,
    AuditLog,
    OutboxMessage,
    Notification,
    ProductEvent,
    Tag,
    UserTag,
    auth,
    admin,
    superAdmin,
    fail,
    clean,
    audit,
    denyStaff,
    publicPlan,
    publicUser,
    contains,
  } = deps;

  // ---- Self-service data export -----------------------------------------
  app.get("/api/v1/users/me/export", auth, async (req, res, next) => {
    try {
      const uid = req.user.id;
      const [subscriptions, payments, notifications, events] = await Promise.all([
        Subscription.findAll({ where: { UserId: uid }, include: [Plan] }),
        PaymentAttempt.findAll({ where: { UserId: uid } }),
        Notification.findAll({ where: { UserId: uid }, limit: 500 }),
        // The member's own product events (only rows written while they agreed).
        ProductEvent.findAll({ where: { UserId: uid }, order: [["createdAt", "ASC"]], limit: 5000 }),
      ]);
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="usam-data-export.json"',
      );
      res.json({
        exportedAt: new Date().toISOString(),
        profile: publicUser(req.user),
        email: req.user.email,
        subscriptions: subscriptions.map((s) => ({
          status: s.status,
          billingCycle: s.billingCycle,
          amountEgp: s.amountEgp,
          plan: s.Plan ? s.Plan.code : null,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
        })),
        payments: payments.map((p) => ({
          amountEgp: p.amountEgp,
          status: p.status,
          createdAt: p.createdAt,
        })),
        notifications: notifications.map((n) => ({
          kind: n.kind,
          text: n.text,
          createdAt: n.createdAt,
        })),
        analyticsConsent: !!req.user.analyticsConsent,
        events: events.map((e) => ({
          name: e.name,
          schemaVersion: e.schemaVersion,
          props: JSON.parse(e.props || "{}"),
          createdAt: e.createdAt,
        })),
      });
    } catch (e) {
      next(e);
    }
  });

  // ---- Admin: plan management (dynamic pricing) -------------------------
  app.get("/api/v1/admin/plans", auth, admin, async (req, res, next) => {
    try {
      const items = await Plan.findAll({ order: [["monthlyEgp", "ASC"]] });
      res.json({
        items: items.map((p) => ({
          ...publicPlan(p),
          active: p.active,
          createdAt: p.createdAt,
        })),
      });
    } catch (e) {
      next(e);
    }
  });

  const parsePlanBody = (body) => {
    const featuresAr = Array.isArray(body.featuresAr) ? body.featuresAr : [];
    const featuresEn = Array.isArray(body.featuresEn) ? body.featuresEn : [];
    return {
      nameAr: clean(body.nameAr, 80),
      nameEn: clean(body.nameEn, 80),
      audience: ["individual", "organization"].includes(body.audience)
        ? body.audience
        : "individual",
      monthlyEgp: Math.max(0, Math.round(Number(body.monthlyEgp) || 0)),
      yearlyEgp: Math.max(0, Math.round(Number(body.yearlyEgp) || 0)),
      descriptionAr: clean(body.descriptionAr, 2000),
      descriptionEn: clean(body.descriptionEn, 2000),
      featuresAr: JSON.stringify(featuresAr.map((f) => String(f).slice(0, 200))),
      featuresEn: JSON.stringify(featuresEn.map((f) => String(f).slice(0, 200))),
      featured: !!body.featured,
      active: body.active !== false,
    };
  };

  app.post("/api/v1/admin/plans", auth, admin, async (req, res, next) => {
    try {
      const code = clean(req.body.code, 32).toLowerCase();
      if (!/^[a-z0-9_-]{2,32}$/.test(code))
        return fail(res, 400, "invalid_plan_code");
      if (await Plan.findOne({ where: { code } }))
        return fail(res, 409, "plan_exists");
      const data = parsePlanBody(req.body);
      if (data.nameAr.length < 2 || data.nameEn.length < 2)
        return fail(res, 400, "invalid_plan");
      const plan = await Plan.create({ code, ...data });
      if (deps.auditDiff) await deps.auditDiff(req, "create_plan", "plan", plan.id, null, plan.toJSON(), { code });
      else await audit(req, "create_plan", "plan", plan.id, code);
      res.status(201).json({ id: plan.id, code });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/admin/plans/:id", auth, admin, async (req, res, next) => {
    try {
      const plan = await Plan.findByPk(req.params.id);
      if (!plan) return fail(res, 404, "not_found");
      const data = parsePlanBody({ ...plan.toJSON(), ...req.body, featuresAr: req.body.featuresAr, featuresEn: req.body.featuresEn });
      // Preserve existing features if not supplied.
      if (!Array.isArray(req.body.featuresAr)) data.featuresAr = plan.featuresAr;
      if (!Array.isArray(req.body.featuresEn)) data.featuresEn = plan.featuresEn;
      const before = plan.toJSON();
      await plan.update(data);
      // auditDiff comes from server/routes/admin-billing.js (before/after, ip, request id).
      if (deps.auditDiff) await deps.auditDiff(req, "update_plan", "plan", plan.id, before, plan.toJSON(), { code: plan.code });
      else await audit(req, "update_plan", "plan", plan.id, plan.code);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ---- Admin: user management -------------------------------------------
  app.get("/api/v1/admin/users", auth, admin, async (req, res, next) => {
    try {
      const q = clean(req.query.q, 80);
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 25));
      const where = q
        ? {
            [Op.or]: [
              { name: contains(q) },
              { email: contains(q) },
              { username: contains(q) },
            ],
          }
        : {};
      // Optional exact filters (allow-listed): role, status, emailVerified.
      if (["member", "moderator", "admin", "super_admin"].includes(req.query.role)) where.role = req.query.role;
      if (["active", "suspended", "deleted"].includes(req.query.status)) where.status = req.query.status;
      if (["true", "false"].includes(req.query.emailVerified)) where.emailVerified = req.query.emailVerified === "true";
      // Admin-only tag filter (item 11): tag=<tag id>.
      if (req.query.tag !== undefined && req.query.tag !== "") {
        const tagId = String(req.query.tag);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tagId))
          return fail(res, 400, "invalid_filter");
        const links = await UserTag.findAll({ where: { TagId: tagId }, attributes: ["UserId"] });
        where.id = { [Op.in]: links.map((l) => l.UserId) };
      }
      // Users UI filters (additive): persona, plan code (active or free
      // subscription), and join date range (YYYY-MM-DD, inclusive).
      if (["launchpad", "freelancespace", "hrconnect", "studentzone"].includes(req.query.persona)) where.persona = req.query.persona;
      if (req.query.plan !== undefined && req.query.plan !== "") {
        const planRow = await Plan.findOne({ where: { code: String(req.query.plan).slice(0, 32) }, attributes: ["id"] });
        const subs = planRow
          ? await Subscription.findAll({ where: { PlanId: planRow.id, status: { [Op.in]: ["active", "free"] } }, attributes: ["UserId"] })
          : [];
        const ids = subs.map((x) => x.UserId);
        where.id = where.id ? { [Op.and]: [where.id, { [Op.in]: ids }] } : { [Op.in]: ids };
      }
      const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? new Date(`${v}T00:00:00.000Z`) : null);
      const from = day(req.query.joinFrom);
      const to = day(req.query.joinTo);
      if (from || to) {
        where.createdAt = {
          ...(from ? { [Op.gte]: from } : {}),
          ...(to ? { [Op.lt]: new Date(to.getTime() + 86400000) } : {}),
        };
      }
      // Activity (saved segments): last sign-in within or not within N days.
      const ACTIVITY = { active_7d: [7, true], active_30d: [30, true], inactive_30d: [30, false], inactive_90d: [90, false] };
      const act = ACTIVITY[req.query.activity];
      if (act) {
        const since = new Date(Date.now() - act[0] * 86400000);
        const rule = act[1] ? { lastLoginAt: { [Op.gte]: since } } : { [Op.or]: [{ lastLoginAt: null }, { lastLoginAt: { [Op.lt]: since } }] };
        where[Op.and] = [...(where[Op.and] || []), rule];
      }
      const { rows, count } = await User.findAndCountAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: pageSize,
        offset: (page - 1) * pageSize,
        attributes: [
          "id",
          "name",
          "email",
          "username",
          "role",
          "status",
          "emailVerified",
          "persona",
          "isDeleted",
          "createdAt",
          "lastLoginAt",
        ],
      });
      const links = rows.length
        ? await UserTag.findAll({ where: { UserId: { [Op.in]: rows.map((r) => r.id) } }, include: [Tag] })
        : [];
      const byUser = new Map();
      for (const l of links) {
        if (!l.Tag) continue;
        if (!byUser.has(l.UserId)) byUser.set(l.UserId, []);
        byUser.get(l.UserId).push({ id: l.Tag.id, name: l.Tag.name, color: l.Tag.color });
      }
      res.json({
        items: rows.map((r) => ({ ...r.toJSON(), tags: byUser.get(r.id) || [] })),
        page,
        pageSize,
        total: count,
        totalPages: Math.ceil(count / pageSize),
      });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/admin/users/:id", auth, admin, async (req, res, next) => {
    try {
      const target = await User.findByPk(req.params.id);
      if (!target) return fail(res, 404, "not_found");
      if (target.id === req.user.id)
        return fail(res, 400, "cannot_modify_self");

      const action = clean(req.body.action, 30);
      // Only a super_admin may act on an admin or super_admin account at all
      // (suspend, reinstate or role change); an admin manages members and
      // moderators only.
      if (["admin", "super_admin"].includes(target.role) && req.user.role !== "super_admin")
        return denyStaff(req, res, "super_admin_required");
      if (action === "suspend") {
        await target.update({
          status: "suspended",
          suspendedAt: new Date(),
          suspensionReason: clean(req.body.reason, 400),
        });
        const revoked = await Session.destroy({ where: { UserId: target.id } });
        await audit(req, "user_sessions_revoked", "user", target.id, `suspend sessions:${revoked}`);
      } else if (action === "reinstate") {
        await target.update({
          status: "active",
          suspendedAt: null,
          suspensionReason: "",
        });
      } else if (action === "set_role") {
        const role = clean(req.body.role, 20);
        if (!["member", "moderator", "admin", "super_admin"].includes(role))
          return fail(res, 400, "invalid_role");
        // Only a super_admin may grant admin/super_admin.
        if (
          ["admin", "super_admin"].includes(role) &&
          req.user.role !== "super_admin"
        )
          return denyStaff(req, res, "super_admin_required");
        // An admin cannot demote another admin/super_admin.
        if (
          ["admin", "super_admin"].includes(target.role) &&
          req.user.role !== "super_admin"
        )
          return denyStaff(req, res, "super_admin_required");
        await target.update({ role });
        // A role change signs the target out everywhere (server-side delete).
        const revoked = await Session.destroy({ where: { UserId: target.id } });
        await audit(req, "user_sessions_revoked", "user", target.id, `role:${role} sessions:${revoked}`);
      } else {
        return fail(res, 400, "invalid_action");
      }
      await audit(req, `user_${action}`, "user", target.id, req.body.role || "");
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ---- Admin: background jobs / outbox inspection -----------------------
  app.get("/api/v1/admin/outbox", auth, admin, async (req, res, next) => {
    try {
      // Allow-listed, not just length-capped: an arbitrary string against an
      // ENUM column throws at the SQL level on Postgres (SQLite silently
      // returns no rows instead) - found by the robustness sweep.
      const status = ["pending", "processing", "sent", "failed", "dead"].includes(req.query.status)
        ? req.query.status
        : null;
      const where = status ? { status } : {};
      const items = await OutboxMessage.findAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: 100,
        attributes: [
          "id",
          "kind",
          "status",
          "attempts",
          "maxAttempts",
          "nextAttemptAt",
          "lastError",
          "createdAt",
        ],
      });
      res.json({ items });
    } catch (e) {
      next(e);
    }
  });

  app.post(
    "/api/v1/admin/outbox/:id/retry",
    auth,
    admin,
    async (req, res, next) => {
      try {
        const row = await OutboxMessage.findByPk(req.params.id);
        if (!row) return fail(res, 404, "not_found");
        if (!["failed", "dead"].includes(row.status))
          return fail(res, 409, "not_retryable");
        await row.update({
          status: "pending",
          nextAttemptAt: new Date(),
          attempts: 0,
          lastError: "",
        });
        await audit(req, "retry_job", "outbox", row.id, row.kind);
        res.json({ ok: true });
      } catch (e) {
        next(e);
      }
    },
  );

  // ---- Admin: audit log viewer ------------------------------------------
  // Read-only (rows are insert-only in the database, see ensureAuditInsertOnly).
  // Filters: ?action= (exact), ?denied=true (access_denied and
  // access_denied_mfa), ?actorId=<uuid>, ?subjectType=, ?from= / ?to= (dates).
  // Each row carries its actor (name, email, role) so the viewer needs no
  // second lookup.
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  app.get("/api/v1/admin/audit", auth, admin, async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 50));
      const where = {};
      if (req.query.denied === "true") where.action = { [Op.in]: ["access_denied", "access_denied_mfa"] };
      else if (req.query.action) where.action = clean(req.query.action, 80);
      if (req.query.subjectType) where.subjectType = clean(req.query.subjectType, 80);
      if (req.query.actorId) {
        if (!UUID.test(String(req.query.actorId))) return fail(res, 400, "invalid_actor");
        where.UserId = String(req.query.actorId);
      }
      const range = {};
      for (const [k, op] of [["from", Op.gte], ["to", Op.lte]]) {
        if (!req.query[k]) continue;
        // ISO shape only (2026-11-28 or 2026-11-28T10:00...), so "1" is not a date.
        // A bare date is a UTC day; a bare ?to= date covers the whole day.
        const raw = String(req.query[k]);
        if (!/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/.test(raw)) return fail(res, 400, "invalid_date");
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) return fail(res, 400, "invalid_date");
        if (k === "to" && raw.length === 10) d.setUTCHours(23, 59, 59, 999);
        range[op] = d;
      }
      if (range[Op.gte] && range[Op.lte] && range[Op.gte] > range[Op.lte]) return fail(res, 400, "invalid_date_range");
      if (Object.getOwnPropertySymbols(range).length) where.createdAt = range;
      const { rows, count } = await AuditLog.findAndCountAll({
        where,
        include: [{ model: User, attributes: ["id", "name", "email", "role"] }],
        order: [["createdAt", "DESC"], ["id", "DESC"]],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      res.json({
        items: rows.map((r) => ({
          id: r.id,
          action: r.action,
          subjectType: r.subjectType,
          subjectId: r.subjectId,
          details: r.details,
          createdAt: r.createdAt,
          UserId: r.UserId,
          actor: r.User ? { id: r.User.id, name: r.User.name, email: r.User.email, role: r.User.role } : null,
        })),
        page,
        pageSize,
        total: count,
        totalPages: Math.ceil(count / pageSize),
      });
    } catch (e) {
      next(e);
    }
  });

  // ---- Admin: role and permission catalogue (read-only) -----------------
  // What each role may do, as enforced by the route guards (server/roles.js),
  // plus how many accounts hold each role. Grants nothing.
  app.get("/api/v1/admin/roles", auth, admin, async (req, res, next) => {
    try {
      // Accounts not deleted (suspended accounts are counted).
      const counts = await User.findAll({
        where: { isDeleted: false },
        attributes: ["role", [sequelize.fn("COUNT", sequelize.col("id")), "n"]],
        group: ["role"],
        raw: true,
      });
      const byRole = Object.fromEntries(counts.map((c) => [c.role, Number(c.n)]));
      res.json({
        roles: ROLES.map((r) => ({ ...r, rank: ROLE_RANK[r.key], accounts: byRole[r.key] || 0 })),
        // The probe routes (used by the tests) stay server-side.
        permissions: PERMISSIONS.map(({ key, minRole, en, ar, noteEn, noteAr }) => ({ key, minRole, en, ar, noteEn, noteAr })),
        rules: RULES,
      });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAccountRoutes };
