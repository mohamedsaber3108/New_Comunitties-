// Size budget (scripts/check-size-budget.mjs). The check on the real dist/
// runs only after a build and skips with a message when dist/ is missing
// (CI builds before npm test). The synthetic tests always run.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { checkBudget, DEFAULT_DIST, DEFAULT_BUDGET } from "../scripts/check-size-budget.mjs";

// Random bytes do not compress: gzip size is about the raw size.
const noise = (n) => crypto.randomBytes(n);

function fakeDist(jsKB, cssKB) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "usam-budget-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "assets", "index-AbCd1234.js"), noise(jsKB * 1024));
  fs.writeFileSync(path.join(dir, "assets", "react-AbCd1234.js"), noise(10 * 1024));
  fs.writeFileSync(path.join(dir, "assets", "index-AbCd1234.css"), noise(cssKB * 1024));
  fs.writeFileSync(
    path.join(dir, "index.html"),
    '<html><head><meta name="usam-app" content="/assets/index-AbCd1234.js"><meta name="usam-app-preload" content="/assets/react-AbCd1234.js">' +
      '<link rel="stylesheet" crossorigin href="/assets/index-AbCd1234.css"></head><body></body></html>',
  );
  return dir;
}

test("budget file has the required keys", () => {
  const b = JSON.parse(fs.readFileSync(DEFAULT_BUDGET, "utf8"));
  assert.equal(b.entryJsGzipKB, 60);
  assert.equal(b.entryCssGzipKB, 35);
  assert.ok(b.landingChunksGzipKB.react > 0);
});

test("a small entry passes", () => {
  const dir = fakeDist(20, 10);
  const r = checkBudget(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(r.errors, []);
});

test("an entry JS over 60 KB gzip fails", () => {
  const dir = fakeDist(70, 10);
  const r = checkBudget(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.ok(r.errors.some((e) => /entry JS/.test(e)), r.errors.join("\n"));
});

test("an entry CSS over 35 KB gzip fails", () => {
  const dir = fakeDist(20, 45);
  const r = checkBudget(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.ok(r.errors.some((e) => /entry CSS/.test(e)), r.errors.join("\n"));
});

test("a landing chunk over its budget fails", () => {
  const dir = fakeDist(20, 10);
  fs.writeFileSync(path.join(dir, "assets", "react-AbCd1234.js"), noise(100 * 1024));
  const r = checkBudget(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.ok(r.errors.some((e) => /react/.test(e)), r.errors.join("\n"));
});

test("the real build is within budget", (t) => {
  if (!fs.existsSync(path.join(DEFAULT_DIST, "index.html"))) {
    t.skip("dist/ is missing: run npm run build, then npm test, to check the size budget");
    return;
  }
  const { errors } = checkBudget();
  assert.deepEqual(errors, [], "size budget exceeded, see docs/PERFORMANCE.md");
});
