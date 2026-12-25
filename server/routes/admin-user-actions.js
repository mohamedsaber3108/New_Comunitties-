// Admin user actions (spec section 7 "Users" item 3 destructive parts, items 4,
// 5 and the "Ops and security" step-up / approval rules). Server only;
// migration 0022_admin_user_actions.
//   POST /api/v1/admin/users/:id/reset-mfa      super_admin + step-up
//   POST /api/v1/admin/users/:id/ban            admin+ + step-up
//   POST /api/v1/admin/users/:id/unban          admin+
//   POST /api/v1/admin/users/:id/soft-delete    admin+ + step-up
//   POST /api/v1/admin/users/:id/restore        step-up + two-person approval
//   POST /api/v1/admin/users/:id/purge          super_admin + step-up + two-person approval
//   POST /api/v1/admin/users/:id/impersonate    read-only, 15 min; staff target: super_admin + approval
//   POST /api/v1/admin/impersonation/end        end it and return to the admin session
//   POST /api/v1/admin/users/bulk               suspend | role | tag | plan | export
//   POST /api/v1/admin/users/import             ?dryRun=true report only; real run needs ?dryRunId=
//   POST /api/v1/admin/users/export             filtered CSV, reason required
//
// Rules:
//   - Step-up (password + current second factor) is the stepUp() of server/mfa.js,
//     passed in through deps. It is checked on every call that acts or asks.
//   - Two-person approval uses server/approvals.js. The requester asks (the reply
//     is 201 with the request id). A DIFFERENT super_admin approves it there. The
//     requester then repeats the call with `approvalId`; the approval is a
//     one-time grant bound to the target (or to the exact bulk selection), valid
//     one hour after the decision.
//   - Staff targets (moderator, admin, super_admin) only by a super_admin. The last
//     active super_admin can never be demoted, banned, deleted or purged.
//   - Every write is audited with before/after, IP and request id.
//   - While impersonating, every request is audited as "admin X as user Y" and
//     every write method is refused with 403 (see impersonationGuard).
import crypto from "node:crypto";
import express from "express";
import { Membership, Passkey } from "../db.js";
import { config } from "../config.js";
import { adminUsersLimiter } from "../ratelimit.js";
import { isFreePlan, isListed } from "../plan-pricing.js";
import { SESSION_COOKIE, cookieOptions, hashPassword, issueVerificationToken, sha256 } from "../security.js";
import { INVITE_TTL_MS, ROLE_LIST, PERSONAS, LANGUAGES, maskEmail, maskPhone } from "./admin-users.js";

export const IMPERSONATION_MS = 15 * 60 * 1000;
export const RETURN_COOKIE = "usam_imp_return";
export const END_PATH = "/api/v1/admin/impersonation/end";
export const GRANT_TTL_MS = 60 * 60 * 1000;
export const BULK_APPROVAL_OVER = 50;
export const BULK_MAX_IDS = 1000;
export const IMPORT_MAX_ROWS = 500;
export const IMPORT_MAX_BYTES = 1024 * 1024;
export const EXPORT_MAX_ROWS = 5000;
const DRY_RUN_TTL_MS = 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9_]{3,30}$/;
const PHONE_RE = /^\+?[0-9 ()-]{6,20}$/;
const IMPORT_COLUMNS = ["name", "email", "username", "phone", "persona", "language", "communities", "plan"];
const BULK_ACTIONS = ["suspend", "role", "tag", "plan", "export"];
const isStaff = (role) => role !== "member";
const dryRunKey = crypto.randomBytes(32);

// ---- Pure helpers (exported for tests) -------------------------------------
// A cell that a spreadsheet would run as a formula gets a leading apostrophe.
export function csvCell(v) {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[\t\r ]*[=+\-@]/.test(s) || /^[\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvLine = (cells) => cells.map(csvCell).join(",");

// RFC 4180 reader. Throws malformed_csv on an unterminated quote.
export function parseCsv(input) {
  let text = String(input);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += c;
  }
  if (quoted) throw Object.assign(new Error("malformed_csv"), { status: 400 });
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ""));
}

// How many active, not deleted super_admins would remain if `removingIds` stopped being one.
export const superAdminsLeft = (User, Op, removingIds) =>
  User.count({ where: { role: "super_admin", status: "active", isDeleted: false, id: { [Op.notIn]: removingIds.length ? removingIds : ["00000000-0000-0000-0000-000000000000"] } } });

