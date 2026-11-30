// 0010_moderation
// ModerationActions (mutes and community bans) and ModerationAppeals
// (COM-ADM-06). Created from the models with CREATE TABLE IF NOT EXISTS and
// their indexes. Additive only.
import { ModerationAction, ModerationAppeal } from "../db.js";

export const name = "0010_moderation";

// Same pattern as 0006, 0007 and 0009 (model sync, outside the migration
// transaction). Each sync is CREATE TABLE IF NOT EXISTS, so if the second one
// fails, a re-run creates only the missing table.
export async function up() {
  await ModerationAction.sync();
  await ModerationAppeal.sync();
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("ModerationAppeals", { transaction: t });
  await qi.dropTable("ModerationActions", { transaction: t });
  // PostgreSQL keeps the ENUM types when the tables go; remove them so a
  // later up starts clean. SQLite has no types.
  if (qi.sequelize.getDialect() === "postgres") {
    for (const type of ["enum_ModerationAppeals_status", "enum_ModerationActions_scope", "enum_ModerationActions_kind"])
      await qi.sequelize.query(`DROP TYPE IF EXISTS "${type}"`, { transaction: t });
  }
}
