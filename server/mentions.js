// -------------------------------------------------------------------------
// @mentions in posts and comments.
//
// The server parses plain text only (nothing is stored as HTML) and sends one
// "mention" notification per resolved member through notify(), which already
// honours each member's notification preferences. The client matches the same
// pattern (src/mentions.js) to style the text; a test keeps the two in step.
// -------------------------------------------------------------------------
import { Op } from "sequelize";

export const MAX_MENTIONS = 5;

// "@" must not follow a letter, digit, "_", ".", "@", "/", "+" or "-", so
// emails ("a@b.com") and URLs are never read as mentions. The handle is
// Unicode letters/digits/marks with inner "_", "." and "-".
export const MENTION_PATTERN = "(?<![\\p{L}\\p{N}\\p{M}_.@/+-])@([\\p{L}\\p{N}_][\\p{L}\\p{N}\\p{M}_.-]{0,48})";

// Unique handles in order of first use, trailing punctuation removed, capped.
export function extractMentions(text, max = MAX_MENTIONS) {
  if (typeof text !== "string" || !text.includes("@")) return [];
  const out = [];
  const seen = new Set();
  for (const m of text.matchAll(new RegExp(MENTION_PATTERN, "gu"))) {
    const handle = m[1].replace(/[._-]+$/, "");
    if (!handle) continue;
    const key = handle.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(handle);
    if (out.length >= max) break;
  }
  return out;
}

// Notifies the members mentioned in `text`. Returns the ids notified.
//   actor        the member who wrote the post or comment
//   post         the post (a comment passes its parent post)
//   kindLabel    "post" | "comment", used in the notification text
// Nobody is notified when the post is not published (held or hidden).
export async function notifyMentions({ models, notify, actor, post, text, kindLabel, skipIds = [] }) {
  if (!post || post.status !== "published") return [];
  const handles = extractMentions(text);
  if (!handles.length) return [];
  const { User, Block, Membership } = models;
  const lowered = handles.map((h) => h.toLowerCase());
  const candidates = await User.findAll({
    where: {
      isDeleted: false,
      status: "active",
      [Op.or]: [{ username: { [Op.in]: handles } }, { username: { [Op.in]: lowered } }],
    },
    attributes: ["id", "username", "discoverable"],
    limit: MAX_MENTIONS * 2,
  });
  const byKey = new Map();
  for (const u of candidates) {
    const k = u.username.toLowerCase();
    if (lowered.includes(k) && !byKey.has(k)) byKey.set(k, u);
  }
  let users = [...byKey.values()].filter((u) => u.id !== actor.id && !skipIds.includes(u.id));
  if (!users.length) return [];
  const ids = users.map((u) => u.id);
  // Whoever cannot see the post gets nothing: a block in either direction with
  // the writer or with the post's author hides it (see GET /posts/:id).
  const others = [...new Set([actor.id, post.UserId])];
  const blocks = await Block.findAll({
    where: {
      [Op.or]: [
        { UserId: { [Op.in]: ids }, BlockedUserId: { [Op.in]: others } },
        { UserId: { [Op.in]: others }, BlockedUserId: { [Op.in]: ids } },
      ],
    },
    attributes: ["UserId", "BlockedUserId"],
  });
  const denied = new Set(blocks.flatMap((b) => [b.UserId, b.BlockedUserId]));
  users = users.filter((u) => !denied.has(u.id));
  // Members who opted out of the directory are only pinged inside a community they belong to.
  const hidden = users.filter((u) => u.discoverable === false).map((u) => u.id);
  if (hidden.length) {
    const inside = await Membership.findAll({
      where: { CommunityId: post.CommunityId, UserId: { [Op.in]: hidden } },
      attributes: ["UserId"],
    });
    const ok = new Set(inside.map((m) => m.UserId));
    users = users.filter((u) => u.discoverable !== false || ok.has(u.id));
  }
  const text2 = `${actor.name} mentioned you in a ${kindLabel}`;
  for (const u of users) await notify(u.id, "mention", text2, `/posts/${post.id}`);
  return users.map((u) => u.id);
}

export default { extractMentions, notifyMentions, MENTION_PATTERN, MAX_MENTIONS };