// ---- Impersonation guard (mounted once in index.js right after withUser) ----
export function impersonationGuard({ AuditLog, User }) {
  return async (req, res, next) => {
    try {
      const by = req.session?.impersonatedById;
      if (!by || !req.user) return next();
      const adminUser = await User.findByPk(by, { attributes: ["id", "name"] });
      req.impersonation = { byId: by, byName: adminUser?.name || "", expiresAt: req.session.expiresAt };
      const url = req.originalUrl.split("?")[0];
      const write = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      const ending = req.method === "POST" && url === END_PATH;
      const refused = write && !ending;
      await AuditLog.create({
        UserId: by,
        action: refused ? "impersonation_write_refused" : "impersonated_request",
        subjectType: "user",
        subjectId: req.user.id,
        details: JSON.stringify({
          summary: `admin ${req.impersonation.byName} as user ${req.user.name}`,
          adminId: by,
          asUserId: req.user.id,
          method: req.method,
          path: url.slice(0, 200),
          ip: req.ip || "",
          requestId: req.id || "",
        }),
      });
      if (refused) return res.status(403).json({ error: "impersonation_read_only" });
      if (req.method === "GET" && url === "/api/v1/me") {
        const json = res.json.bind(res);
        res.json = (body) =>
          json({ ...body, impersonation: { active: true, by: { id: by, name: req.impersonation.byName }, expiresAt: req.session.expiresAt, readOnly: true } });
      }
      next();
    } catch (e) {
      next(e);
    }
  };
}

