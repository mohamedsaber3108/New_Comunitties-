// Client side of @mentions. MENTION_SOURCE must stay identical to
// MENTION_PATTERN in server/mentions.js (a server test compares them).
export const MENTION_SOURCE = "(?<![\\p{L}\\p{N}\\p{M}_.@/+-])@([\\p{L}\\p{N}_][\\p{L}\\p{N}\\p{M}_.-]{0,48})";

const TRAIL = /[._-]+$/;

// Splits plain text into [{ text }] and [{ text, mention }] parts, so the UI
// can render the @name as a styled span without ever touching HTML. Joining
// every part's text gives back the original string. Only the first five
// distinct handles are styled, as on the server.
export function mentionParts(text, max = 5) {
  const src = String(text ?? "");
  const parts = [];
  const seen = new Set();
  let last = 0;
  for (const m of src.matchAll(new RegExp(MENTION_SOURCE, "gu"))) {
    const handle = m[1].replace(TRAIL, "");
    if (!handle) continue;
    const key = handle.toLowerCase();
    if (!seen.has(key)) {
      if (seen.size >= max) continue;
      seen.add(key);
    }
    const end = m.index + 1 + handle.length;
    if (m.index > last) parts.push({ text: src.slice(last, m.index) });
    parts.push({ text: src.slice(m.index, end), mention: handle });
    last = end;
  }
  if (last < src.length) parts.push({ text: src.slice(last) });
  return parts;
}

// The "@partial" being typed just before the caret, or null.
export function activeMention(value, caret) {
  const before = String(value ?? "").slice(0, caret);
  const m = before.match(/(?<![\p{L}\p{N}\p{M}_.@/+-])@([\p{L}\p{N}_][\p{L}\p{N}\p{M}_.-]{0,48})?$/u);
  if (!m) return null;
  return { start: caret - m[0].length, query: m[1] || "" };
}
