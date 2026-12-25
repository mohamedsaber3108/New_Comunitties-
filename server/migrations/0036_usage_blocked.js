// 0036_usage_blocked
// How many times a member was, or in shadow mode would have been, stopped by a
// plan limit in the period. Additive.
export const name = "0036_usage_blocked";

export async function up(qi, Sequelize, t) {
  const have = await qi.describeTable("UsageCounters");
  if (!have.blocked) await qi.addColumn("UsageCounters", "blocked", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 }, { transaction: t });
}

export async function down(qi, Sequelize, t) {
  const have = await qi.describeTable("UsageCounters");
  if (have.blocked) await qi.removeColumn("UsageCounters", "blocked", { transaction: t });
}
