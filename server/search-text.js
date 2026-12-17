// Search text helpers (item 8). Pure functions, no database access.
// normalizeSearch folds text the same way for stored `search_text` columns and
// for the query, so matching is a plain LIKE on any database (no extensions).
import { normalizeAr } from "../src/normalizeAr.js";

export const MAX_QUERY_LENGTH = 80;
export const MAX_TOKENS = 6;
export const MAX_SEARCH_TEXT = 4000;
export const LIKE_ESCAPE = "!";

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EXT_INDIC = "۰۱۲۳۴۵۶۷۸۹";

// Fold: tashkeel/tatweel off, أإآ->ا, ى->ي, ة->ه, lower-case, Arabic digits -> ASCII.
export function normalizeSearch(text) {
  return normalizeAr(text)
    .replace(/[٠-٩۰-۹]/g, (d) => {
      const i = ARABIC_INDIC.indexOf(d);
      return String(i >= 0 ? i : EXT_INDIC.indexOf(d));
    })
    .replace(/\s+/g, " ")
    .trim();
}

// Value stored in the `search_text` column: parts joined, folded, capped.
export function buildSearchText(...parts) {
  return normalizeSearch(parts.filter(Boolean).join(" ")).slice(0, MAX_SEARCH_TEXT);
}

// Query -> unique folded tokens (control characters dropped, length capped).
export function searchTokens(q) {
  const raw = [...String(q ?? "").slice(0, MAX_QUERY_LENGTH)]
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("");
  return [...new Set(normalizeSearch(raw).split(" ").filter(Boolean))].slice(0, MAX_TOKENS);
}

// Escape LIKE wildcards with the "!" escape character (use with ESCAPE '!').
export function escapeLike(token) {
  return String(token).replace(/[!%_]/g, (c) => LIKE_ESCAPE + c);
}

export function likePattern(token) {
  return `%${escapeLike(token)}%`;
}

// Rank a row: 2 when every token is in the title, 1 otherwise (body match).
export function titleMatches(title, tokens) {
  const t = normalizeSearch(title);
  return tokens.length > 0 && tokens.every((k) => t.includes(k));
}
