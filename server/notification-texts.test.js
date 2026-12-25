import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { TEMPLATES, render, rowTexts, textIn } from "./notification-texts.js";

const VALUES = { name: "Mona", title: "Demo night", provider: "Acme", status: "approved", id: "42", code: "wrong_amount", place: "comment", kind: "mute", reason: "Spam links", note: "Welcome back", communityAr: "لانش باد", communityEn: "LaunchPad", until: "2027-01-01" };

test("every notification kind renders in Arabic and in English", () => {
  for (const t of Object.keys(TEMPLATES)) {
    const { ar, en, text, data } = render({ t, ...VALUES });
    assert.match(ar, /[\u0600-\u06FF]/, `${t}: Arabic`);
    assert.doesNotMatch(en, /[\u0600-\u06FF]/, `${t}: English`);
    assert.equal(text, en);
    for (const s of [ar, en]) assert.doesNotMatch(s, /undefined|null|\$\{/, `${t}: ${s}`);
    assert.deepEqual(rowTexts({ text, data }), { textAr: ar, textEn: en });
  }
});

test("status words are translated, never raw", () => {
  assert.equal(render({ t: "mentor_response", status: "declined" }).ar, "طلب الإرشاد الخاص بك: مرفوض");
  for (const status of ["pending", "approved", "rejected", "cancelled", "active", "suspended", "completed"])
    assert.doesNotMatch(render({ t: "org_status", name: "س", status }).ar, /[a-z]/i, status);
});

test("old rows and staff replies keep their text; bad data falls back; long text fits the column", () => {
  assert.deepEqual(rowTexts({ text: "Old row", data: null }), { textAr: "Old row", textEn: "Old row" });
  assert.equal(textIn({ text: "Saved", data: "{broken" }, "ar"), "Saved");
  assert.equal(render("A reply from staff").data, null);
  assert.ok(render({ t: "restricted", ...VALUES, reason: "x".repeat(500) }).ar.length <= 240);
});

test("no call site writes an English sentence into notify()", () => {
  const dir = import.meta.dirname;
  const files = [...fs.readdirSync(dir), ...fs.readdirSync(path.join(dir, "routes")).map((f) => `routes/${f}`)].filter((f) => f.endsWith(".js") && !f.endsWith(".test.js"));
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    for (const m of src.matchAll(/\bnotify\(\s*[^,()]+,\s*"[a-z_]+",\s*(["`].{0,60})/g)) assert.fail(`${f}: ${m[1]}`);
    for (const m of src.matchAll(/\{ t: "([a-z_]+)"/g)) assert.ok(TEMPLATES[m[1]], `${f}: unknown template ${m[1]}`);
  }
});
