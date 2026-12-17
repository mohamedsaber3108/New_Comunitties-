// 0014_pinned_posts
// Pinned posts (item 14): Posts get a nullable pinnedAt (when) and pinnedBy
// (moderator user id). Additive only; old rows stay NULL (not pinned).
export const name = "0014_pinned_posts";

// Safe to run again, and safe on a fresh database whose table was created
// from the model (it already has both).
export async function up(qi, Sequelize, t) {
  const desc = await qi.describeTable("Posts");
  if (!desc.pinnedAt) await qi.addColumn("Posts", "pinnedAt", { type: Sequelize.DATE, allowNull: true }, { transaction: t });
  if (!desc.pinnedBy) await qi.addColumn("Posts", "pinnedBy", { type: Sequelize.UUID, allowNull: true }, { transaction: t });
}

export async function down(qi, Sequelize, t) {
  const desc = await qi.describeTable("Posts");
  for (const col of ["pinnedBy", "pinnedAt"]) {
    if (desc[col]) await qi.sequelize.query(`ALTER TABLE ${qi.quoteIdentifier("Posts")} DROP COLUMN ${qi.quoteIdentifier(col)}`, { transaction: t });
  }
}
