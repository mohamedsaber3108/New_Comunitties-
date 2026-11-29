// Admin status views and in-app inbox (COM-ADM-04, plan A-05; matrix ADM-11, ADM-12).
//   GET  /api/v1/admin/status            admin+  app, database, last backup,
//                                                integrations (set or not, NEVER a value), flags
//   GET  /api/v1/admin/inbox             admin+  open work, derived from live state
//   POST /api/v1/admin/inbox/:key/ack    admin+  hide one item until it changes
// In-app only: nothing here sends email or messages.

import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const STARTED_AT = new Date();
// Backups are written by deploy/install-alongside.sh to <data>/backups, next
// to <data>/media. BACKUP_DIR overrides it.
const backupDir = () =>
  process.env.BACKUP_DIR || path.join(path.dirname(path.resolve(config.storage.localDir)), "backups");

export function lastBackup(dir = backupDir()) {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".dump"))
      .map((f) => ({ name: f, ...fs.statSync(path.join(dir, f)) }))
      .filter((f) => f.size > 0);
    if (!files.length) return { found: false, dir, count: 0 };
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return { found: true, dir, count: files.length, name: files[0].name, at: new Date(files[0].mtimeMs).toISOString(), bytes: files[0].size };
  } catch {
    return { found: false, dir, count: 0, unreadable: true };
  }
}

// Integrations: only "is it set", never the value. Names match .env.example.
const set = (v) => typeof v === "string" && v.trim() !== "";
export function integrations(env = process.env) {
  return [
    { key: "email", envNames: ["EMAIL_PROVIDER", "EMAIL_FROM"], set: set(env.EMAIL_PROVIDER) && env.EMAIL_PROVIDER !== "console" && set(env.EMAIL_FROM) },
    { key: "paymob", envNames: ["PAYMOB_ENABLED", "PAYMOB_API_KEY", "PAYMOB_SECRET_KEY", "PAYMOB_HMAC_SECRET"], set: env.PAYMOB_ENABLED === "true" && set(env.PAYMOB_API_KEY) && set(env.PAYMOB_SECRET_KEY) && set(env.PAYMOB_HMAC_SECRET) },
    { key: "google_sign_in", envNames: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], set: set(env.GOOGLE_CLIENT_ID) && set(env.GOOGLE_CLIENT_SECRET) },
    { key: "s3_storage", envNames: ["STORAGE_DRIVER", "S3_BUCKET"], set: env.STORAGE_DRIVER === "s3" && set(env.S3_BUCKET) },
    { key: "staff_mfa", envNames: ["REQUIRE_ADMIN_MFA", "MFA_ENCRYPTION_KEY"], set: env.REQUIRE_ADMIN_MFA === "true" && set(env.MFA_ENCRYPTION_KEY) },
    { key: "error_tracking", envNames: ["SENTRY_DSN"], set: set(env.SENTRY_DSN) },
    { key: "background_worker", envNames: ["WORKER_ENABLED"], set: env.WORKER_ENABLED !== "false" },
  ];
}

