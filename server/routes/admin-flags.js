// Feature flags: list, create, update, delete, targeting (spec section 7, item 13; migration 0023).
//   GET    /api/v1/admin/feature-flags        admin+   every flag, with description AR/EN, roles, percent, builtIn
//   POST   /api/v1/admin/feature-flags        admin+   create { key, enabled?, descriptionAr?, descriptionEn?, roles?, rolloutPercent? }
//   PUT    /api/v1/admin/feature-flags/:key   admin+   update (creates a missing flag, as before)
//   DELETE /api/v1/admin/feature-flags/:key   admin+   delete; 409 flag_builtin for flags the code reads
// Every write is audited with before/after, IP and request id.
import { FLAG_KEY_RE, BUILTIN_FLAG_KEYS, checkFlagBody, flagView } from "../flags.js";

const snapshot = (f) => {
  const v = flagView(f);
  return { enabled: v.enabled, descriptionAr: v.descriptionAr, descriptionEn: v.descriptionEn, roles: v.roles, rolloutPercent: v.rolloutPercent };
};
const diff = (before, after) => {
  const out = {};
  for (const k of Object.keys(after)) {
    if (JSON.stringify(before?.[k]) !== JSON.stringify(after[k])) out[k] = { from: before?.[k] ?? null, to: after[k] };
  }
  return out;
};

export function registerAdminFlagRoutes(app, { FeatureFlag, auth, admin, fail, clean, audit }) {
  app.get("/api/v1/admin/feature-flags", auth, admin, async (req, res, next) => {
    try {
      const items = await FeatureFlag.findAll({ order: [["key", "ASC"]] });
      res.json({ items: items.map(flagView) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/feature-flags", auth, admin, async (req, res, next) => {
    try {
      const key = typeof req.body?.key === "string" ? req.body.key.trim() : "";
      if (!FLAG_KEY_RE.test(key)) return fail(res, 400, "invalid_key");
      const checked = checkFlagBody(req.body || {});
      if (!checked.ok) return fail(res, 400, checked.error);
      if (await FeatureFlag.findOne({ where: { key }, attributes: ["id"] })) return fail(res, 409, "flag_exists");
      const v = checked.values;
      const item = await FeatureFlag.create({
        key,
        enabled: v.enabled ?? false,
        description: v.descriptionEn || v.descriptionAr || "",
        ...v,
      });
      await audit(req, "create_feature_flag", "feature_flag", item.id, { key, after: snapshot(item) });
      res.status(201).json({ item: flagView(item) });
    } catch (e) {
      next(e);
    }
  });

  // PUT keeps its old contract ({ enabled, description } toggles a flag, and a
  // missing flag is created) and also accepts the new fields.
  app.put("/api/v1/admin/feature-flags/:key", auth, admin, async (req, res, next) => {
    try {
      const body = req.body || {};
      if (typeof body.enabled !== "boolean") return fail(res, 400, "invalid_flag");
      const key = clean(req.params.key, 80);
      const checked = checkFlagBody(body);
      if (!checked.ok) return fail(res, 400, checked.error);
      const legacy = clean(body.description, 240);
      let item = await FeatureFlag.findOne({ where: { key } });
      // An existing flag can always be toggled, even when its key predates the key pattern.
      // Only creating a new flag needs a valid key.
      if (!item && !FLAG_KEY_RE.test(key)) return fail(res, 400, "invalid_key");
      const created = !item;
      if (!item) item = await FeatureFlag.create({ key, enabled: body.enabled, description: legacy });
      const before = created ? null : snapshot(item);
      const v = { ...checked.values };
      if (legacy && v.descriptionEn === undefined) {
        v.descriptionEn = legacy;
        v.description = legacy;
      } else if (v.descriptionEn) v.description = v.descriptionEn;
      await item.update(v);
      const after = snapshot(item);
      await audit(req, "update_feature_flag", "feature_flag", item.id, { key, created, diff: diff(before, after) });
      res.json({ key, enabled: item.enabled, item: flagView(item) });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/admin/feature-flags/:key", auth, admin, async (req, res, next) => {
    try {
      const key = clean(req.params.key, 80);
      if (BUILTIN_FLAG_KEYS.includes(key)) return fail(res, 409, "flag_builtin");
      const item = await FeatureFlag.findOne({ where: { key } });
      if (!item) return fail(res, 404, "not_found");
      const before = snapshot(item);
      await item.destroy();
      await audit(req, "delete_feature_flag", "feature_flag", item.id, { key, before });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}
