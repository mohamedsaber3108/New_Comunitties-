// 0017_saved_replies
// SavedReplies (item 9, moderator queue): short texts a moderator picks when
// closing a report. CREATE TABLE IF NOT EXISTS from the model. Additive only.
import { SavedReply } from "../db.js";

export const name = "0017_saved_replies";

// Same pattern as 0010 (model sync, outside the migration transaction).
export async function up() {
  await SavedReply.sync();
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("SavedReplies", { transaction: t });
}
