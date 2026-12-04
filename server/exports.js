// COM-ADM-08 (matrix ADM-13, SEC-04): export centre.
//   POST /api/v1/admin/exports { kind, reason, mfaCode } -> text/csv
// Super admin only (a separate right from admin). Every export asks for the
// two-step code again (or a recovery code), needs a reason, and writes one
// audit row with the row count and the reason. CSV only. Member rows carry no
// email or phone. Cells that could run as a spreadsheet formula are quoted.
import { createLimiter } from "./ratelimit.js";
import { checkSecondFactor } from "./mfa.js";

export const MAX_ROWS = 10000;
const AUDIT_DAYS = 90;

// A cell starting with = + - @ (or a tab or carriage return) can run as a
// formula when the file is opened in a spreadsheet: prefix it with a quote.
export function csvCell(v) {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (header, rows) => [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

const exportLimiter = createLimiter({
  name: "export",
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_EXPORT_PER_HOUR) || 10,
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
});

export function registerExportRoutes(app, deps) {
  const { Op, User, AuditLog, auth, superAdmin, fail, clean, audit, denyStaff } = deps;

  const KINDS = {
    members: {
      header: ["id", "name", "username", "role", "status", "persona", "createdAt", "lastLoginAt"],
      async rows() {
        const users = await User.findAll({
          where: { isDeleted: false },
          attributes: ["id", "name", "username", "role", "status", "persona", "createdAt", "lastLoginAt"],
          order: [["createdAt", "ASC"], ["id", "ASC"]],
          limit: MAX_ROWS + 1,
        });
        return users.map((u) => [u.id, u.name, u.username, u.role, u.status, u.persona, u.createdAt, u.lastLoginAt]);
      },
    },
    audit: {
      header: ["createdAt", "action", "actorId", "actorUsername", "subjectType", "subjectId", "details"],
      async rows() {
        const since = new Date(Date.now() - AUDIT_DAYS * 86400_000);
        const items = await AuditLog.findAll({
          where: { createdAt: { [Op.gte]: since } },
          include: [{ model: User, attributes: ["username"] }],
          order: [["createdAt", "DESC"], ["id", "DESC"]],
          limit: MAX_ROWS + 1,
        });
        return items.map((r) => [r.createdAt, r.action, r.UserId, r.User?.username || "", r.subjectType, r.subjectId, r.details]);
      },
    },
  };

  app.post("/api/v1/admin/exports", auth, superAdmin, exportLimiter, async (req, res, next) => {
    try {
      const kind = String(req.body?.kind || "");
      if (!Object.hasOwn(KINDS, kind)) return fail(res, 400, "invalid_kind");
      const reason = clean(req.body?.reason, 300);
      if (reason.length < 10) return fail(res, 400, "reason_required");
      // Step-up: two-step sign-in must be on, and its code is asked again here.
      const me = await User.findByPk(req.user.id);
      if (!me?.mfaEnabledAt) return denyStaff(req, res, "mfa_setup_required", "mfa");
      const code = String(req.body?.mfaCode || "").slice(0, 32);
      if (!code.trim()) return fail(res, 401, "mfa_code_required");
      const factor = await checkSecondFactor(me, code);
      if (!factor.ok) return fail(res, 401, "invalid_mfa_code");
      const rows = await KINDS[kind].rows();
      if (rows.length > MAX_ROWS) return fail(res, 409, "export_too_large");
      await audit(req, `export_${kind}`, "export", kind, `rows:${rows.length} via:${factor.via} reason:${reason}`);
      const day = new Date().toISOString().slice(0, 10);
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="usam-${kind}-${day}.csv"`);
      res.set("Cache-Control", "no-store");
      // BOM so spreadsheet apps read Arabic names as UTF-8.
      res.send("\uFEFF" + toCsv(KINDS[kind].header, rows));
    } catch (e) {
      next(e);
    }
  });
}

export default { registerExportRoutes };
