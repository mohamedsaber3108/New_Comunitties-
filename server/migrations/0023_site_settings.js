// 0023_site_settings
// Site settings and richer feature flags (spec section 7, items 11 and 13).
//   SiteSettings (new table): one row per setting, JSON text value.
//   FeatureFlags: descriptionAr, descriptionEn, roles (JSON array), rolloutPercent.
// Additive and safe to run again; safe on a fresh database built from the models.
import { SiteSetting } from "../db.js";

export const name = "0023_site_settings";

async function addIfMissing(qi, table, col, spec, t) {
  const desc = await qi.describeTable(table);
  if (!desc[col]) await qi.addColumn(table, col, spec, { transaction: t });
}

export async function up(qi, Sequelize, t) {
  const T = Sequelize;
  await addIfMissing(qi, "FeatureFlags", "descriptionAr", { type: T.STRING(240), allowNull: false, defaultValue: "" }, t);
  await addIfMissing(qi, "FeatureFlags", "descriptionEn", { type: T.STRING(240), allowNull: false, defaultValue: "" }, t);
  await addIfMissing(qi, "FeatureFlags", "roles", { type: T.TEXT, allowNull: false, defaultValue: "[]" }, t);
  await addIfMissing(qi, "FeatureFlags", "rolloutPercent", { type: T.INTEGER, allowNull: false, defaultValue: 100 }, t);
  await SiteSetting.sync();
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("SiteSettings", { transaction: t });
  const drop = async (col) => {
    const desc = await qi.describeTable("FeatureFlags");
    if (desc[col])
      await qi.sequelize.query(`ALTER TABLE ${qi.quoteIdentifier("FeatureFlags")} DROP COLUMN ${qi.quoteIdentifier(col)}`, { transaction: t });
  };
  for (const c of ["rolloutPercent", "roles", "descriptionEn", "descriptionAr"]) await drop(c);
}
