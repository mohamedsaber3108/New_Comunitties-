// 0035_entitlements
// Plan features, limits, usage counters and grants. Additive: five new tables
// and one column. The rows are filled by the first seed (server/seed).
import { FeatureDefinition, PlanVersion, PlanFeature, UsageCounter, EntitlementGrant } from "../db.js";

export const name = "0035_entitlements";

export async function up(qi, Sequelize, t) {
  for (const M of [FeatureDefinition, PlanVersion, PlanFeature, UsageCounter, EntitlementGrant]) await M.sync();
  const have = await qi.describeTable("Subscriptions");
  if (!have.PlanVersionId) await qi.addColumn("Subscriptions", "PlanVersionId", { type: Sequelize.UUID, allowNull: true }, { transaction: t });
}

export async function down(qi, Sequelize, t) {
  const have = await qi.describeTable("Subscriptions");
  if (have.PlanVersionId) await qi.removeColumn("Subscriptions", "PlanVersionId", { transaction: t });
  for (const table of ["EntitlementGrants", "UsageCounters", "PlanFeatures", "PlanVersions", "FeatureDefinitions"]) await qi.dropTable(table);
}