export function registerAdminUserActionRoutes(app, deps) {
  const {
    sequelize, Op, User, Session, VerificationToken, Subscription, Plan, Tag, UserTag, Community, ApprovalRequest, AuditLog,
    enqueueEmail, auth, admin, fail, audit, denyStaff,
  } = deps;
  const limit = adminUsersLimiter;
  const piiOk = (req) => req.user.role === "super_admin";

  const str = (v, max) => {
    if (typeof v !== "string") return null;
    // eslint-disable-next-line no-control-regex
    const t = v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").trim();
    return t.length > max ? null : t;
  };
  const snapshot = (u, fields) => Object.fromEntries(fields.map((f) => [f, u[f] instanceof Date ? u[f].toISOString() : u[f] ?? null]));
  const diffOf = (before, after) => {
    const d = {};
    for (const k of Object.keys(after)) if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) d[k] = { from: before[k] ?? null, to: after[k] ?? null };
    return d;
  };
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});

  // Password + current second factor, from server/mfa.js (exposed on deps).
  const stepUp = async (req, res) => {
    if (!deps.stepUp) return fail(res, 500, "step_up_unavailable"), false;
    if (!req.body || typeof req.body !== "object") req.body = {};
    return deps.stepUp(req, res);
  };
  const needReason = (req, res) => {
    const reason = str(body(req).reason, 400);
    if (!reason || reason.length < 10) return fail(res, 400, "reason_required"), null;
    return reason;
  };
  const loadTarget = async (req, res) => {
    const t = UUID_RE.test(String(req.params.id)) ? await User.findByPk(req.params.id) : null;
    if (!t) return fail(res, 404, "not_found"), null;
    return t;
  };
  // Shared checks for a one-account action: role, staff target, last super_admin, self.
  async function checkTarget(req, res, target, { superOnly = false, removesSuperAdmin = true } = {}) {
    if (superOnly && req.user.role !== "super_admin") return denyStaff(req, res, "super_admin_required"), false;
    if (isStaff(target.role) && req.user.role !== "super_admin") return denyStaff(req, res, "super_admin_required"), false;
    if (removesSuperAdmin && target.role === "super_admin" && (await superAdminsLeft(User, Op, [target.id])) === 0)
      return fail(res, 409, "last_super_admin"), false;
    if (target.id === req.user.id) return fail(res, 400, "cannot_modify_self"), false;
    return true;
  }

  // ---- Two-person approval grants -------------------------------------------
  // First call (no approvalId): create the request. Repeat call with approvalId:
  // check the grant and burn it. Returns true only when the caller may act now.
  async function approvalGate(req, res, { action, targetType, targetId, bind, payload }) {
    const approvalId = body(req).approvalId;
    if (approvalId === undefined || approvalId === null || approvalId === "") {
      await deps.requestApproval(req, res, { action, targetType, targetId, payload: { ...payload, bind } });
      return false;
    }
    const g = UUID_RE.test(String(approvalId))
      ? await ApprovalRequest.findOne({ where: { id: approvalId, action, targetId: String(targetId), requestedById: req.user.id } })
      : null;
    if (!g) return fail(res, 404, "approval_not_found"), false;
    if (g.status === "pending") return fail(res, 409, "approval_pending"), false;
    if (g.status !== "approved") return fail(res, 409, "approval_not_approved"), false;
    if (!g.decidedAt || Date.now() - new Date(g.decidedAt).getTime() > GRANT_TTL_MS) return fail(res, 409, "approval_expired"), false;
    const p = JSON.parse(g.payload || "{}");
    if (p.bind !== bind) return fail(res, 409, "approval_mismatch"), false;
    if (p.usedAt) return fail(res, 409, "approval_used"), false;
    // Compare-and-set on the old payload: one caller can burn the grant.
    const [n] = await ApprovalRequest.update({ payload: JSON.stringify({ ...p, usedAt: new Date().toISOString() }) }, { where: { id: g.id, payload: g.payload } });
    if (!n) return fail(res, 409, "approval_used"), false;
    return true;
  }

  const revokeSessions = (userId, transaction) => Session.destroy({ where: { UserId: userId }, transaction });

  // ---- Reset MFA ------------------------------------------------------------
  app.post("/api/v1/admin/users/:id/reset-mfa", auth, admin, limit, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      if (!(await checkTarget(req, res, target, { superOnly: true, removesSuperAdmin: false }))) return;
      const reason = needReason(req, res);
      if (!reason) return;
      if (!(await stepUp(req, res))) return;
      if (!target.mfaEnabledAt && !(target.passkeyCount > 0)) return fail(res, 409, "target_mfa_not_enabled");
      let revoked = 0;
      await sequelize.transaction(async (transaction) => {
        // Also removes passkeys: this is the recovery path for staff who lost their device.
        await Passkey.destroy({ where: { UserId: target.id }, transaction });
        await target.update({ mfaEnabledAt: null, mfaSecretEnc: null, mfaRecoveryHashes: null, mfaLastStep: null, passkeyCount: 0 }, { transaction });
        revoked = await revokeSessions(target.id, transaction);
        await audit(req, "admin_user_reset_mfa", "user", target.id, { diff: { mfaEnabled: { from: true, to: false } }, reason, sessionsRevoked: revoked }, transaction);
      });
      res.json({ ok: true, sessionsRevoked: revoked });
    } catch (e) {
      next(e);
    }
  });

  // ---- Ban / unban ----------------------------------------------------------
  app.post("/api/v1/admin/users/:id/ban", auth, admin, limit, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      if (!(await checkTarget(req, res, target))) return;
      const reason = needReason(req, res);
      if (!reason) return;
      if (!(await stepUp(req, res))) return;
      if (target.isDeleted) return fail(res, 409, "account_deleted");
      if (target.bannedAt) return fail(res, 409, "already_banned");
      const before = snapshot(target, ["status", "bannedAt", "suspensionReason"]);
      let revoked = 0;
      await sequelize.transaction(async (transaction) => {
        await target.update({ status: "suspended", suspendedAt: target.suspendedAt || new Date(), bannedAt: new Date(), suspensionReason: reason }, { transaction });
        revoked = await revokeSessions(target.id, transaction);
        await audit(req, "admin_user_ban", "user", target.id, { diff: diffOf(before, snapshot(target, ["status", "bannedAt", "suspensionReason"])), reason, sessionsRevoked: revoked }, transaction);
      });
      res.json({ ok: true, sessionsRevoked: revoked });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/users/:id/unban", auth, admin, limit, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      if (!(await checkTarget(req, res, target, { removesSuperAdmin: false }))) return;
      const reason = needReason(req, res);
      if (!reason) return;
      if (!target.bannedAt) return fail(res, 409, "not_banned");
      const before = snapshot(target, ["status", "bannedAt", "suspensionReason"]);
      await sequelize.transaction(async (transaction) => {
        await target.update({ status: "active", suspendedAt: null, bannedAt: null, suspensionReason: "" }, { transaction });
        await audit(req, "admin_user_unban", "user", target.id, { diff: diffOf(before, snapshot(target, ["status", "bannedAt", "suspensionReason"])), reason }, transaction);
      });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ---- Soft delete / restore / purge ---------------------------------------
  app.post("/api/v1/admin/users/:id/soft-delete", auth, admin, limit, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      if (!(await checkTarget(req, res, target))) return;
      const reason = needReason(req, res);
      if (!reason) return;
      if (!(await stepUp(req, res))) return;
      if (target.isDeleted) return fail(res, 409, "account_deleted");
      const fields = ["status", "isDeleted", "deletedAt"];
      const before = snapshot(target, fields);
      let revoked = 0;
      await sequelize.transaction(async (transaction) => {
        await target.update({ status: "deleted", isDeleted: true, deletedAt: new Date() }, { transaction });
        revoked = await revokeSessions(target.id, transaction);
        await audit(req, "admin_user_soft_delete", "user", target.id, { diff: diffOf(before, snapshot(target, fields)), reason, sessionsRevoked: revoked }, transaction);
      });
      res.json({ ok: true, sessionsRevoked: revoked });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/users/:id/restore", auth, admin, limit, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      if (!(await checkTarget(req, res, target, { removesSuperAdmin: false }))) return;
      const reason = needReason(req, res);
      if (!reason) return;
      if (!(await stepUp(req, res))) return;
      if (!target.isDeleted || target.purgedAt) return fail(res, 409, "not_restorable");
      if (!(await approvalGate(req, res, { action: "restore_user", targetType: "user", targetId: target.id, bind: target.id, payload: { userId: target.id } }))) return;
      const fields = ["status", "isDeleted", "deletedAt"];
      const before = snapshot(target, fields);
      await sequelize.transaction(async (transaction) => {
        await target.update({ status: "active", isDeleted: false, deletedAt: null, bannedAt: null, suspendedAt: null, suspensionReason: "" }, { transaction });
        await audit(req, "admin_user_restore", "user", target.id, { diff: diffOf(before, snapshot(target, fields)), reason, approvalId: req.body.approvalId }, transaction);
      });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/users/:id/purge", auth, admin, limit, async (req, res, next) => {
    try {
      const target = await loadTarget(req, res);
      if (!target) return;
      if (!(await checkTarget(req, res, target, { superOnly: true }))) return;
      const reason = needReason(req, res);
      if (!reason) return;
      if (!(await stepUp(req, res))) return;
      if (!target.isDeleted) return fail(res, 409, "not_deleted");
      if (target.purgedAt) return fail(res, 409, "already_purged");
      if (!(await approvalGate(req, res, { action: "purge_user", targetType: "user", targetId: target.id, bind: target.id, payload: { userId: target.id } }))) return;
      const before = { name: target.name, email: maskEmail(target.email), username: target.username, phone: target.phone ? maskPhone(target.phone) : null };
      const tag = target.id.replace(/-/g, "").slice(0, 12);
      await sequelize.transaction(async (transaction) => {
        await target.update(
          {
            name: "Deleted user", username: `purged_${tag}`, email: `purged-${tag}@deleted.invalid`, phone: null, bio: "", location: "", avatarUrl: "",
            skills: "[]", googleId: null, passwordHash: "!purged", mfaEnabledAt: null, mfaSecretEnc: null, mfaRecoveryHashes: null, mfaLastStep: null,
            discoverable: false, messagesEnabled: false, purgedAt: new Date(),
          },
          { transaction },
        );
        await revokeSessions(target.id, transaction);
        await VerificationToken.destroy({ where: { UserId: target.id }, transaction });
        await audit(req, "admin_user_purge", "user", target.id, { diff: { name: { from: before.name, to: "Deleted user" }, email: { from: before.email, to: "purged" }, phone: { from: before.phone, to: null }, username: { from: before.username, to: `purged_${tag}` } }, reason, approvalId: req.body.approvalId }, transaction);
      });
      res.json({ ok: true, purged: true });
    } catch (e) {
      next(e);
    }
  });

  // ---- Impersonation --------------------------------------------------------
  app.post("/api/v1/admin/users/:id/impersonate", auth, admin, limit, async (req, res, next) => {
    try {
      if (req.session?.impersonatedById) return fail(res, 403, "impersonation_read_only");
      const target = await loadTarget(req, res);
      if (!target) return;
      if (!(await checkTarget(req, res, target, { removesSuperAdmin: false }))) return;
      const reason = needReason(req, res);
      if (!reason) return;
      if (!(await stepUp(req, res))) return;
      if (target.isDeleted || target.status !== "active") return fail(res, 409, "account_not_active");
      if (isStaff(target.role) && !(await approvalGate(req, res, { action: "impersonate_staff", targetType: "user", targetId: target.id, bind: target.id, payload: { userId: target.id } }))) return;
      const raw = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + IMPERSONATION_MS);
      await sequelize.transaction(async (transaction) => {
        await Session.create(
          {
            UserId: target.id, tokenHash: sha256(raw), expiresAt, ip: (req.ip || "").slice(0, 64),
            userAgent: (req.headers["user-agent"] || "").slice(0, 400), lastSeenAt: new Date(), impersonatedById: req.user.id,
          },
          { transaction },
        );
        await audit(req, "admin_user_impersonate_start", "user", target.id, { summary: `admin ${req.user.name} as user ${target.name}`, reason, staffTarget: isStaff(target.role), expiresAt: expiresAt.toISOString(), approvalId: req.body.approvalId || null }, transaction);
      });
      const maxAge = IMPERSONATION_MS;
      const adminToken = req.cookies?.[SESSION_COOKIE];
      if (adminToken) res.cookie(RETURN_COOKIE, adminToken, cookieOptions({ maxAge }));
      res.cookie(SESSION_COOKIE, raw, cookieOptions({ maxAge })).json({ ok: true, readOnly: true, expiresAt, user: { id: target.id, name: target.name } });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/impersonation/end", auth, async (req, res, next) => {
    try {
      const by = req.session?.impersonatedById;
      if (!by) return fail(res, 409, "not_impersonating");
      await AuditLog.create({
        UserId: by, action: "admin_user_impersonate_end", subjectType: "user", subjectId: req.user.id,
        details: JSON.stringify({ summary: `admin ${req.impersonation?.byName || by} as user ${req.user.name}`, ip: req.ip || "", requestId: req.id || "" }),
      });
      await req.session.destroy();
      const returnToken = req.cookies?.[RETURN_COOKIE];
      const back = returnToken
        ? await Session.findOne({ where: { tokenHash: sha256(returnToken), UserId: by, expiresAt: { [Op.gt]: new Date() }, revokedAt: null } })
        : null;
      res.clearCookie(RETURN_COOKIE, cookieOptions({ maxAge: 0 }));
      if (back) res.cookie(SESSION_COOKIE, returnToken, cookieOptions()).json({ ok: true, returnedToAdmin: true });
      else res.clearCookie(SESSION_COOKIE, cookieOptions({ maxAge: 0 })).json({ ok: true, returnedToAdmin: false });
    } catch (e) {
      next(e);
    }
  });

  // ---- Bulk actions ---------------------------------------------------------
  const csvOfUsers = (rows, pii) => {
    const head = ["id", "name", "username", "email", "phone", "role", "status", "persona", "language", "emailVerified", "createdAt", "lastLoginAt"];
    const lines = [csvLine(head)];
    for (const u of rows)
      lines.push(csvLine([u.id, u.name, u.username, pii ? u.email : maskEmail(u.email), pii ? u.phone : maskPhone(u.phone || null), u.role, u.status, u.persona, u.language, !!u.emailVerified, u.createdAt, u.lastLoginAt]));
    return lines.join("\r\n") + "\r\n";
  };
  const sendCsv = (res, name, text) => res.set("Content-Type", "text/csv; charset=utf-8").set("Content-Disposition", `attachment; filename="${name}"`).send(text);

  app.post("/api/v1/admin/users/bulk", auth, admin, limit, async (req, res, next) => {
    try {
      const b = body(req);
      const action = b.action;
      if (!BULK_ACTIONS.includes(action)) return fail(res, 400, "invalid_action");
      const ids = b.ids;
      if (!Array.isArray(ids) || !ids.length || ids.length > BULK_MAX_IDS || !ids.every((i) => typeof i === "string" && UUID_RE.test(i))) return fail(res, 400, "invalid_ids");
      if (new Set(ids).size !== ids.length) return fail(res, 400, "duplicate_ids");
      // The confirmation names the count: it must equal the real number of ids.
      if (!Number.isInteger(b.confirmCount) || b.confirmCount !== ids.length) return res.status(400).json({ error: "confirm_count_mismatch", count: ids.length });
      const reason = needReason(req, res);
      if (!reason) return;

      const params = {};
      if (action === "role") {
        if (!ROLE_LIST.includes(b.role)) return fail(res, 400, "invalid_role");
        params.role = b.role;
        if (isStaff(b.role) && req.user.role !== "super_admin") return denyStaff(req, res, "super_admin_required");
      }
      let tag = null;
      if (action === "tag") {
        if (typeof b.tagId !== "string" || !UUID_RE.test(b.tagId)) return fail(res, 400, "invalid_tag");
        tag = await Tag.findByPk(b.tagId);
        if (!tag) return fail(res, 400, "unknown_tag");
        params.tagId = tag.id;
      }
      let plan = null;
      if (action === "plan") {
        plan = typeof b.plan === "string" ? await Plan.findOne({ where: { code: b.plan, active: true } }) : null;
        if (!plan) return fail(res, 400, "unknown_plan");
        // A paid plan given for free is a comp and needs its own approval (admin billing).
        if (!isListed(plan)) return fail(res, 400, "price_not_set");
        if (!isFreePlan(plan)) return fail(res, 400, "paid_plan_requires_comp_approval");
        params.plan = plan.code;
      }
      const targets = await User.findAll({ where: { id: { [Op.in]: ids } } });
      if (targets.length !== ids.length) return fail(res, 400, "unknown_users");
      if (targets.some((u) => u.isDeleted)) return fail(res, 409, "account_deleted");
      if (targets.some((u) => isStaff(u.role)) && req.user.role !== "super_admin") return denyStaff(req, res, "super_admin_required");
      if (["suspend", "role"].includes(action)) {
        const demoted = targets.filter((u) => u.role === "super_admin" && (action === "suspend" || params.role !== "super_admin"));
        if (demoted.length && (await superAdminsLeft(User, Op, demoted.map((u) => u.id))) === 0) return fail(res, 409, "last_super_admin");
        if (ids.includes(req.user.id)) return fail(res, 400, "cannot_modify_self");
      }
      if (action !== "export" && action !== "tag" && !(await stepUp(req, res))) return;

      const bind = crypto.createHash("sha256").update(JSON.stringify({ action, ids: [...ids].sort(), params })).digest("hex").slice(0, 40);
      if (ids.length > BULK_APPROVAL_OVER && !(await approvalGate(req, res, { action: "bulk_users", targetType: "user_bulk", targetId: bind, bind, payload: { op: action, count: ids.length } }))) return;

      if (action === "export") {
        await audit(req, "admin_user_bulk_export", "user_bulk", bind, { count: ids.length, reason, approvalId: b.approvalId || null });
        return sendCsv(res, "users-selected.csv", csvOfUsers(targets, piiOk(req)));
      }
      let changed = 0;
      await sequelize.transaction(async (transaction) => {
        for (const u of targets) {
          let diff = {};
          if (action === "suspend") {
            if (u.status === "suspended") continue;
            const before = snapshot(u, ["status"]);
            await u.update({ status: "suspended", suspendedAt: new Date(), suspensionReason: reason }, { transaction });
            await revokeSessions(u.id, transaction);
            diff = diffOf(before, snapshot(u, ["status"]));
          } else if (action === "role") {
            if (u.role === params.role) continue;
            const before = snapshot(u, ["role"]);
            await u.update({ role: params.role }, { transaction });
            await revokeSessions(u.id, transaction);
            diff = diffOf(before, snapshot(u, ["role"]));
          } else if (action === "tag") {
            const [, created] = await UserTag.findOrCreate({ where: { UserId: u.id, TagId: tag.id }, defaults: { UserId: u.id, TagId: tag.id }, transaction });
            if (!created) continue;
            diff = { tag: { from: null, to: tag.name } };
          } else if (action === "plan") {
            const have = await Subscription.findOne({ where: { UserId: u.id, PlanId: plan.id, status: { [Op.in]: ["free", "active"] } }, transaction });
            if (have) continue;
            await Subscription.create({ UserId: u.id, PlanId: plan.id, billingCycle: "monthly", status: "free", amountEgp: 0, provider: "admin", startsAt: new Date() }, { transaction });
            diff = { plan: { from: null, to: plan.code } };
          }
          changed++;
          await audit(req, `admin_user_bulk_${action}`, "user", u.id, { diff, reason, bulk: bind }, transaction);
        }
        await audit(req, `admin_user_bulk_${action}_summary`, "user_bulk", bind, { count: ids.length, changed, params, reason, approvalId: b.approvalId || null }, transaction);
      });
      res.json({ ok: true, action, count: ids.length, changed });
    } catch (e) {
      next(e);
    }
  });

  // ---- CSV import -----------------------------------------------------------
  const csvBody = (req, res, next) =>
    express.text({ type: ["text/csv", "text/plain"], limit: IMPORT_MAX_BYTES })(req, res, (err) => {
      if (err?.type === "entity.too.large" || err?.status === 413) return fail(res, 413, "file_too_large");
      next(err);
    });

  const sign = (userId, hash, exp) => crypto.createHmac("sha256", dryRunKey).update(`${userId}|${hash}|${exp}`).digest("hex");

  async function validateImport(text) {
    const rows = parseCsv(text);
    if (!rows.length) throw Object.assign(new Error("empty_file"), { status: 400 });
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const unknown = header.filter((h) => !IMPORT_COLUMNS.includes(h));
    if (unknown.length || new Set(header).size !== header.length || !header.includes("name") || !header.includes("email"))
      throw Object.assign(new Error("invalid_header"), { status: 400, fields: unknown });
    const data = rows.slice(1);
    if (data.length > IMPORT_MAX_ROWS) throw Object.assign(new Error("too_many_rows"), { status: 400 });
    const objs = data.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
    const emails = objs.map((o) => str(o.email, 254)?.toLowerCase()).filter((e) => e && EMAIL_RE.test(e));
    const names = objs.map((o) => str(o.username, 30)?.toLowerCase()).filter(Boolean);
    const takenEmails = new Set(emails.length ? (await User.findAll({ where: { email: { [Op.in]: emails } }, attributes: ["email"] })).map((u) => u.email) : []);
    const takenNames = new Set(names.length ? (await User.findAll({ where: { username: { [Op.in]: names } }, attributes: ["username"] })).map((u) => u.username) : []);
    const slugs = [...new Set(objs.flatMap((o) => (o.communities ? o.communities.split(";").map((s) => s.trim()).filter(Boolean) : [])))];
    const comms = new Map((slugs.length ? await Community.findAll({ where: { slug: { [Op.in]: slugs } } }) : []).map((c) => [c.slug, c]));
    const planCodes = [...new Set(objs.map((o) => o.plan).filter(Boolean))];
    const plans = new Map((planCodes.length ? await Plan.findAll({ where: { code: { [Op.in]: planCodes }, active: true } }) : []).map((p) => [p.code, p]));
    const seenE = new Set();
    const seenU = new Set();
    return objs.map((o, i) => {
      const errors = [];
      const name = str(o.name, 100);
      const email = str(o.email, 254)?.toLowerCase();
      const username = o.username ? str(o.username, 30)?.toLowerCase() : "";
      const phone = o.phone ? str(o.phone, 20) : null;
      const persona = o.persona || "launchpad";
      const language = o.language || "ar";
      if (!name || name.length < 2) errors.push("invalid_name");
      if (!email || !EMAIL_RE.test(email)) errors.push("invalid_email");
      else if (takenEmails.has(email)) errors.push("email_taken");
      else if (seenE.has(email)) errors.push("duplicate_email_in_file");
      if (email) seenE.add(email);
      if (o.username && (!username || !USERNAME_RE.test(username))) errors.push("invalid_username");
      else if (username && takenNames.has(username)) errors.push("username_taken");
      else if (username && seenU.has(username)) errors.push("duplicate_username_in_file");
      if (username) seenU.add(username);
      if (o.phone && (!phone || !PHONE_RE.test(phone))) errors.push("invalid_phone");
      if (!PERSONAS.includes(persona)) errors.push("invalid_persona");
      if (!LANGUAGES.includes(language)) errors.push("invalid_language");
      const communities = o.communities ? o.communities.split(";").map((s) => s.trim()).filter(Boolean) : [];
      if (communities.length > 20 || communities.some((s) => !comms.has(s))) errors.push("unknown_community");
      let plan = null;
      if (o.plan) {
        plan = plans.get(o.plan) || null;
        if (!plan) errors.push("unknown_plan");
        else if (!isListed(plan)) errors.push("price_not_set");
        else if (!isFreePlan(plan)) errors.push("paid_plan_not_allowed");
      }
      return {
        row: i + 2, ok: !errors.length, errors, email: email || o.email.slice(0, 254),
        value: errors.length ? null : { name, email, username: username || "u" + crypto.randomBytes(6).toString("hex"), phone, persona, language, communities: communities.map((s) => comms.get(s)), plan },
      };
    });
  }

  app.post("/api/v1/admin/users/import", auth, admin, limit, csvBody, async (req, res, next) => {
    try {
      const text = typeof req.body === "string" ? req.body : typeof req.body?.csv === "string" ? req.body.csv : null;
      if (!text) return fail(res, 400, "csv_required");
      if (Buffer.byteLength(text) > IMPORT_MAX_BYTES) return fail(res, 413, "file_too_large");
      const dryRun = req.query.dryRun === "true";
      const hash = sha256(text);
      let exp;
      if (!dryRun) {
        const [e, mac] = String(req.query.dryRunId || "").split(".");
        const good = mac && /^\d+$/.test(e) && Number(e) > Date.now() && mac.length === 64 && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(sign(req.user.id, hash, e)));
        if (!req.query.dryRunId) return fail(res, 400, "dry_run_required");
        if (!good) return fail(res, 400, "dry_run_invalid");
      }
      let report;
      try {
        report = await validateImport(text);
      } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message, ...(err.fields?.length ? { fields: err.fields } : {}) });
        throw err;
      }
      const summary = (rows) => rows.map(({ row, ok, errors, email }) => ({ row, ok, errors, email }));
      if (dryRun) {
        exp = Date.now() + DRY_RUN_TTL_MS;
        return res.json({
          dryRun: true, dryRunId: `${exp}.${sign(req.user.id, hash, exp)}`, expiresAt: new Date(exp),
          total: report.length, valid: report.filter((r) => r.ok).length, invalid: report.filter((r) => !r.ok).length, rows: summary(report),
        });
      }
      const created = [];
      const failed = [];
      for (const r of report) {
        if (!r.ok) { failed.push({ row: r.row, errors: r.errors }); continue; }
        const v = r.value;
        try {
          // Same invite path as POST /admin/users: random unusable password, one-time set-password link.
          const passwordHash = await hashPassword(crypto.randomBytes(32).toString("hex"));
          const u = await sequelize.transaction(async (transaction) => {
            const nu = await User.create({ name: v.name, email: v.email, username: v.username, phone: v.phone, role: "member", persona: v.persona, language: v.language, status: "active", passwordHash, authProvider: "password", emailVerified: false }, { transaction });
            for (const c of v.communities) await Membership.create({ UserId: nu.id, CommunityId: c.id }, { transaction });
            if (v.plan) await Subscription.create({ UserId: nu.id, PlanId: v.plan.id, billingCycle: "monthly", status: "free", amountEgp: 0, provider: "admin", startsAt: new Date() }, { transaction });
            await audit(req, "admin_user_import_create", "user", nu.id, { diff: diffOf({}, { name: v.name, username: v.username, email: maskEmail(v.email), role: "member" }), row: r.row }, transaction);
            return nu;
          });
          const raw = await issueVerificationToken(VerificationToken, u.id, "password_reset", INVITE_TTL_MS);
          await enqueueEmail(u.email, "adminInvite", { name: u.name, link: `${config.frontendUrl}/reset-password?token=${raw}` });
          created.push({ row: r.row, id: u.id });
        } catch (err) {
          if (err?.name === "SequelizeUniqueConstraintError") failed.push({ row: r.row, errors: ["email_or_username_taken"] });
          else throw err;
        }
      }
      await audit(req, "admin_user_import", "user_bulk", hash.slice(0, 40), { created: created.length, failed: failed.length, rows: report.length });
      res.status(201).json({ ok: true, created: created.length, failed: failed.length, createdRows: created, failedRows: failed });
    } catch (e) {
      next(e);
    }
  });

  // ---- Filtered CSV export --------------------------------------------------
  app.post("/api/v1/admin/users/export", auth, admin, limit, async (req, res, next) => {
    try {
      const b = body(req);
      const reason = needReason(req, res);
      if (!reason) return;
      const where = {};
      if (b.role !== undefined) { if (!ROLE_LIST.includes(b.role)) return fail(res, 400, "invalid_role"); where.role = b.role; }
      if (b.status !== undefined) { if (!["active", "suspended", "deleted"].includes(b.status)) return fail(res, 400, "invalid_status"); where.status = b.status; }
      if (b.persona !== undefined) { if (!PERSONAS.includes(b.persona)) return fail(res, 400, "invalid_persona"); where.persona = b.persona; }
      if (b.emailVerified !== undefined) { if (typeof b.emailVerified !== "boolean") return fail(res, 400, "invalid_email_verified"); where.emailVerified = b.emailVerified; }
      const range = {};
      for (const [k, op] of [["createdFrom", Op.gte], ["createdTo", Op.lte]]) {
        if (b[k] === undefined) continue;
        const d = new Date(b[k]);
        if (Number.isNaN(d.getTime())) return fail(res, 400, "invalid_date");
        range[op] = d;
      }
      if (Reflect.ownKeys(range).length) where.createdAt = range;
      if (isStaff(where.role || "member") && req.user.role !== "super_admin") return denyStaff(req, res, "super_admin_required");
      // Staff accounts are exported only by a super_admin.
      if (req.user.role !== "super_admin" && where.role === undefined) where.role = "member";
      const rows = await User.findAll({ where, order: [["createdAt", "ASC"]], limit: EXPORT_MAX_ROWS + 1 });
      if (rows.length > EXPORT_MAX_ROWS) return fail(res, 400, "too_many_rows");
      await audit(req, "admin_user_export", "user_bulk", "filtered", { filters: { ...b, reason: undefined }, count: rows.length, reason, piiMasked: !piiOk(req) });
      sendCsv(res, "users.csv", csvOfUsers(rows, piiOk(req)));
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAdminUserActionRoutes, impersonationGuard };
