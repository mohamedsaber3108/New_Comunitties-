// 0008_audit_insert_only
// Makes AuditLogs insert-only with a database trigger that refuses UPDATE and
// DELETE (PostgreSQL: plpgsql function + row trigger; SQLite: two RAISE
// triggers). No table or column change, no data change. Idempotent.
import { ensureAuditInsertOnly, isPostgres, isMysql } from "../db.js";

export const name = "0008_audit_insert_only";

export async function up() {
  await ensureAuditInsertOnly();
}

export async function down(qi, Sequelize, t) {
  if (isMysql) return;
  if (isPostgres) {
    await qi.sequelize.query("DROP TRIGGER IF EXISTS audit_log_insert_only ON \"AuditLogs\"", { transaction: t });
    await qi.sequelize.query("DROP FUNCTION IF EXISTS audit_log_insert_only()", { transaction: t });
    return;
  }
  await qi.sequelize.query("DROP TRIGGER IF EXISTS audit_log_no_update", { transaction: t });
  await qi.sequelize.query("DROP TRIGGER IF EXISTS audit_log_no_delete", { transaction: t });
}
