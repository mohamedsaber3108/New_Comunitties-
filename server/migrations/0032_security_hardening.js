// 0032_security_hardening
// 1. Communities.reviewStatus (member-created communities, flag
//    communities.member_create, OFF by default).
// 2. Trigram GIN indexes on the search_text columns the search endpoints query
//    (PostgreSQL only; skipped with a warning when pg_trgm is not available).
// 3. AdminSegments table (saved user segments).
// 4. The communities.member_create flag, created OFF when missing.
// Additive and idempotent: nothing is dropped or rewritten.
import { FeatureFlag, AdminSegment, ensureTrigramIndexes } from "../db.js";
import { logger } from "../logger.js";

export const name = "0032_security_hardening";

export async function up(qi, Sequelize, t) {
  const have = await qi.describeTable("Communities");
  if (!have.reviewStatus) await qi.addColumn("Communities", "reviewStatus", { type: Sequelize.STRING(16), allowNull: true }, { transaction: t });
  await AdminSegment.sync();
  const description = "Members may propose new communities (they wait for an admin to approve)";
  if (!(await FeatureFlag.findOne({ where: { key: "communities.member_create" } })))
    await FeatureFlag.create({ key: "communities.member_create", enabled: false, description, descriptionEn: description });
  const ok = await ensureTrigramIndexes({ log: (m) => logger.warn("migration.0032", { m }) });
  logger.info("migration.0032.done", { trigram: ok });
}

// Down removes the column and the segments table. The indexes and the flag row are harmless and stay.
export async function down(qi, Sequelize, t) {
  const have = await qi.describeTable("Communities");
  if (have.reviewStatus) await qi.removeColumn("Communities", "reviewStatus", { transaction: t });
  await qi.dropTable("AdminSegments");
}
