// 0018_member_tags
// Item 11: admin-only member tags. Tags (name unique case-insensitive through
// nameKey, fixed colour set, createdById) and UserTags (UserId, TagId, unique).
// Both foreign keys on UserTags cascade, so deleting a user or a tag removes
// the links. Additive only; nothing is read by a member-facing route.
import { Tag, UserTag } from "../db.js";

export const name = "0018_member_tags";

// Same pattern as 0012: model sync (CREATE TABLE IF NOT EXISTS), Tag first.
export async function up() {
  await Tag.sync();
  await UserTag.sync();
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("UserTags", { transaction: t });
  await qi.dropTable("Tags", { transaction: t });
}
