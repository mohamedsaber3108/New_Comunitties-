// 0010_moderation
// ModerationActions (mutes and community bans) and ModerationAppeals
// (COM-ADM-06). Created from the models with CREATE TABLE IF NOT EXISTS and
// their indexes. Additive only.
import { ModerationAction, ModerationAppeal } from "../db.js";

export const name = "0010_moderation";

// Same pattern as 0006, 0007 and 0009 (model sync).
export async function up() {
  await ModerationAction.sync();
  await ModerationAppeal.sync();
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("ModerationAppeals", { transaction: t });
  await qi.dropTable("ModerationActions", { transaction: t });
}
