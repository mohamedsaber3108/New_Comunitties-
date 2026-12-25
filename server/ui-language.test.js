// Client text rules: dates and statuses follow the site language, and no page
// falls back to the browser's own prompt() or confirm().
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { dateTime, day, eventTime, memberTime } from "../src/dates.js";
import { statusLabel, STATUS_KEYS } from "../src/statusLabels.js";

const ar = (a) => a;
const en = (_a, e) => e;
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(dir, f.name)) : [path.join(dir, f.name)]));
const sources = walk(path.join(import.meta.dirname, "../src")).filter((f) => /\.jsx?$/.test(f));

test("no window.prompt, window.confirm or date without a language in src", () => {
  for (const f of sources) {
    const src = fs.readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(src, /window\.(prompt|confirm)\b/, f);
    assert.doesNotMatch(src, /toLocale(Date|Time)?String\(\s*(\[\s*\]|undefined|\))/, f);
  }
});

test("dates follow the site language", () => {
  const d = "2027-01-05T18:00:00Z";
  assert.match(day(d, ar), /[\u0600-\u06FF]/);
  assert.match(day(d, en), /5 Jan 2027/);
  assert.equal(dateTime(null, en), "");
  assert.equal(dateTime("nonsense", ar), "");
});

test("an event shows Cairo time, plus the member's time only when it differs", () => {
  const d = "2027-01-05T18:00:00Z";
  assert.equal(memberTime(d, en, "Africa/Cairo"), "");
  assert.match(eventTime(d, en, "Africa/Cairo"), /20:00 Cairo time$/);
  assert.match(eventTime(d, en, "America/New_York"), /20:00 Cairo time \(5 Jan 2027, 13:00 your time\)$/);
  assert.match(eventTime(d, ar, "Asia/Dubai"), /بتوقيت القاهرة \(.*بتوقيتك\)$/);
});

test("every status has an Arabic and an English label; unknown words never show raw", () => {
  for (const s of [...STATUS_KEYS, "some_new_status"]) {
    assert.match(statusLabel(s, ar), /^[\u0600-\u06FF ]+$/, s);
    assert.match(statusLabel(s, en), /^[A-Z][A-Za-z ]+$/, s);
  }
});
