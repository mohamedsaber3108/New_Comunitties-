// 0008_audit_insert_only
// Makes AuditLogs insert-only with database triggers that refuse UPDATE and
// DELETE, and TRUNCATE on PostgreSQL (plpgsql function + triggers; SQLite:
// two RAISE triggers). Runs inside the migration transaction. No table,
// column or data change. Idempotent. Needs PostgreSQL 11 or later.
import { ensureAuditInsertOnly, isPostgres, isMysql } from "../db.js";

export const name = "0008_audit_insert_only";

export async function up(qi, Sequelize, t) {
  await ensureAuditInsertOnly({ transaction: t });
}

export async function down(qi, Sequelize, t) {
  if (isMysql) return;
  if (isPostgres) {
    await qi.sequelize.query("DROP TRIGGER IF EXISTS audit_log_insert_only ON \"AuditLogs\"", { transaction: t });
    await qi.sequelize.query("DROP TRIGGER IF EXISTS audit_log_no_truncate ON \"AuditLogs\"", { transaction: t });
    await qi.sequelize.query("DROP FUNCTION IF EXISTS audit_log_insert_only()", { transaction: t });
    return;
  }
  await qi.sequelize.query("DROP TRIGGER IF EXISTS audit_log_no_update", { transaction: t });
  await qi.sequelize.query("DROP TRIGGER IF EXISTS audit_log_no_delete", { transaction: t });
}
