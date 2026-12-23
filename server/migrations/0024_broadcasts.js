// 0024_broadcasts
// Admin broadcasts (spec section 7 item 12): BroadcastTemplates, Broadcasts and
// BroadcastRecipients (unique BroadcastId + UserId = one delivery per member),
// plus the ApprovalRequests.action value send_broadcast (two-person approval
// above 500 recipients). Tables are created from the models with CREATE TABLE
// IF NOT EXISTS. Additive and idempotent. PostgreSQL: ADD VALUE IF NOT EXISTS
// is safe to re-run (as in 0021 and 0022); SQLite stores ENUMs as TEXT.
import { BroadcastTemplate, Broadcast, BroadcastRecipient } from "../db.js";

export const name = "0024_broadcasts";

export async function up(qi, Sequelize, t) {
  await BroadcastTemplate.sync();
  await Broadcast.sync();
  await BroadcastRecipient.sync();
  if (qi.sequelize.getDialect() === "postgres")
    await qi.sequelize.query(`ALTER TYPE "enum_ApprovalRequests_action" ADD VALUE IF NOT EXISTS 'send_broadcast'`, { transaction: t });
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("BroadcastRecipients", { transaction: t });
  await qi.dropTable("Broadcasts", { transaction: t });
  await qi.dropTable("BroadcastTemplates", { transaction: t });
  // Enum values cannot be dropped in PostgreSQL without recreating the type; leaving it is harmless.
}
