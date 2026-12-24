// 0027_onboarding
// New-pages round: the /welcome wizard, community rules acceptance and the
// public status page. Additive and idempotent.
//   Users.headline                  one-line headline (wizard step 2)
//   OnboardingProgress              wizard progress and completion, server side
//   CommunityRuleAcceptance         "I accept the rules" per member and community
//   Incidents                       public status page incidents
// Members that exist when this runs are marked as already onboarded, so only
// accounts created afterwards are sent to /welcome.
import crypto from "node:crypto";
import { OnboardingProgress, CommunityRuleAcceptance, Incident } from "../db.js";

export const name = "0027_onboarding";

export async function up(qi, Sequelize, t) {
  const users = await qi.describeTable("Users");
  if (!users.headline) await qi.addColumn("Users", "headline", { type: Sequelize.STRING(120), defaultValue: "" }, { transaction: t });
  await OnboardingProgress.sync();
  await CommunityRuleAcceptance.sync();
  await Incident.sync();
  // Existing members: skipped, never shown the wizard. Batches keep memory flat.
  const sql = qi.sequelize;
  const q = (x) => qi.quoteIdentifier(x);
  const now = new Date();
  for (;;) {
    const [rows] = await sql.query(
      `SELECT ${q("id")} FROM ${q("Users")} WHERE ${q("id")} NOT IN (SELECT ${q("UserId")} FROM ${q("OnboardingProgresses")}) LIMIT 500`,
      { transaction: t },
    );
    if (!rows.length) break;
    await OnboardingProgress.bulkCreate(
      rows.map((r) => ({ id: crypto.randomUUID(), UserId: r.id, step: 0, skippedAt: now })),
      { transaction: t },
    );
  }
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("Incidents", { transaction: t });
  await qi.dropTable("CommunityRuleAcceptances", { transaction: t });
  await qi.dropTable("OnboardingProgresses", { transaction: t });
  const users = await qi.describeTable("Users");
  if (users.headline) await qi.removeColumn("Users", "headline", { transaction: t });
}