export function registerStatusRoutes(app, deps) {
  const { sequelize, Op, auth, admin, fail, clean, audit, FeatureFlag, Report, ApprovalRequest, OutboxMessage, Organization, Mentor, ContactRequest, AdminInboxAck } = deps;

  app.get("/api/v1/admin/status", auth, admin, async (req, res, next) => {
    try {
      let lastMigration = null;
      try {
        const [rows] = await sequelize.query("SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1");
        lastMigration = rows[0]?.name || null;
      } catch {
        lastMigration = null; // dev and test databases use sync(), not migrations
      }
      const flags = await FeatureFlag.findAll({ attributes: ["key", "enabled"], order: [["key", "ASC"]] });
      res.json({
        checkedAt: new Date().toISOString(),
        app: {
          env: config.env,
          gitSha: process.env.GIT_SHA || null,
          startedAt: STARTED_AT.toISOString(),
          uptimeSeconds: Math.round(process.uptime()),
        },
        database: { dialect: sequelize.getDialect(), lastMigration },
        backup: lastBackup(),
        integrations: integrations(),
        flags: flags.map((f) => ({ key: f.key, enabled: f.enabled })),
      });
    } catch (e) {
      next(e);
    }
  });

  // Each item: what, when (oldest open), impact, deep link (admin tab), count.
  // The fingerprint changes when the count or the newest time changes.
  async function inboxItems(user) {
    const oldestNewest = async (Model, where) => {
      const [count, oldest, newest] = await Promise.all([
        Model.count({ where }),
        Model.min("createdAt", { where }),
        Model.max("createdAt", { where }),
      ]);
      return { count, oldest, newest };
    };
    const defs = [
      { key: "reports_open", impact: "high", tab: "reports", en: "Open reports to review", ar: "بلاغات مفتوحة للمراجعة", q: [Report, { status: "open" }] },
      {
        key: "approvals_waiting",
        impact: "high",
        tab: "approvals",
        en: "Approval requests waiting for another admin",
        ar: "طلبات موافقة تنتظر مديرًا آخر",
        q: [ApprovalRequest, { status: "pending", expiresAt: { [Op.gt]: new Date() }, requestedById: { [Op.ne]: user.id } }],
      },
      ...(user.role === "super_admin"
        ? [{ key: "approvals_needs_review", impact: "high", tab: "approvals", en: "Approved actions that did not finish (needs review)", ar: "إجراءات معتمدة لم تكتمل (تحتاج مراجعة)", q: [ApprovalRequest, { [Op.or]: [{ status: "needs_review" }, { status: "approved", executedAt: null }] }] }]
        : []),
      { key: "jobs_failed", impact: "medium", tab: "jobs", en: "Background jobs that failed", ar: "مهام خلفية فشلت", q: [OutboxMessage, { status: { [Op.in]: ["failed", "dead"] } }] },
      { key: "contact_open", impact: "medium", tab: "contact", en: "Open contact requests", ar: "طلبات تواصل مفتوحة", q: [ContactRequest, { status: "open" }] },
      { key: "organizations_pending", impact: "low", tab: "organizations", en: "Organizations waiting for review", ar: "مؤسسات تنتظر المراجعة", q: [Organization, { status: "pending" }] },
      { key: "mentors_pending", impact: "low", tab: "mentors", en: "Mentor profiles waiting for approval", ar: "ملفات مرشدين تنتظر الاعتماد", q: [Mentor, { published: false }] },
    ];
    const items = [];
    for (const d of defs) {
      const { count, oldest, newest } = await oldestNewest(...d.q);
      if (!count) continue;
      items.push({
        key: d.key,
        what: { en: d.en, ar: d.ar },
        count,
        since: oldest ? new Date(oldest).toISOString() : null,
        impact: d.impact,
        link: `/admin?tab=${d.tab}`,
        tab: d.tab,
        fingerprint: `${count}|${newest ? new Date(newest).toISOString() : ""}`,
      });
    }
    // Backup older than 36 hours (or none found) on a production server.
    if (config.env === "production") {
      const b = lastBackup();
      const old = !b.found || Date.now() - Date.parse(b.at) > 36 * 3600_000;
      if (old)
        items.push({
          key: "backup_stale",
          what: { en: "No database backup in the last 36 hours", ar: "لا توجد نسخة احتياطية لقاعدة البيانات خلال 36 ساعة" },
          count: 1,
          since: b.at || null,
          impact: "high",
          link: "/admin?tab=status",
          tab: "status",
          fingerprint: `backup|${b.name || "none"}`,
        });
    }
    return items;
  }

  app.get("/api/v1/admin/inbox", auth, admin, async (req, res, next) => {
    try {
      const items = await inboxItems(req.user);
      const acks = await AdminInboxAck.findAll({ where: { UserId: req.user.id } });
      const acked = new Map(acks.map((a) => [a.key, a.fingerprint]));
      const rank = { high: 0, medium: 1, low: 2 };
      const show = req.query.all === "true";
      const out = items
        .map((i) => ({ ...i, acknowledged: acked.get(i.key) === i.fingerprint }))
        .filter((i) => show || !i.acknowledged)
        .sort((a, b) => rank[a.impact] - rank[b.impact] || String(a.since).localeCompare(String(b.since)));
      res.json({ items: out, unacknowledged: items.filter((i) => acked.get(i.key) !== i.fingerprint).length });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/inbox/:key/ack", auth, admin, async (req, res, next) => {
    try {
      const key = clean(req.params.key, 80);
      const item = (await inboxItems(req.user)).find((i) => i.key === key);
      if (!item) return fail(res, 404, "not_found");
      const [row, created] = await AdminInboxAck.findOrCreate({
        where: { UserId: req.user.id, key },
        defaults: { fingerprint: item.fingerprint },
      });
      if (!created) await row.update({ fingerprint: item.fingerprint });
      await audit(req, "inbox_ack", "inbox", key, item.fingerprint);
      res.json({ ok: true, key, fingerprint: item.fingerprint });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerStatusRoutes };
