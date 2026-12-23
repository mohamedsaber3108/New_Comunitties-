// 0020_admin_communities
// Admin community management (spec section 7, items 7 and 8). Additive only:
//   Communities: rulesAr, rulesEn, coverAssetId, visibility, archivedAt
//   Posts:       status gains "held" and "deleted"; flaggedRuleId
//   Comments:    status (published|hidden|held|deleted); flaggedRuleId
//   CommunityRoles (per-community owner/moderator) and ContentRules (new tables)
// Safe to run again, and safe on a fresh database built from the models.
import { CommunityRole, ContentRule, isPostgres, isMysql } from "../db.js";

export const name = "0020_admin_communities";

async function addIfMissing(qi, Sequelize, t, table, col, spec) {
  const desc = await qi.describeTable(table);
  if (!desc[col]) await qi.addColumn(table, col, spec, { transaction: t });
}

export async function up(qi, Sequelize, t) {
  const T = Sequelize;
  await addIfMissing(qi, T, t, "Communities", "rulesAr", { type: T.TEXT, allowNull: true });
  await addIfMissing(qi, T, t, "Communities", "rulesEn", { type: T.TEXT, allowNull: true });
  await addIfMissing(qi, T, t, "Communities", "coverAssetId", { type: T.UUID, allowNull: true });
  await addIfMissing(qi, T, t, "Communities", "visibility", { type: T.STRING(16), allowNull: false, defaultValue: "public" });
  await addIfMissing(qi, T, t, "Communities", "archivedAt", { type: T.DATE, allowNull: true });
  await addIfMissing(qi, T, t, "Posts", "flaggedRuleId", { type: T.UUID, allowNull: true });
  await addIfMissing(qi, T, t, "Comments", "status", { type: T.STRING(16), allowNull: false, defaultValue: "published" });
  await addIfMissing(qi, T, t, "Comments", "flaggedRuleId", { type: T.UUID, allowNull: true });
  // Post.status is an ENUM on PostgreSQL and MySQL; SQLite stores plain text.
  if (isPostgres) {
    for (const v of ["held", "deleted"])
      await qi.sequelize.query(`ALTER TYPE "enum_Posts_status" ADD VALUE IF NOT EXISTS '${v}'`, { transaction: t });
  } else if (isMysql) {
    await qi.sequelize.query(
      "ALTER TABLE `Posts` MODIFY `status` ENUM('published','hidden','held','deleted') NULL DEFAULT 'published'",
      { transaction: t },
    );
  }
  await CommunityRole.sync();
  await ContentRule.sync();
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("ContentRules", { transaction: t });
  await qi.dropTable("CommunityRoles", { transaction: t });
  const drop = async (table, col) => {
    const desc = await qi.describeTable(table);
    if (desc[col])
      await qi.sequelize.query(`ALTER TABLE ${qi.quoteIdentifier(table)} DROP COLUMN ${qi.quoteIdentifier(col)}`, { transaction: t });
  };
  for (const c of ["flaggedRuleId", "status"]) await drop("Comments", c);
  await drop("Posts", "flaggedRuleId");
  for (const c of ["archivedAt", "visibility", "coverAssetId", "rulesEn", "rulesAr"]) await drop("Communities", c);
}
