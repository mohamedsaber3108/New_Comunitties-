// -------------------------------------------------------------------------
// Rich text for posts and comments (spec section 10, feature 7).
//
// A rich body is a small JSON document, never HTML:
//   { v: 1, blocks: [Block] }
//   Block   { type: "p", dir?: "auto"|"ltr"|"rtl", content: [Inline] }
//           { type: "quote", dir?, content: [Inline] }
//           { type: "code", dir?, text: "..." }
//           { type: "ul" | "ol", dir?, items: [[Inline]] }
//   Inline  { text: "...", marks?: ["bold","italic","code"], href?: "https://..." }
//           { br: true }
//
// sanitizeRichDoc() is an allow-list serializer: it copies only the fields and
// values listed above, drops everything else, and returns the clean document
// plus its plain-text projection (stored in the normal `body` column, used by
// search, mentions, previews and old clients). The server calls it on every
// write; the renderer (src/RichText.jsx) calls it again before it draws, so a
// row edited by hand in the database still cannot inject markup.
//
// This file has no browser or Node dependency: the server imports it too.
// -------------------------------------------------------------------------

export const RICH_VERSION = 1;
export const MAX_BLOCKS = 60;
export const MAX_ITEMS = 30;
export const MAX_INLINES = 200;
export const MAX_HREF = 2000;
export const MARKS = ["bold", "italic", "code"];
export const DIRS = ["auto", "ltr", "rtl"];

// C0/C1 controls except tab, LF, CR; bidi embeddings and overrides (U+202A-202E,
// the "trojan source" characters) and isolates (U+2066-2069). The harmless
// marks LRM, RLM and ALM (U+200E, U+200F, U+061C) are kept: Arabic text needs them.
// eslint-disable-next-line no-control-regex -- the point is to remove control characters
const STRIP = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff]/g;

const cleanText = (v) => (typeof v === "string" ? v.replace(STRIP, "") : "");

// https only; no credentials in the URL; length capped. Returns the normalised
// href or null.
export function safeHref(v) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused here
  if (!s || s.length > MAX_HREF || /[\u0000-\u0020\u007f-\u009f"'<>\\`]/.test(s)) return null;
  if (!/^https:\/\/[^/?#]/i.test(s)) return null;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || !u.hostname) return null;
  return u.href;
}

function cleanInlines(list, budget) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const raw of list.slice(0, MAX_INLINES)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    if (raw.br === true) {
      out.push({ br: true });
      continue;
    }
    let text = cleanText(raw.text);
    if (!text) continue;
    if (text.length > budget.left) text = text.slice(0, Math.max(0, budget.left));
    if (!text) break;
    budget.left -= text.length;
    const node = { text };
    if (Array.isArray(raw.marks)) {
      const marks = MARKS.filter((m) => raw.marks.includes(m));
      if (marks.length) node.marks = marks;
    }
    const href = safeHref(raw.href);
    if (href) node.href = href;
    out.push(node);
  }
  return out;
}

const dirOf = (v) => (DIRS.includes(v) ? v : "auto");

// Returns { ok: true, doc, text } or { ok: false, error }.
//   input     an object or a JSON string
//   maxChars  cap on the plain-text projection (3000 posts, 800 comments)
export function sanitizeRichDoc(input, { maxChars = 3000 } = {}) {
  let src = input;
  if (typeof src === "string") {
    if (src.length > maxChars * 20 + 2000) return { ok: false, error: "rich_too_large" };
    try {
      src = JSON.parse(src);
    } catch {
      return { ok: false, error: "invalid_rich" };
    }
  }
  if (!src || typeof src !== "object" || Array.isArray(src) || src.v !== RICH_VERSION || !Array.isArray(src.blocks))
    return { ok: false, error: "invalid_rich" };
  const budget = { left: maxChars };
  const blocks = [];
  for (const raw of src.blocks.slice(0, MAX_BLOCKS)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const dir = dirOf(raw.dir);
    if (raw.type === "p" || raw.type === "quote") {
      const content = cleanInlines(raw.content, budget);
      blocks.push({ type: raw.type, dir, content });
    } else if (raw.type === "code") {
      let text = cleanText(raw.text);
      if (text.length > budget.left) text = text.slice(0, Math.max(0, budget.left));
      budget.left -= text.length;
      blocks.push({ type: "code", dir, text });
    } else if (raw.type === "ul" || raw.type === "ol") {
      const items = (Array.isArray(raw.items) ? raw.items : [])
        .slice(0, MAX_ITEMS)
        .map((it) => cleanInlines(it, budget))
        .filter((it) => it.length);
      if (items.length) blocks.push({ type: raw.type, dir, items });
    }
    if (budget.left <= 0) break;
  }
  // Drop empty paragraphs at both ends (a trailing blank line from the editor).
  const empty = (b) => b.type === "p" && !b.content.some((n) => n.text?.trim());
  while (blocks.length && empty(blocks[0])) blocks.shift();
  while (blocks.length && empty(blocks[blocks.length - 1])) blocks.pop();
  const doc = { v: RICH_VERSION, blocks };
  const text = richPlainText(doc);
  if (text.length > maxChars) return { ok: false, error: "rich_too_large" };
  return { ok: true, doc, text };
}

const inlineText = (list) => list.map((n) => (n.br ? "\n" : n.text)).join("");

// Plain-text projection: one line per block, "- " and "1. " for lists, "> " for quotes.
export function richPlainText(doc) {
  const lines = [];
  for (const b of doc?.blocks || []) {
    if (b.type === "p") lines.push(inlineText(b.content));
    else if (b.type === "quote") lines.push(`> ${inlineText(b.content)}`);
    else if (b.type === "code") lines.push(b.text);
    else if (b.type === "ul") for (const it of b.items) lines.push(`- ${inlineText(it)}`);
    else if (b.type === "ol") b.items.forEach((it, i) => lines.push(`${i + 1}. ${inlineText(it)}`));
  }
  return lines.join("\n").trim();
}

// Plain text -> a document (one paragraph per line), used when the editor opens
// on text a member already typed.
export function plainToRich(text) {
  const blocks = String(text ?? "")
    .split(/\r?\n/)
    .map((line) => ({ type: "p", dir: "auto", content: line ? [{ text: line }] : [] }));
  return { v: RICH_VERSION, blocks };
}

// Parse a stored value (JSON string or object) into a clean document, or null.
export function parseRich(value, maxChars = 5000) {
  if (value == null || value === "") return null;
  const r = sanitizeRichDoc(value, { maxChars });
  return r.ok && r.doc.blocks.length ? r.doc : null;
}

export default { sanitizeRichDoc, richPlainText, plainToRich, parseRich, safeHref };
