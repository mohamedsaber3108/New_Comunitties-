// 0025_admin_ops
// Admin ops (backups, job scheduler, log viewer, audit export): the BackupRuns
// table and the ApprovalRequests.action value "restore_backup" (a restore is
// only ever requested and approved in the app, never run by it). Additive and
// idempotent. PostgreSQL: ALTER TYPE ... ADD VALUE IF NOT EXISTS is safe to
// re-run (as in 0021 and 0022). SQLite stores ENUMs as TEXT without a CHECK.
import { BackupRun } from "../db.js";

export const name = "0025_admin_ops";

export async function up(qi, Sequelize, t) {
  await BackupRun.sync();
  if (qi.sequelize.getDialect() === "postgres") {
    await qi.sequelize.query(`ALTER TYPE "enum_ApprovalRequests_action" ADD VALUE IF NOT EXISTS 'restore_backup'`, { transaction: t });
  }
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("BackupRuns", { transaction: t });
  // Enum values cannot be dropped in PostgreSQL without recreating the type; leaving it is harmless.
}
