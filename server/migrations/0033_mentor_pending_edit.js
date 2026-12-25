// 0033_mentor_pending_edit
// An edit to a published mentor profile waits here until staff approve it, so
// the approved text stays public. Additive.
export const name = "0033_mentor_pending_edit";
const COLS = ["pendingExpertise", "pendingAvailability"];

export async function up(qi, Sequelize, t) {
  const have = await qi.describeTable("Mentors");
  for (const c of COLS) if (!have[c]) await qi.addColumn("Mentors", c, { type: Sequelize.STRING(160), allowNull: true }, { transaction: t });
}

export async function down(qi, Sequelize, t) {
  const have = await qi.describeTable("Mentors");
  for (const c of COLS) if (have[c]) await qi.removeColumn("Mentors", c, { transaction: t });
}
