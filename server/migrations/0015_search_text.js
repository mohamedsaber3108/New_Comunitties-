// 0015_search_text
// Item 8 (Arabic-aware search). Adds a nullable `search_text` column to Users,
// Posts and Events and backfills it with the folded text (tashkeel and tatweel
// removed, alef/ya/ta-marbuta unified, lower-case, ASCII digits). The server
// keeps the column current on every save and matches with plain LIKE, so no
// database extension is needed. Additive; safe to run again.
import { buildSearchText } from "../search-text.js";

export const name = "0015_search_text";

const TABLES = [
  { table: "Users", parts: (r) => [r.name, r.username], cols: ["name", "username"] },
  { table: "Posts", parts: (r) => [r.body], cols: ["body"] },
  { table: "Events", parts: (r) => [r.title, r.description], cols: ["title", "description"] },
];
const BATCH = 500;

export async function up(qi, Sequelize, t) {
  const q = (n) => qi.quoteIdentifier(n);
  for (const { table, parts, cols } of TABLES) {
    const desc = await qi.describeTable(table);
    if (!desc.search_text)
      await qi.addColumn(table, "search_text", { type: Sequelize.TEXT, allowNull: true }, { transaction: t });
    let lastId = "";
    for (;;) {
      const [rows] = await qi.sequelize.query(
        `SELECT ${q("id")}, ${cols.map(q).join(", ")} FROM ${q(table)} WHERE CAST(${q("id")} AS TEXT) > :lastId ORDER BY CAST(${q("id")} AS TEXT) LIMIT ${BATCH}`,
        { replacements: { lastId }, transaction: t },
      );
      if (!rows.length) break;
      for (const r of rows)
        await qi.sequelize.query(`UPDATE ${q(table)} SET ${q("search_text")} = :v WHERE ${q("id")} = :id`, {
          replacements: { v: buildSearchText(...parts(r)), id: r.id },
          transaction: t,
        });
      lastId = String(rows[rows.length - 1].id);
    }
  }
}

export async function down(qi, Sequelize, t) {
  for (const { table } of TABLES) {
    const desc = await qi.describeTable(table);
    if (desc.search_text)
      await qi.sequelize.query(`ALTER TABLE ${qi.quoteIdentifier(table)} DROP COLUMN ${qi.quoteIdentifier("search_text")}`, { transaction: t });
  }
}
