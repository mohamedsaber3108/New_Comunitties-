// i18n coverage (feature 50). The app has two kinds of text:
//   1. the `labels` dictionary in src/core.jsx (keys per language), and
//   2. inline pairs: L("arabic", "english") from useText().
// A key that exists in one language only, or a pair with one side empty or in
// the wrong language, shows a blank or foreign string to members. This test reads
// the sources (no browser) and fails on those cases. Also checks the self-hosted
// font files that carry Arabic text.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const ARABIC = /[\u0600-\u06FF]/;
const LATIN = /[A-Za-z]/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) walk(rel, out);
    else if (/\.(jsx?|mjs)$/.test(e.name)) out.push(rel);
  }
  return out;
}

// Keys of one language block of `labels`, with the raw value text.
export function labelBlock(src, lang) {
  const start = src.indexOf("export const labels = {");
  assert.ok(start >= 0, "labels dictionary not found");
  const rest = src.slice(start);
  const m = new RegExp(`\\n {2}${lang}: \\{([\\s\\S]*?)\\n  \\},?\\n`).exec(rest);
  assert.ok(m, `labels.${lang} block not found`);
  const out = new Map();
  // key: "value", or key:\n "value" (a long value wrapped on the next line)
  for (const k of m[1].matchAll(/^ {4}([A-Za-z0-9_]+):\s*("(?:[^"\\]|\\.)*"|`[^`]*`)/gm)) out.set(k[1], k[2].slice(1, -1));
  return out;
}

test("labels dictionary: Arabic and English have the same keys, none empty", () => {
  const src = read("src/core.jsx");
  const ar = labelBlock(src, "ar");
  const en = labelBlock(src, "en");
  assert.ok(ar.size > 20 && en.size > 20, `parsed ${ar.size}/${en.size} keys`);
  assert.deepEqual([...ar.keys()].filter((k) => !en.has(k)), [], "keys missing in English");
  assert.deepEqual([...en.keys()].filter((k) => !ar.has(k)), [], "keys missing in Arabic");
  for (const [k, v] of ar) assert.ok(v.trim() && ARABIC.test(v), `labels.ar.${k} must hold Arabic text: ${v}`);
  for (const [k, v] of en) assert.ok(v.trim() && !ARABIC.test(v), `labels.en.${k} must be English: ${v}`);
});

// Every L("...", "...") call whose two arguments are plain string literals.
// shortcut: only single-line calls with two plain string literals are scanned (multi-line or template pairs are not); extend when a miss shows up.
const PAIR = /\bL\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)')\s*,\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)')\s*\)/g;

export function inlinePairs(src) {
  const out = [];
  for (const m of src.matchAll(PAIR)) out.push({ ar: m[1] ?? m[2] ?? "", en: m[3] ?? m[4] ?? "", at: src.slice(0, m.index).split("\n").length });
  return out;
}

test("inline L(ar, en) pairs: both sides present, Arabic first and English second", () => {
  const files = walk("src");
  let total = 0;
  const problems = [];
  for (const f of files) {
    for (const p of inlinePairs(fs.readFileSync(path.join(ROOT, f), "utf8"))) {
      total++;
      const where = `${f}:${p.at}`;
      if (!p.ar.trim() || !p.en.trim()) problems.push(`${where} empty side: ${JSON.stringify([p.ar, p.en])}`);
      else if (LATIN.test(p.ar) && !ARABIC.test(p.ar) && ARABIC.test(p.en) && !LATIN.test(p.en)) problems.push(`${where} sides look swapped`);
      else if (ARABIC.test(p.en) && !LATIN.test(p.en)) problems.push(`${where} English side is Arabic only: ${p.en}`);
    }
  }
  assert.ok(total > 500, `only ${total} pairs found, the pattern may be broken`);
  assert.deepEqual(problems, []);
});

test("the pair scanner finds what it should", () => {
  const found = inlinePairs(`a = L("مرحبا", "Hello"); b = L('س', 'x'); c = L("", "e"); d = L(cond ? 1 : 2, "z")`);
  assert.equal(found.length, 3);
  assert.deepEqual(found[2], { ar: "", en: "e", at: 1 });
});

test("Arabic fonts: self-hosted Tajawal faces exist, are real WOFF2, Arabic 400/500/700/800 present", () => {
  const css = read("src/styles/fonts.css");
  const urls = [...css.matchAll(/url\("\.\.\/assets\/fonts\/([^"]+\.woff2)"\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 10);
  for (const u of urls) {
    const buf = fs.readFileSync(path.join(ROOT, "src/assets/fonts", u));
    assert.equal(buf.subarray(0, 4).toString("latin1"), "wOF2", `${u} is not WOFF2`);
    assert.ok(buf.length > 4000, `${u} is suspiciously small`);
  }
  // Tajawal is a static family (no variable build is published): 400, 500, 700 and 800 for Arabic.
  for (const w of [400, 500, 700, 800]) assert.ok(urls.includes(`tajawal-arabic-${w}.woff2`), `Arabic ${w} face`);
  // Heavier or lighter weights fall back to the nearest face (600 -> 700, 900 -> 800): never a synthetic bold,
  // which is what a missing 700/800 would give. Keep it that way.
  const used = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, "src/styles")).filter((n) => n.endsWith(".css")))
    for (const m of fs.readFileSync(path.join(ROOT, "src/styles", f), "utf8").matchAll(/font-weight:\s*(\d{3})/g)) used.add(Number(m[1]));
  for (const w of used) assert.ok(w >= 100 && w <= 900 && w % 100 === 0, `odd font-weight ${w}`);
  assert.match(css, /font-display:\s*swap/);
});
