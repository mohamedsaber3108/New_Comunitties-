// 0019_admin_users
// Admin user management: Users.phone (optional) and the UserNotes table
// (internal staff notes). Additive and idempotent: on a fresh database the
// 0001 baseline already created both, so the column is only added when missing
// and the table is created with CREATE TABLE IF NOT EXISTS (model sync).
import { UserNote } from "../db.js";

export const name = "0019_admin_users";

export async function up(qi, Sequelize, t) {
  const desc = await qi.describeTable("Users");
  if (!desc.phone) await qi.addColumn("Users", "phone", { type: Sequelize.STRING(32) }, { transaction: t });
  await UserNote.sync();
}

export async function down(qi, Sequelize, t) {
  const desc = await qi.describeTable("Users");
  if (desc.phone) await qi.removeColumn("Users", "phone", { transaction: t });
  await qi.dropTable("UserNotes", { transaction: t });
}
