// 0011_hub_content_versions
// HubContentVersions (COM-ADM-11): draft, published and archived versions of
// the hub landing text. Created from the model with CREATE TABLE IF NOT
// EXISTS and its indexes. Additive only: nothing existing is changed, and
// with no rows the public page keeps using the built-in text.
import { HubContentVersion } from "../db.js";

export const name = "0011_hub_content_versions";

// Same pattern as 0006, 0007, 0009 and 0010 (model sync, outside the
// migration transaction). Re-running it is safe.
export async function up() {
  await HubContentVersion.sync();
}

// Drops only the table this migration added.
export async function down(qi, Sequelize, t) {
  await qi.dropTable("HubContentVersions", { transaction: t });
  // PostgreSQL keeps the ENUM type when the table goes; remove it so a later
  // up starts clean. SQLite has no types.
  if (qi.sequelize.getDialect() === "postgres")
    await qi.sequelize.query('DROP TYPE IF EXISTS "enum_HubContentVersions_status"', { transaction: t });
}
