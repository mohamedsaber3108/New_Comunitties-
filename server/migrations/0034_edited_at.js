// 0034_edited_at
// When a post or a comment was last edited by its author (shown as "Edited").
// NULL = never edited. Additive.
export const name = "0034_edited_at";
const TABLES = ["Posts", "Comments"];

export async function up(qi, Sequelize, t) {
  for (const table of TABLES) {
    const have = await qi.describeTable(table);
    if (!have.editedAt) await qi.addColumn(table, "editedAt", { type: Sequelize.DATE, allowNull: true }, { transaction: t });
  }
}

export async function down(qi, Sequelize, t) {
  for (const table of TABLES) {
    const have = await qi.describeTable(table);
    if (have.editedAt) await qi.removeColumn(table, "editedAt", { transaction: t });
  }
}
