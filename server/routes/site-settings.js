// Site settings (spec section 7, item 11; migration 0023).
//   GET   /api/v1/admin/settings   super_admin  every setting + the allowed choices
//   PATCH /api/v1/admin/settings   super_admin  change some settings, audited with before/after
//   GET   /api/v1/site-settings    public       read-only view, no secrets, never an inactive banner
import crypto from "node:crypto";
import { SiteSetting, sequelize } from "../db.js";
import {
  ACCENTS,
  BANNER_LEVELS,
  LEGAL_MAX,
  SETTING_KEYS,
  SOCIAL_HOSTS,
  assetExists,
  getPublicSettings,
  invalidateSettingsCache,
  loadSettings,
  validatePatch,
} from "../site-settings.js";

// Long legal text is shortened in the audit row; the length still shows a change.
const brief = (v) => (typeof v === "string" && v.length > 120 ? `${v.slice(0, 120)}… (${v.length} chars)` : v);

// sha256 of the full value, so an edit past the shortened text still shows as a change.
const sha = (v) => (typeof v === "string" && v.length > 120 ? crypto.createHash("sha256").update(v).digest("hex") : undefined);
const entry = (from, to) => ({ from: brief(from), to: brief(to), ...(sha(from) || sha(to) ? { fromSha: sha(from) ?? null, toSha: sha(to) ?? null } : {}) });

export function registerSiteSettingRoutes(app, { auth, superAdmin, audit }) {
  app.get("/api/v1/admin/settings", auth, superAdmin, async (req, res, next) => {
    try {
      const rows = await SiteSetting.findAll({ attributes: ["key", "updatedAt"] });
      res.json({
        values: await loadSettings(),
        updatedAt: Object.fromEntries(rows.map((r) => [r.key, r.updatedAt])),
        options: { accents: ACCENTS, levels: BANNER_LEVELS, socialHosts: SOCIAL_HOSTS, legalMax: LEGAL_MAX, keys: SETTING_KEYS },
      });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/admin/settings", auth, superAdmin, async (req, res, next) => {
    try {
      const current = await loadSettings();
      const r = await validatePatch(req.body, current, { assetExists: (id) => assetExists(id, req.user.id) });
      if (!r.ok) return res.status(400).json({ error: r.error, field: r.field });
      const keys = Object.keys(r.changes);
      if (keys.length) {
        await sequelize.transaction(async (transaction) => {
          for (const key of keys) {
            const value = JSON.stringify(r.changes[key]);
            const row = await SiteSetting.findOne({ where: { key }, transaction });
            if (row) await row.update({ value, updatedBy: req.user.id }, { transaction });
            else await SiteSetting.create({ key, value, updatedBy: req.user.id }, { transaction });
          }
          const diff = Object.fromEntries(keys.map((k) => [k, entry(current[k], r.changes[k])]));
          await audit(req, "update_site_settings", "site_settings", "site", { keys, diff }, transaction);
        });
        invalidateSettingsCache();
      }
      res.json({ values: await loadSettings(), changed: keys });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/site-settings", async (req, res, next) => {
    try {
      // no-cache = the browser revalidates every time (cheap 304); the server cache is the short one.
      res.set("Cache-Control", "no-cache");
      res.json(await getPublicSettings());
    } catch (e) {
      next(e);
    }
  });
}
