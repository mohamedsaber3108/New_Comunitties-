// 0009_admin_inbox_acks
// AdminInboxAcks table (COM-ADM-04): one row per admin and inbox item key,
// holding the fingerprint the admin acknowledged. Created from the model with
// CREATE TABLE IF NOT EXISTS and its unique index. Additive only.
import { AdminInboxAck } from "../db.js";

export const name = "0009_admin_inbox_acks";

// Same pattern as 0006 and 0007 (model sync, outside the migration transaction).
export async function up() {
  await AdminInboxAck.sync();
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("AdminInboxAcks", { transaction: t });
}
