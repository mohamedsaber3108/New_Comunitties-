// 0032_notification_data
// Notifications keep a template name and its values, so each reader sees the
// sentence in their own language. Additive: old rows keep `text` only.
export const name = "0032_notification_data";

export async function up(qi, Sequelize, t) {
  const have = await qi.describeTable("Notifications");
  if (!have.data) await qi.addColumn("Notifications", "data", { type: Sequelize.TEXT, allowNull: true }, { transaction: t });
}

export async function down(qi, Sequelize, t) {
  const have = await qi.describeTable("Notifications");
  if (have.data) await qi.removeColumn("Notifications", "data", { transaction: t });
}
