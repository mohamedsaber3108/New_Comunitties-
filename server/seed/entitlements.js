// First seed of the feature catalogue and of version 1 of every plan. After
// that the database is the source: nothing here changes an existing row.
import fs from "node:fs";

const read = (file) => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), "utf8"));
export const FEATURE_SEED = read("./features.seed.json").features;
export const PLAN_FEATURE_SEED = Object.fromEntries(read("./plans.seed.json").plans.map((p) => [p.code, p.features]));

// Plus and Organization were sold before these tables existed. Their members
// get the Pro set, which is never less than what they have today.
const seedFor = (plan) => PLAN_FEATURE_SEED[plan.code] || (["plus", "organization"].includes(plan.code) ? PLAN_FEATURE_SEED.pro : null);

export async function seedEntitlements({ sequelize, Plan, PlanVersion, PlanFeature, FeatureDefinition }) {
  for (const f of FEATURE_SEED) await FeatureDefinition.findOrCreate({ where: { key: f.key }, defaults: f });
  for (const plan of await Plan.findAll()) {
    const features = seedFor(plan);
    if (!features || (await PlanVersion.count({ where: { PlanId: plan.id } }))) continue;
    try {
      await sequelize.transaction(async (transaction) => {
        const v = await PlanVersion.create({ PlanId: plan.id, version: 1, state: "published", publishedAt: new Date(), note: "First version" }, { transaction });
        await PlanFeature.bulkCreate(
          features.map((f, i) => ({
            PlanVersionId: v.id,
            featureKey: f.key,
            enabled: f.enabled,
            limitValue: f.limit ?? null,
            cycleCondition: f.cycleCondition || "any",
            sort: (i + 1) * 10,
          })),
          { transaction },
        );
      });
    } catch (e) {
      // Another process seeded the same plan at the same moment.
      if (e.name !== "SequelizeUniqueConstraintError") throw e;
    }
  }
}
