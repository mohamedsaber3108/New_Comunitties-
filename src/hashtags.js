// Hashtags in post text, shared by the server (indexing) and the client
// (styled links). A tag starts at "#" that is not inside a word, URL or other
// tag, has 2 to 50 letters, digits or underscores, and is not digits only.
import { normalizeAr } from "./normalizeAr.js";

export const HASHTAG_SOURCE = "(?<![\\p{L}\\p{N}\\p{M}_#&/=?.-])#([\\p{L}\\p{N}_][\\p{L}\\p{N}\\p{M}_]{1,49})";
export const MAX_TAGS_PER_POST = 10;
export const TAG_KEY_RE = /^[\p{L}\p{N}_]{2,50}$/u;

// The key stored and used in /tags/:tag: folded like search text.
export const tagKey = (tag) => normalizeAr(String(tag ?? "").replace(/^#/, "")).replace(/\p{M}/gu, "").slice(0, 50);

const usable = (t) => !/^[\p{N}_]+$/u.test(t);

// Unique tag keys in order of appearance, at most MAX_TAGS_PER_POST.
export function extractHashtags(text, max = MAX_TAGS_PER_POST) {
  const out = [];
  for (const m of String(text ?? "").matchAll(new RegExp(HASHTAG_SOURCE, "gu"))) {
    if (!usable(m[1])) continue;
    const key = tagKey(m[1]);
    if (key.length >= 2 && !out.includes(key)) out.push(key);
    if (out.length >= max) break;
  }
  return out;
}

// Splits text into [{ text }] and [{ text, tag }] parts. Joining every text gives the original string.
export function hashtagParts(text) {
  const src = String(text ?? "");
  const parts = [];
  let last = 0;
  let n = 0;
  for (const m of src.matchAll(new RegExp(HASHTAG_SOURCE, "gu"))) {
    if (!usable(m[1])) continue;
    if (n >= MAX_TAGS_PER_POST) break;
    n++;
    if (m.index > last) parts.push({ text: src.slice(last, m.index) });
    parts.push({ text: m[0], tag: tagKey(m[1]) });
    last = m.index + m[0].length;
  }
  if (last < src.length) parts.push({ text: src.slice(last) });
  return parts;
}
