// 0033_p1_features
// Round 8, helper B: hashtags, recent searches, per-member switches, link
// preview cache (spec P1 items 8, 9, 12, 19-21, 3, 43-44). Additive and
// idempotent: tables are created only when missing, nothing is dropped or
// rewritten. Three feature flags are added when missing, all OFF:
// linkpreview.enabled, plans.trial, digest.weekly.
import { PostHashtag, RecentSearch, UserPref, LinkPreview, FeatureFlag, Post } from "../db.js";
import { extractHashtags } from "../hashtags.js";

export const name = "0033_p1_features";

export async function up() {
  for (const M of [PostHashtag, RecentSearch, UserPref, LinkPreview]) await M.sync();
  for (const [key, description] of [
    ["linkpreview.enabled", "Link previews under posts (server fetches the page)"],
    ["plans.trial", "Free trial of a paid plan (no payment taken)"],
    ["digest.weekly", "Weekly digest email (also needs BROADCAST_EMAIL_ENABLED)"],
  ]) {
    const have = await FeatureFlag.findOne({ where: { key } });
    if (!have) await FeatureFlag.create({ key, enabled: false, description, descriptionEn: description });
  }
  // Index the hashtags of existing published posts, newest 2000 only.
  const posts = await Post.findAll({ where: { status: "published" }, order: [["createdAt", "DESC"]], limit: 2000, attributes: ["id", "CommunityId", "body", "createdAt"] });
  for (const p of posts) {
    for (const tag of extractHashtags(p.body))
      await PostHashtag.findOrCreate({ where: { PostId: p.id, tag }, defaults: { PostId: p.id, CommunityId: p.CommunityId, tag, createdAt: p.createdAt } });
  }
}

// Down removes only what this migration created.
export async function down(qi) {
  for (const t of ["LinkPreviews", "UserPrefs", "RecentSearches", "PostHashtags"]) await qi.dropTable(t);
}
