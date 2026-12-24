// 0030_engagement
// Threaded comments, comment reactions, rich bodies and drafts (spec section
// 10, features 2, 7 and 4). Additive and idempotent: columns are added only
// when missing, tables only when missing, nothing is dropped or rewritten.
// Existing comments become top-level comments (parentCommentId NULL, depth 1)
// and existing posts stay plain text (bodyRich NULL).
import { CommentReaction, Draft } from "../db.js";

export const name = "0030_engagement";

async function addIfMissing(qi, Sequelize, t, table, cols) {
  const have = await qi.describeTable(table);
  for (const [col, def] of Object.entries(cols))
    if (!have[col]) await qi.addColumn(table, col, def(Sequelize), { transaction: t });
}

export async function up(qi, Sequelize, t) {
  await addIfMissing(qi, Sequelize, t, "Comments", {
    parentCommentId: (S) => ({ type: S.UUID, allowNull: true }),
    depth: (S) => ({ type: S.INTEGER, allowNull: false, defaultValue: 1 }),
    bodyRich: (S) => ({ type: S.TEXT, allowNull: true }),
  });
  await addIfMissing(qi, Sequelize, t, "Posts", {
    bodyRich: (S) => ({ type: S.TEXT, allowNull: true }),
  });
  await CommentReaction.sync();
  await Draft.sync();
  const idx = await qi.showIndex("Comments");
  if (!idx.some((i) => i.name === "comments_post_parent_created"))
    await qi.addIndex("Comments", ["PostId", "parentCommentId", "createdAt"], {
      name: "comments_post_parent_created",
      transaction: t,
    });
}

// Down only removes what this migration created.
export async function down(qi) {
  await qi.dropTable("Drafts");
  await qi.dropTable("CommentReactions");
}
