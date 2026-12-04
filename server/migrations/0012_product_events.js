// 0012_product_events
// COM-SHC-05 (matrix SHC-11): the ProductEvents table and the
// Users.analyticsConsent column ("Help improve the hub", default false).
// Additive only. Nothing is written to ProductEvents unless EVENTS_ENABLED=true.
import { ProductEvent } from "../db.js";

export const name = "0012_product_events";

// Same pattern as 0006, 0007 and 0009 to 0011 (model sync, CREATE TABLE IF NOT
// EXISTS, outside the migration transaction), then the column is added only
// when missing (a fresh database got it from the 0001 baseline).
export async function up(qi, Sequelize, t) {
  await ProductEvent.sync();
  const desc = await qi.describeTable("Users");
  if (!desc.analyticsConsent)
    await qi.addColumn(
      "Users",
      "analyticsConsent",
      { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      { transaction: t },
    );
}

// Drops the table and the column this migration added.
export async function down(qi, Sequelize, t) {
  await qi.dropTable("ProductEvents", { transaction: t });
  const desc = await qi.describeTable("Users");
  // Plain DROP COLUMN: SQLite 3.35+, PostgreSQL and MySQL all support it. The
  // query interface's SQLite removeColumn rebuilds the whole Users table, which
  // fails on its unique indexes.
  if (desc.analyticsConsent)
    await qi.sequelize.query(`ALTER TABLE ${qi.quoteIdentifier("Users")} DROP COLUMN ${qi.quoteIdentifier("analyticsConsent")}`, { transaction: t });
}
