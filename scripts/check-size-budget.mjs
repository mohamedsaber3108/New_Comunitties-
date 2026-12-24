// Size budget for the landing page (see docs/PERFORMANCE.md). Reads the
// built dist/ and the budgets in scripts/size-budget.json, measures gzip
// level 9 sizes and exits 1 when a budget is exceeded.
//   node scripts/check-size-budget.mjs [dist-dir] [budget.json]
// Entry JS = the file named in <meta name="usam-app"> (react is a separate
// shared chunk). Entry CSS = the stylesheet linked in index.html. The landing
// chunks are the modulepreloaded ones plus the named landing chunks (matched
// by the file name before the hash, e.g. "gsap" for gsap-AbC123.js).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DIST = path.join(here, "..", "dist");
export const DEFAULT_BUDGET = path.join(here, "size-budget.json");

const gz = (file) => zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;
const kb = (n) => Math.round((n / 1024) * 10) / 10;
const chunkName = (file) => path.basename(file).replace(/-[A-Za-z0-9_-]{8}\.(js|css)$/, "");

export function checkBudget(dist = DEFAULT_DIST, budgetFile = DEFAULT_BUDGET) {
  const budget = JSON.parse(fs.readFileSync(budgetFile, "utf8"));
  const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const meta = (n) => html.match(new RegExp(`<meta name="${n}" content="([^"]*)"`))?.[1] || "";
  const entry = meta("usam-app");
  const preloads = meta("usam-app-preload").split(" ").filter(Boolean);
  const css = [...html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  const rows = [];
  const errors = [];
  const add = (label, bytes, limitKB) => {
    const row = { label, kb: kb(bytes), limitKB, ok: bytes <= limitKB * 1024 };
    rows.push(row);
    if (!row.ok) errors.push(`${label}: ${row.kb} KB gzip, budget ${limitKB} KB`);
  };
  const abs = (u) => path.join(dist, u.replace(/^\//, ""));
  if (!entry) errors.push("index.html has no usam-app meta tag (entry script not found)");
  else add(`entry JS ${path.basename(entry)}`, gz(abs(entry)), budget.entryJsGzipKB);
  if (!css.length) errors.push("index.html links no stylesheet (entry CSS not found)");
  else add(`entry CSS ${css.map((c) => path.basename(c)).join(" + ")}`, css.reduce((s, c) => s + gz(abs(c)), 0), budget.entryCssGzipKB);
  let initial = entry ? gz(abs(entry)) : 0;
  for (const p of preloads) {
    const size = gz(abs(p));
    initial += size;
    add(`preloaded chunk ${path.basename(p)}`, size, budget.landingChunksGzipKB[chunkName(p)] ?? budget.defaultPreloadedChunkGzipKB);
  }
  add("initial JS (entry + preloaded chunks)", initial, budget.initialJsGzipKB);
  const assets = fs.readdirSync(path.join(dist, "assets"));
  for (const [name, limit] of Object.entries(budget.landingChunksGzipKB)) {
    if (preloads.some((p) => chunkName(p) === name)) continue; // already checked above
    const f = assets.find((a) => a.endsWith(".js") && chunkName(a) === name);
    if (f) add(`landing chunk ${f}`, gz(path.join(dist, "assets", f)), limit);
  }
  return { rows, errors };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = path.resolve(process.argv[2] || DEFAULT_DIST);
  if (!fs.existsSync(path.join(dist, "index.html"))) {
    console.log(`size budget: skipped, ${dist} has no index.html (run npm run build first)`);
    process.exit(0);
  }
  const { rows, errors } = checkBudget(dist, process.argv[3] || DEFAULT_BUDGET);
  for (const r of rows) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.label}: ${r.kb} / ${r.limitKB} KB gzip`);
  if (errors.length) {
    console.error(`\nsize budget FAILED:\n- ${errors.join("\n- ")}\nSee docs/PERFORMANCE.md (what to do when it fails).`);
    process.exit(1);
  }
  console.log("size budget: all within budget");
}
