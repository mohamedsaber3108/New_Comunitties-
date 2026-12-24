// Admin user management (spec section 7 "Users (P0)", items 1, 2 and the
// non-destructive part of 3). Server only; migration 0019_admin_users.
//   POST  /api/v1/admin/users                          create or invite
//   GET   /api/v1/admin/users/:id                      full detail
//   PATCH /api/v1/admin/users/:id                      edit by field (allow-list)
//   POST  /api/v1/admin/users/:id/verify-email         mark verified
//   POST  /api/v1/admin/users/:id/resend-verification  new verification mail
//   POST  /api/v1/admin/users/:id/send-reset-link      password reset mail
//   POST  /api/v1/admin/users/:id/force-logout         revoke every session
//   POST  /api/v1/admin/users/:id/unlock               clear failed logins and lock
//   GET   /api/v1/admin/users/:id/notes                internal notes
//   POST  /api/v1/admin/users/:id/notes                add an internal note
//
// Rules:
//   - admin+ for every route (the existing `admin` guard). Staff roles
//     (moderator, admin, super_admin) can be granted or removed only by a
//     super_admin. Only a super_admin may touch an admin or super_admin account.
//   - The last active super_admin can never be demoted or suspended.
//   - The admin never types a password. A new account gets a random unusable
//     password hash and a one-time set-password link (24 h, single use, only
//     the SHA-256 hash is stored, mailed through the outbox). The link is
//     completed by the existing POST /auth/password/reset.
//   - A request with an `action` field on PATCH is the older action API in
//     server/account.js and is passed on to it unchanged.
//   - Every write is audited with a before/after diff, IP and request id.
//   - Email and phone are masked for everyone but a super_admin.
//   - Not here (later task, needs step-up or approval): reset MFA, ban, delete,
//     purge, impersonate, bulk actions, CSV.
import crypto from "node:crypto";
import { Membership, UserNote, Post } from "../db.js";
import { config } from "../config.js";
import { adminUsersLimiter } from "../ratelimit.js";
import { isFreePlan, isListed } from "../plan-pricing.js";
import { hashPassword, issueVerificationToken, VERIFY_TTL_MS, RESET_TTL_MS } from "../security.js";

export const INVITE_TTL_MS = VERIFY_TTL_MS; // 24 h
export const ROLE_LIST = ["member", "moderator", "admin", "super_admin"];
export const PERSONAS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];
export const LANGUAGES = ["ar", "en"];
export const EDIT_STATUSES = ["active", "suspended"];
export const PATCH_FIELDS = ["name", "username", "email", "phone", "role", "persona", "language", "status", "emailVerified", "bio", "location", "reason"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9_]{3,30}$/;
const PHONE_RE = /^\+?[0-9 ()-]{6,20}$/;
const NOTE_MAX = 2000;
const LIST_CAP = 50;
const isStaffRole = (r) => r !== "member";

