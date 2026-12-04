// 0013_product_events_day_key
// COM-LOWS-3 (PR 60 judges): makes the "one tour_done row per member per day"
// cap atomic. ProductEvents gets a nullable dayKey (UTC date, set only on
// tour_done rows) and a unique index on (UserId, dayKey). Two parallel posts
// then cannot both insert: the database refuses the second one.
// Rows with a NULL UserId or NULL dayKey never clash (NULLs are distinct in
// SQLite, PostgreSQL and MySQL). Additive only; old rows keep dayKey NULL.
export const name = "0013_product_events_day_key";

const INDEX = "product_events_user_day";

// Safe to run again, and safe on a fresh database whose table was created
// from the model (it already has both).
export async function up(qi, Sequelize, t) {
  const desc = await qi.describeTable("ProductEvents");
  if (!desc.dayKey)
    await qi.addColumn("ProductEvents", "dayKey", { type: Sequelize.STRING(10), allowNull: true }, { transaction: t });
  const indexes = await qi.showIndex("ProductEvents", { transaction: t });
  if (!indexes.some((i) => i.name === INDEX))
    await qi.addIndex("ProductEvents", ["UserId", "dayKey"], { unique: true, name: INDEX, transaction: t });
}

// Removes the index, then the column (SQLite refuses to drop an indexed column).
export async function down(qi, Sequelize, t) {
  const indexes = await qi.showIndex("ProductEvents", { transaction: t });
  if (indexes.some((i) => i.name === INDEX)) await qi.removeIndex("ProductEvents", INDEX, { transaction: t });
  const desc = await qi.describeTable("ProductEvents");
  if (desc.dayKey)
    await qi.sequelize.query(`ALTER TABLE ${qi.quoteIdentifier("ProductEvents")} DROP COLUMN ${qi.quoteIdentifier("dayKey")}`, { transaction: t });
}
