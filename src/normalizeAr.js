// One way to fold Arabic text for searching, used by the emoji picker and the
// admin palette: drop tashkeel (and tatweel), map أ إ آ to ا, ة to ه, ى to ي,
// then lower-case (for Latin letters).
export function normalizeAr(text) {
  return String(text ?? "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase();
}
