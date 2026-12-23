// 0021_admin_billing
// Admin billing: a paid comped plan needs a two-person approval, so the
// ApprovalRequests.action enum gets the value "comp_plan". Additive only.
// PostgreSQL: ALTER TYPE ... ADD VALUE IF NOT EXISTS is safe to re-run. A fresh
// database already has the value from the 0001 baseline. SQLite stores ENUMs as
// TEXT without a CHECK constraint, so nothing changes there.
export const name = "0021_admin_billing";

export async function up(qi, Sequelize, t) {
  if (qi.sequelize.getDialect() === "postgres") {
    await qi.sequelize.query(`ALTER TYPE "enum_ApprovalRequests_action" ADD VALUE IF NOT EXISTS 'comp_plan'`, { transaction: t });
  }
}

export async function down() {
  // An enum value cannot be dropped in PostgreSQL without recreating the type; leaving it is harmless.
}
