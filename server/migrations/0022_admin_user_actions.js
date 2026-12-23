// 0022_admin_user_actions
// Admin user actions: Users.bannedAt, Sessions.impersonatedById (read-only
// impersonation) and four ApprovalRequests.action values: restore_user,
// purge_user, impersonate_staff, bulk_users. Additive and idempotent.
// PostgreSQL: ALTER TYPE ... ADD VALUE IF NOT EXISTS is safe to re-run (as in
// 0021). SQLite stores ENUMs as TEXT without a CHECK constraint.
export const name = "0022_admin_user_actions";

export async function up(qi, Sequelize, t) {
  const users = await qi.describeTable("Users");
  if (!users.bannedAt) await qi.addColumn("Users", "bannedAt", { type: Sequelize.DATE }, { transaction: t });
  const sessions = await qi.describeTable("Sessions");
  if (!sessions.impersonatedById) await qi.addColumn("Sessions", "impersonatedById", { type: Sequelize.UUID }, { transaction: t });
  if (qi.sequelize.getDialect() === "postgres") {
    for (const v of ["restore_user", "purge_user", "impersonate_staff", "bulk_users"])
      await qi.sequelize.query(`ALTER TYPE "enum_ApprovalRequests_action" ADD VALUE IF NOT EXISTS '${v}'`, { transaction: t });
  }
}

export async function down(qi, Sequelize, t) {
  const users = await qi.describeTable("Users");
  if (users.bannedAt) await qi.removeColumn("Users", "bannedAt", { transaction: t });
  const sessions = await qi.describeTable("Sessions");
  if (sessions.impersonatedById) await qi.removeColumn("Sessions", "impersonatedById", { transaction: t });
  // Enum values cannot be dropped in PostgreSQL without recreating the type; leaving them is harmless.
}