// ---- PII masking -------------------------------------------------------
export function maskEmail(e) {
  if (!e || typeof e !== "string" || !e.includes("@")) return e ? "***" : e;
  const [local, domain] = e.split("@");
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local.slice(0, 1)}***@${host.slice(0, 1)}***${tld}`;
}
export function maskPhone(p) {
  if (!p || typeof p !== "string") return p;
  const digits = p.replace(/\D/g, "");
  return digits.length <= 2 ? "***" : `${"*".repeat(Math.max(3, digits.length - 2))}${digits.slice(-2)}`;
}
export function maskIp(ip) {
  if (!ip || typeof ip !== "string") return ip;
  if (ip.includes(".")) return ip.split(".").slice(0, 2).join(".") + ".*.*";
  return ip.split(":").slice(0, 2).join(":") + ":*";
}

export function registerAdminUserRoutes(app, deps) {
  const {
    sequelize, Op, User, Session, VerificationToken, Subscription, Plan, PaymentAttempt, AuditLog,
    ModerationAction, Report, Tag, UserTag, Community, enqueueEmail, auth, admin, fail, audit, denyStaff,
  } = deps;
  const limit = adminUsersLimiter;

  // string field: trimmed, control characters removed, null when too long.
  const str = (v, max) => {
    if (typeof v !== "string") return null;
    // eslint-disable-next-line no-control-regex
    const t = v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").trim();
    return t.length > max ? null : t;
  };
  const piiOk = (req) => req.user.role === "super_admin";
  const link = (path, raw) => `${config.frontendUrl}${path}?token=${raw}`;

  async function loadTarget(req, res) {
    if (!UUID_RE.test(String(req.params.id))) {
      fail(res, 404, "not_found");
      return null;
    }
    const target = await User.findByPk(req.params.id);
    if (!target) {
      fail(res, 404, "not_found");
      return null;
    }
    return target;
  }
  // Only a super_admin acts on an admin or super_admin account.
  const staffGate = (req, res, target) => {
    if (["admin", "super_admin"].includes(target.role) && req.user.role !== "super_admin") {
      denyStaff(req, res, "super_admin_required");
      return false;
    }
    return true;
  };
  const otherActiveSuperAdmins = (excludeId) =>
    User.count({ where: { role: "super_admin", status: "active", isDeleted: false, id: { [Op.ne]: excludeId } } });

  const snapshot = (u, fields) => Object.fromEntries(fields.map((f) => [f, u[f] instanceof Date ? u[f].toISOString() : u[f] ?? null]));
  const diffOf = (before, after) => {
    const d = {};
    for (const k of Object.keys(after)) if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) d[k] = { from: before[k] ?? null, to: after[k] ?? null };
    return d;
  };

  const profile = (u, req) => {
    const pii = piiOk(req);
    return {
      id: u.id,
      name: u.name,
      username: u.username,
      email: pii ? u.email : maskEmail(u.email),
      phone: pii ? u.phone || null : maskPhone(u.phone || null),
      role: u.role,
      persona: u.persona,
      language: u.language,
      status: u.status,
      emailVerified: !!u.emailVerified,
      emailVerifiedAt: u.emailVerifiedAt || null,
      bio: u.bio || "",
      location: u.location || "",
      authProvider: u.authProvider,
      isDeleted: !!u.isDeleted,
      suspendedAt: u.suspendedAt || null,
      suspensionReason: u.suspensionReason || "",
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt || null,
      failedLoginCount: u.failedLoginCount || 0,
      lockedUntil: u.lockedUntil || null,
      mfaEnabled: !!u.mfaEnabledAt,
      bannedAt: u.bannedAt || null,
      purgedAt: u.purgedAt || null,
    };
  };

  // Audit details are JSON with a diff. Email and phone values are masked when
  // read by anyone but a super_admin.
  const readDetails = (raw, req) => {
    if (piiOk(req) || typeof raw !== "string" || !raw.startsWith("{")) return raw;
    try {
      const o = JSON.parse(raw);
      if (o.diff) for (const k of ["email", "phone"]) if (o.diff[k]) {
        const m = k === "email" ? maskEmail : maskPhone;
        o.diff[k] = { from: m(o.diff[k].from), to: m(o.diff[k].to) };
      }
      if (o.ip) o.ip = maskIp(o.ip);
      return JSON.stringify(o);
    } catch {
      return raw;
    }
  };

  const unique = (res, err) => {
    if (err?.name !== "SequelizeUniqueConstraintError") return false;
    const field = Object.keys(err.fields || {})[0] || "";
    fail(res, 409, /username/i.test(field) ? "username_taken" : "email_taken");
    return true;
  };

  async function sendVerification(user) {
    const raw = await issueVerificationToken(VerificationToken, user.id, "email_verify", VERIFY_TTL_MS);
    await enqueueEmail(user.email, "verifyEmail", { name: user.name, link: link("/verify-email", raw) });
  }

  // ---- Create / invite ---------------------------------------------------
  app.post("/api/v1/admin/users", auth, admin, limit, async (req, res, next) => {
    try {
      const b = req.body || {};
      const name = str(b.name, 100);
      const email = str(b.email, 254)?.toLowerCase();
      const username = b.username === undefined || b.username === "" ? "u" + crypto.randomBytes(6).toString("hex") : str(b.username, 30)?.toLowerCase();
      const phone = b.phone === undefined || b.phone === "" || b.phone === null ? null : str(b.phone, 20);
      const role = b.role === undefined ? "member" : b.role;
      const persona = b.persona === undefined ? "launchpad" : b.persona;
      const language = b.language === undefined ? "ar" : b.language;
      const status = b.status === undefined ? "active" : b.status;
      const note = b.note === undefined || b.note === "" ? "" : str(b.note, NOTE_MAX);
      if (!name || name.length < 2) return fail(res, 400, "invalid_name");
      if (!email || !EMAIL_RE.test(email)) return fail(res, 400, "invalid_email");
      if (!username || !USERNAME_RE.test(username)) return fail(res, 400, "invalid_username");
      if (phone !== null && (!phone || !PHONE_RE.test(phone))) return fail(res, 400, "invalid_phone");
      if (!ROLE_LIST.includes(role)) return fail(res, 400, "invalid_role");
      if (!PERSONAS.includes(persona)) return fail(res, 400, "invalid_persona");
      if (!LANGUAGES.includes(language)) return fail(res, 400, "invalid_language");
      if (!EDIT_STATUSES.includes(status)) return fail(res, 400, "invalid_status");
      if (b.emailVerified !== undefined && typeof b.emailVerified !== "boolean") return fail(res, 400, "invalid_email_verified");
      if (note === null) return fail(res, 400, "invalid_note");
      const listOf = (v) => (v === undefined ? [] : Array.isArray(v) && v.length <= 20 && v.every((x) => typeof x === "string" && x.length <= 64) ? [...new Set(v)] : null);
      const communityKeys = listOf(b.communities);
      const tagIds = listOf(b.tags);
      if (!communityKeys) return fail(res, 400, "invalid_communities");
      if (!tagIds || !tagIds.every((t) => UUID_RE.test(t))) return fail(res, 400, "invalid_tags");
      if (b.plan !== undefined && (typeof b.plan !== "string" || b.plan.length > 32)) return fail(res, 400, "invalid_plan");
      // Staff roles are granted by a super_admin only.
      if (isStaffRole(role) && req.user.role !== "super_admin") return denyStaff(req, res, "super_admin_required");

      const communities = [];
      for (const key of communityKeys) {
        const c = await Community.findOne({ where: UUID_RE.test(key) ? { [Op.or]: [{ id: key }, { slug: key }] } : { slug: key } });
        if (!c) return fail(res, 400, "unknown_community");
        communities.push(c);
      }
      const tags = tagIds.length ? await Tag.findAll({ where: { id: { [Op.in]: tagIds } } }) : [];
      if (tags.length !== tagIds.length) return fail(res, 400, "unknown_tag");
      const plan = b.plan ? await Plan.findOne({ where: { code: b.plan, active: true } }) : null;
      if (b.plan && !plan) return fail(res, 400, "unknown_plan");
      if (plan && !isListed(plan)) return fail(res, 400, "price_not_set");
      if (await User.findOne({ where: { email }, attributes: ["id"] })) return fail(res, 409, "email_taken");
      if (await User.findOne({ where: { username }, attributes: ["id"] })) return fail(res, 409, "username_taken");

      const verified = b.emailVerified === true;
      // The password is random and never shown: the account is usable only
      // after the person follows the mailed link.
      const passwordHash = await hashPassword(crypto.randomBytes(32).toString("hex"));
      let user;
      try {
        user = await sequelize.transaction(async (transaction) => {
          const u = await User.create(
            {
              name, email, username, phone, role, persona, language, status, passwordHash, authProvider: "password",
              emailVerified: verified, emailVerifiedAt: verified ? new Date() : null,
              suspendedAt: status === "suspended" ? new Date() : null,
            },
            { transaction },
          );
          for (const c of communities) await Membership.create({ UserId: u.id, CommunityId: c.id }, { transaction });
          for (const t of tags) await UserTag.create({ UserId: u.id, TagId: t.id }, { transaction });
          if (plan)
            await Subscription.create(
              {
                UserId: u.id, PlanId: plan.id, billingCycle: "monthly", status: isFreePlan(plan) ? "free" : "active",
                amountEgp: 0, provider: "admin", startsAt: new Date(),
              },
              { transaction },
            );
          if (note) await UserNote.create({ UserId: u.id, authorId: req.user.id, body: note }, { transaction });
          await audit(
            req, "admin_user_create", "user", u.id,
            {
              diff: diffOf({}, { name, username, email, phone, role, persona, language, status, emailVerified: verified }),
              communities: communities.map((c) => c.slug), tags: tags.map((t) => t.name), plan: plan?.code || null, note: !!note,
            },
            transaction,
          );
          return u;
        });
      } catch (err) {
        if (unique(res, err)) return;
        throw err;
      }
      let inviteSent = false;
      if (status === "active") {
        const raw = await issueVerificationToken(VerificationToken, user.id, "password_reset", INVITE_TTL_MS);
        await enqueueEmail(user.email, "adminInvite", { name: user.name, link: link("/reset-password", raw) });
        inviteSent = true;
      }
      res.status(201).json({ user: profile(user, req), inviteSent });
    } catch (e) {
      next(e);
    }
  });

  // ---- Detail ------------------------------------------------------------
  app.get("/api/v1/admin/users/:id", auth, admin, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      const uid = target.id;
      const now = new Date();
      const [memberships, sessions, subscriptions, payments, own, byUser, moderation, trail, notes, tagLinks] = await Promise.all([
        Membership.findAll({ where: { UserId: uid } }),
        Session.findAll({ where: { UserId: uid, expiresAt: { [Op.gt]: now }, revokedAt: null }, order: [["createdAt", "DESC"]], limit: LIST_CAP }),
        Subscription.findAll({ where: { UserId: uid }, include: [Plan], order: [["createdAt", "DESC"]], limit: LIST_CAP }),
        PaymentAttempt.findAll({ where: { UserId: uid }, order: [["createdAt", "DESC"]], limit: LIST_CAP }),
        Post.findAll({ where: { UserId: uid }, attributes: ["id"], limit: 500 }),
        Report.findAll({ where: { UserId: uid, reason: { [Op.ne]: "new_member_review" } }, order: [["createdAt", "DESC"]], limit: LIST_CAP }),
        ModerationAction.findAll({ where: { UserId: uid }, order: [["createdAt", "DESC"]], limit: LIST_CAP }),
        AuditLog.findAll({
          where: { [Op.or]: [{ subjectType: "user", subjectId: uid }, { UserId: uid }] },
          order: [["createdAt", "DESC"]],
          limit: 100,
        }),
        UserNote.findAll({ where: { UserId: uid }, order: [["createdAt", "DESC"]], limit: LIST_CAP }),
        UserTag.findAll({ where: { UserId: uid }, include: [Tag] }),
      ]);
      const about = own.length
        ? await Report.findAll({ where: { PostId: { [Op.in]: own.map((p) => p.id) } }, order: [["createdAt", "DESC"]], limit: LIST_CAP })
        : [];
      const communityRows = memberships.length ? await Community.findAll({ where: { id: { [Op.in]: memberships.map((m) => m.CommunityId) } } }) : [];
      const cById = new Map(communityRows.map((c) => [c.id, c]));
      const authorIds = [...new Set(notes.map((n) => n.authorId))];
      const authors = authorIds.length ? await User.findAll({ where: { id: { [Op.in]: authorIds } }, attributes: ["id", "name"] }) : [];
      const aName = new Map(authors.map((a) => [a.id, a.name]));
      const pii = piiOk(req);
      const rep = (r) => ({ id: r.id, postId: r.PostId, reporterId: r.UserId, reason: r.reason, status: r.status, createdAt: r.createdAt });
      res.json({
        piiMasked: !pii,
        profile: profile(target, req),
        memberships: memberships.map((m) => ({
          communityId: m.CommunityId,
          slug: cById.get(m.CommunityId)?.slug || null,
          nameEn: cById.get(m.CommunityId)?.nameEn || null,
          nameAr: cById.get(m.CommunityId)?.nameAr || null,
          joinedAt: m.createdAt,
        })),
        sessions: sessions.map((s) => ({
          id: s.id, ip: pii ? s.ip : maskIp(s.ip), userAgent: s.userAgent, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt || null, expiresAt: s.expiresAt,
        })),
        subscriptions: subscriptions.map((s) => ({
          id: s.id, plan: s.Plan?.code || null, status: s.status, billingCycle: s.billingCycle, amountEgp: s.amountEgp, provider: s.provider,
          startsAt: s.startsAt || null, endsAt: s.endsAt || null,
        })),
        payments: payments.map((p) => ({
          id: p.id, amountEgp: p.amountEgp, currency: p.currency, status: p.status, provider: p.provider,
          refundedAmountEgp: p.refundedAmountEgp || 0, createdAt: p.createdAt,
        })),
        reports: { about: about.map(rep), by: byUser.map(rep) },
        moderation: moderation.map((m) => ({
          id: m.id, kind: m.kind, scope: m.scope, reason: m.reason, endsAt: m.endsAt || null, createdById: m.createdById,
          liftedAt: m.liftedAt || null, createdAt: m.createdAt,
        })),
        auditTrail: trail.map((a) => ({
          id: a.id, action: a.action, actorId: a.UserId, subjectType: a.subjectType, subjectId: a.subjectId, details: readDetails(a.details, req), createdAt: a.createdAt,
        })),
        notes: notes.map((n) => ({ id: n.id, body: n.body, authorId: n.authorId, authorName: aName.get(n.authorId) || null, createdAt: n.createdAt })),
        tags: tagLinks.filter((l) => l.Tag).map((l) => ({ id: l.Tag.id, name: l.Tag.name, color: l.Tag.color })),
      });
    } catch (e) {
      next(e);
    }
  });

  // ---- Edit by field -----------------------------------------------------
  app.patch("/api/v1/admin/users/:id", auth, admin, async (req, res, next) => {
    // The older action API (suspend, reinstate, set_role) lives in account.js.
    if (req.body && req.body.action !== undefined) return next("route");
    limit(req, res, async (err) => {
      if (err) return next(err);
      try {
        const target = await loadTarget(req, res);
        if (!target) return;
        const b = req.body || {};
        const unknown = Object.keys(b).filter((k) => !PATCH_FIELDS.includes(k));
        if (unknown.length) return res.status(400).json({ error: "unknown_field", fields: unknown });
        if (target.isDeleted) return fail(res, 409, "account_deleted");
        if (!staffGate(req, res, target)) return;

        const patch = {};
        const bad = (code) => fail(res, 400, code);
        if (b.name !== undefined) { const v = str(b.name, 100); if (!v || v.length < 2) return bad("invalid_name"); patch.name = v; }
        if (b.username !== undefined) { const v = str(b.username, 30)?.toLowerCase(); if (!v || !USERNAME_RE.test(v)) return bad("invalid_username"); patch.username = v; }
        if (b.email !== undefined) { const v = str(b.email, 254)?.toLowerCase(); if (!v || !EMAIL_RE.test(v)) return bad("invalid_email"); patch.email = v; }
        if (b.phone !== undefined) {
          if (b.phone === null || b.phone === "") patch.phone = null;
          else { const v = str(b.phone, 20); if (!v || !PHONE_RE.test(v)) return bad("invalid_phone"); patch.phone = v; }
        }
        if (b.role !== undefined) { if (!ROLE_LIST.includes(b.role)) return bad("invalid_role"); patch.role = b.role; }
        if (b.persona !== undefined) { if (!PERSONAS.includes(b.persona)) return bad("invalid_persona"); patch.persona = b.persona; }
        if (b.language !== undefined) { if (!LANGUAGES.includes(b.language)) return bad("invalid_language"); patch.language = b.language; }
        if (b.status !== undefined) { if (!EDIT_STATUSES.includes(b.status)) return bad("invalid_status"); patch.status = b.status; }
        if (b.emailVerified !== undefined) { if (typeof b.emailVerified !== "boolean") return bad("invalid_email_verified"); patch.emailVerified = b.emailVerified; }
        if (b.bio !== undefined) { const v = str(b.bio, 400); if (v === null) return bad("invalid_bio"); patch.bio = v; }
        if (b.location !== undefined) { const v = str(b.location, 100); if (v === null) return bad("invalid_location"); patch.location = v; }
        const reason = b.reason === undefined ? "" : str(b.reason, 400);
        if (reason === null) return bad("invalid_reason");

        const roleChange = patch.role !== undefined && patch.role !== target.role;
        const statusChange = patch.status !== undefined && patch.status !== target.status && target.status !== "deleted";
        const emailChange = patch.email !== undefined && patch.email !== target.email;
        if (patch.role !== undefined && !roleChange) delete patch.role;
        if (patch.status !== undefined && !statusChange) delete patch.status;
        if (patch.email !== undefined && !emailChange) delete patch.email;

        // The last active super_admin stays a super_admin and active.
        if (target.role === "super_admin" && (roleChange || (statusChange && patch.status !== "active")) && (await otherActiveSuperAdmins(target.id)) === 0)
          return fail(res, 409, "last_super_admin");
        if ((roleChange || statusChange) && target.id === req.user.id) return fail(res, 400, "cannot_modify_self");
        // Granting or removing a staff role is for a super_admin.
        if (roleChange && (isStaffRole(patch.role) || isStaffRole(target.role)) && req.user.role !== "super_admin")
          return denyStaff(req, res, "super_admin_required");
        if (emailChange) {
          if (await User.findOne({ where: { email: patch.email, id: { [Op.ne]: target.id } }, attributes: ["id"] })) return fail(res, 409, "email_taken");
          // A new address is unverified until the member confirms it.
          if (patch.emailVerified !== true) patch.emailVerified = false;
        }
        if (patch.username && (await User.findOne({ where: { username: patch.username, id: { [Op.ne]: target.id } }, attributes: ["id"] })))
          return fail(res, 409, "username_taken");
        if (patch.emailVerified !== undefined) patch.emailVerifiedAt = patch.emailVerified ? target.emailVerifiedAt || new Date() : null;
        if (statusChange) {
          if (patch.status === "suspended") { patch.suspendedAt = new Date(); patch.suspensionReason = reason; }
          else { patch.suspendedAt = null; patch.suspensionReason = ""; }
        }
        const fields = Object.keys(patch).filter((k) => !["emailVerifiedAt", "suspendedAt", "suspensionReason"].includes(k));
        const before = snapshot(target, fields);
        const after = { ...before, ...Object.fromEntries(fields.map((f) => [f, patch[f]])) };
        const diff = diffOf(before, after);
        if (!Object.keys(diff).length && !statusChange) return fail(res, 400, "nothing_to_update");

        let revoked = 0;
        try {
          await sequelize.transaction(async (transaction) => {
            await target.update(patch, { transaction });
            if (roleChange || (statusChange && patch.status === "suspended")) revoked = await Session.destroy({ where: { UserId: target.id }, transaction });
            await audit(req, "admin_user_update", "user", target.id, { diff, ...(reason ? { reason } : {}), ...(revoked ? { sessionsRevoked: revoked } : {}) }, transaction);
          });
        } catch (err2) {
          if (unique(res, err2)) return;
          throw err2;
        }
        if (emailChange && patch.emailVerified === false) await sendVerification(target);
        res.json({ ok: true, user: profile(target, req), changed: Object.keys(diff), sessionsRevoked: revoked, verificationSent: emailChange && patch.emailVerified === false });
      } catch (e) {
        next(e);
      }
    });
  });

  // ---- Simple actions ----------------------------------------------------
  // Shared checks for the one-target actions below.
  const guarded = (handler, { self = false } = {}) => async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      if (target.isDeleted) return fail(res, 409, "account_deleted");
      if (!self && target.id === req.user.id) return fail(res, 400, "cannot_modify_self");
      if (!staffGate(req, res, target)) return;
      await handler(req, res, target);
    } catch (e) {
      next(e);
    }
  };

  app.post("/api/v1/admin/users/:id/verify-email", auth, admin, limit, guarded(async (req, res, target) => {
    if (target.emailVerified) return res.json({ ok: true, alreadyVerified: true });
    await sequelize.transaction(async (transaction) => {
      await target.update({ emailVerified: true, emailVerifiedAt: new Date() }, { transaction });
      await audit(req, "admin_user_verify_email", "user", target.id, { diff: { emailVerified: { from: false, to: true } } }, transaction);
    });
    res.json({ ok: true, verified: true });
  }));

  app.post("/api/v1/admin/users/:id/resend-verification", auth, admin, limit, guarded(async (req, res, target) => {
    if (target.emailVerified) return fail(res, 409, "already_verified");
    await sendVerification(target);
    await audit(req, "admin_user_resend_verification", "user", target.id, { sent: true });
    res.json({ ok: true, sent: true });
  }));

  app.post("/api/v1/admin/users/:id/send-reset-link", auth, admin, limit, guarded(async (req, res, target) => {
    if (target.authProvider !== "password") return fail(res, 409, "not_password_account");
    const raw = await issueVerificationToken(VerificationToken, target.id, "password_reset", RESET_TTL_MS);
    await enqueueEmail(target.email, "passwordReset", { name: target.name, link: link("/reset-password", raw) });
    await audit(req, "admin_user_send_reset_link", "user", target.id, { sent: true });
    res.json({ ok: true, sent: true });
  }));

  app.post("/api/v1/admin/users/:id/force-logout", auth, admin, limit, guarded(async (req, res, target) => {
    let revoked = 0;
    await sequelize.transaction(async (transaction) => {
      revoked = await Session.destroy({ where: { UserId: target.id }, transaction });
      await audit(req, "admin_user_force_logout", "user", target.id, { diff: { sessions: { from: revoked, to: 0 } } }, transaction);
    });
    res.json({ ok: true, sessionsRevoked: revoked });
  }));

  app.post(
    "/api/v1/admin/users/:id/unlock",
    auth,
    admin,
    limit,
    guarded(
      async (req, res, target) => {
      const before = snapshot(target, ["failedLoginCount", "lockedUntil"]);
      await sequelize.transaction(async (transaction) => {
        await target.update({ failedLoginCount: 0, lockedUntil: null }, { transaction });
        await audit(req, "admin_user_unlock", "user", target.id, { diff: diffOf(before, { failedLoginCount: 0, lockedUntil: null }) }, transaction);
      });
      res.json({ ok: true });
      },
      { self: true },
    ),
  );

  // ---- Notes -------------------------------------------------------------
  app.get("/api/v1/admin/users/:id/notes", auth, admin, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      const notes = await UserNote.findAll({ where: { UserId: target.id }, order: [["createdAt", "DESC"]], limit: 200 });
      const ids = [...new Set(notes.map((n) => n.authorId))];
      const authors = ids.length ? await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ["id", "name"] }) : [];
      const nameOf = new Map(authors.map((a) => [a.id, a.name]));
      res.json({ items: notes.map((n) => ({ id: n.id, body: n.body, authorId: n.authorId, authorName: nameOf.get(n.authorId) || null, createdAt: n.createdAt })) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/users/:id/notes", auth, admin, limit, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      const body = str(req.body?.body, NOTE_MAX);
      if (!body) return fail(res, 400, "invalid_note");
      let note;
      await sequelize.transaction(async (transaction) => {
        note = await UserNote.create({ UserId: target.id, authorId: req.user.id, body }, { transaction });
        await audit(req, "admin_user_note_add", "user", target.id, { noteId: note.id, length: body.length }, transaction);
      });
      res.status(201).json({ id: note.id, body: note.body, authorId: req.user.id, createdAt: note.createdAt });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAdminUserRoutes };
