// One-off codemod (launch spec 3.2): swap raw px values that EXACTLY equal a
// design token for the token, and raise every font size below 12px to
// --fs-12. Values that do not equal a token are left alone.
// Usage: node scripts/apply-design-tokens.mjs <file.css> [...]
// Prints a per-file count; safe to run twice (tokens are not px).
import fs from "node:fs";

const FS = new Set([12, 14, 16, 18, 20, 24, 30, 38, 48]);
const SPACE = new Map([[4, 1], [8, 2], [12, 3], [16, 4], [24, 5], [32, 6], [48, 7], [64, 8]]);
const SPACE_PROP = /^(margin|padding)(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|^(gap|row-gap|column-gap)$|^inset(-(block|inline)(-(start|end))?)?$/;

function fontToken(px) {
  if (px < 12) return "var(--fs-12)";
  if (FS.has(px)) return `var(--fs-${px})`;
  return null;
}

// Split a value on top-level whitespace (not inside parentheses or quotes).
function topLevelTokens(value) {
  const out = [];
  let depth = 0;
  let quote = null;
  let cur = "";
  for (const ch of value) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      out.push(ch);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const stats = { font: 0, raised: 0, space: 0 };

function fontSizeValue(value) {
  const m = value.trim().match(/^(\d*\.?\d+)(px|rem)(\s*!important)?$/);
  if (!m) return value;
  const px = m[2] === "rem" ? Number(m[1]) * 16 : Number(m[1]);
  if (!Number.isInteger(px) && px >= 12) return value;
  const tok = px < 12 ? "var(--fs-12)" : fontToken(px);
  if (!tok) return value;
  stats.font++;
  if (px < 12) stats.raised++;
  const lead = value.match(/^\s*/)[0];
  return `${lead}${tok}${m[3] || ""}`;
}

// font shorthand: "<weight> <size>[/<lh>] <family>". Only the size changes.
function fontShorthand(value) {
  return value.replace(/(^|\s)(\d+)px(?=\/|\s)/, (all, pre, n) => {
    const tok = fontToken(Number(n));
    if (!tok) return all;
    stats.font++;
    if (Number(n) < 12) stats.raised++;
    return `${pre}${tok}`;
  });
}

function spaceValue(value) {
  return topLevelTokens(value)
    .map((t) => {
      const m = t.match(/^(\d+)px$/);
      if (!m || !SPACE.has(Number(m[1]))) return t;
      stats.space++;
      return `var(--space-${SPACE.get(Number(m[1]))})`;
    })
    .join("");
}

function transform(css) {
  // Keep comments out of the declaration scan.
  const comments = [];
  let body = css.replace(/\/\*[\s\S]*?\*\//g, (c) => {
    comments.push(c);
    return `@@COMMENT${comments.length - 1}@@`;
  });
  body = body.replace(/(^|[{;\s])([a-z-]+)(\s*:\s*)([^;{}]+?)(?=\s*[;}])/g, (all, pre, prop, colon, value) => {
    let next = value;
    if (prop === "font-size") next = fontSizeValue(value);
    else if (prop === "font") next = fontShorthand(value);
    else if (SPACE_PROP.test(prop)) next = spaceValue(value);
    return `${pre}${prop}${colon}${next}`;
  });
  return body.replace(/@@COMMENT(\d+)@@/g, (_, i) => comments[Number(i)]);
}

for (const file of process.argv.slice(2)) {
  stats.font = stats.raised = stats.space = 0;
  const before = fs.readFileSync(file, "utf8");
  const after = transform(before);
  if (after !== before) fs.writeFileSync(file, after);
  console.log(`${file}: font-size ${stats.font} (raised ${stats.raised}), spacing ${stats.space}`);
}
