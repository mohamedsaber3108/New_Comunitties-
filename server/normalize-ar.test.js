// normalizeAr is shared by the emoji picker and the admin palette search.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeAr } from "../src/normalizeAr.js";
import { EMOJI_GROUPS, emojiMatches } from "../src/emoji.js";

test("drops tashkeel and tatweel", () => {
  assert.equal(normalizeAr("مُحَمَّد"), "محمد");
  assert.equal(normalizeAr("الـــعربية"), "العربيه");
});

test("folds hamza alef forms, teh marbuta and alef maksura", () => {
  assert.equal(normalizeAr("أحمر إبل آمن"), "احمر ابل امن");
  assert.equal(normalizeAr("مدرسة"), "مدرسه");
  assert.equal(normalizeAr("على"), "علي");
});

test("a singular Arabic word finds the plural profession emoji", () => {
  const rows = EMOJI_GROUPS.flatMap((g) => g.items);
  const find = (w) => rows.filter((x) => emojiMatches(x, normalizeAr(w))).map((x) => x[2]);
  assert.ok(find("طالب").includes("student"));
  assert.ok(find("معلم").includes("teacher"));
  assert.ok(find("فني").includes("mechanic"));
  assert.ok(find("مبرمج").includes("technologist"));
  assert.ok(find("طلاب").includes("student"));
  assert.deepEqual(find("zzzz"), []);
});

test("a typed plain form matches the dotted form, and Latin is lower-cased", () => {
  assert.ok(normalizeAr("أحمر").includes(normalizeAr("احمر")));
  assert.equal(normalizeAr("Hello"), "hello");
  assert.equal(normalizeAr(undefined), "");
});
