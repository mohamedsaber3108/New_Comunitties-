// Rich text (feature 7): the allow-list serializer and its XSS vectors (pure, no database).
import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeRichDoc, richPlainText, plainToRich, parseRich, safeHref } from "../src/richText.js";

const p = (...content) => ({ v: 1, blocks: [{ type: "p", dir: "auto", content }] });
const ok = (doc, opts) => {
  const r = sanitizeRichDoc(doc, opts);
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
};

test("keeps the allowed structure and marks", () => {
  const r = ok({
    v: 1,
    blocks: [
      { type: "p", dir: "rtl", content: [{ text: "مرحبا ", marks: ["bold"] }, { br: true }, { text: "world", marks: ["italic", "code"] }] },
      { type: "quote", content: [{ text: "quoted" }] },
      { type: "code", text: "a < b" },
      { type: "ul", items: [[{ text: "one" }], [{ text: "two" }]] },
      { type: "ol", items: [[{ text: "x" }]] },
    ],
  });
  assert.equal(r.doc.blocks.length, 5);
  assert.deepEqual(r.doc.blocks[0].content[0], { text: "مرحبا ", marks: ["bold"] });
  assert.equal(r.doc.blocks[0].dir, "rtl");
  assert.equal(r.text, "مرحبا \nworld\n> quoted\na < b\n- one\n- two\n1. x");
});

test("script, onerror and tag text stay inert text, never markup", () => {
  const r = ok(p({ text: "<script>alert(1)</script><img src=x onerror=alert(1)>" }));
  assert.equal(r.doc.blocks[0].content[0].text, "<script>alert(1)</script><img src=x onerror=alert(1)>");
  // The document has no HTML field at all: only text, marks, href and br survive.
  const evil = ok({
    v: 1,
    blocks: [{ type: "p", onclick: "x()", html: "<b>x</b>", content: [{ text: "hi", marks: ["bold", "script", "__proto__"], style: "x", onerror: "y", html: "<i>" }] }],
  });
  assert.deepEqual(evil.doc.blocks[0], { type: "p", dir: "auto", content: [{ text: "hi", marks: ["bold"] }] });
});

test("unknown block types and raw html nodes are dropped", () => {
  const r = ok({ v: 1, blocks: [{ type: "html", html: "<script>x</script>" }, { type: "script", text: "x" }, { type: "p", content: [{ text: "kept" }] }] });
  assert.deepEqual(r.doc.blocks.map((b) => b.type), ["p"]);
});

test("links: https only, no javascript:, data:, http:, credentials or odd characters", () => {
  const good = ok(p({ text: "x", href: "https://example.com/a?b=1#c" })).doc.blocks[0].content[0];
  assert.equal(good.href, "https://example.com/a?b=1#c");
  for (const bad of [
    "javascript:alert(1)",
    " javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "http://example.com",
    "//example.com",
    "https://user:pw@example.com",
    "https://example.com/\"onmouseover=\"x",
    "https://example.com/<script>",
    "vbscript:x",
    "https:///nohost",
    "",
    42,
    null,
  ]) {
    const c = ok(p({ text: "x", href: bad })).doc.blocks[0].content[0];
    assert.equal(c.href, undefined, String(bad));
    assert.equal(c.text, "x");
  }
  assert.equal(safeHref("https://example.com/" + "a".repeat(3000)), null);
});

test("nested or oversized input is cut, not trusted", () => {
  const nested = ok({ v: 1, blocks: [{ type: "p", content: [{ text: "a", content: [{ text: "b" }], children: [{ text: "c" }] }] }] });
  assert.deepEqual(nested.doc.blocks[0].content, [{ text: "a" }]);
  const lists = ok({ v: 1, blocks: [{ type: "ul", items: [[{ text: "a" }], "bad", [], null, [{ text: "b" }]] }] });
  assert.equal(lists.doc.blocks[0].items.length, 2);
  const many = sanitizeRichDoc({ v: 1, blocks: Array.from({ length: 500 }, () => ({ type: "p", content: [{ text: "x" }] })) }, { maxChars: 3000 });
  assert.equal(many.doc.blocks.length, 60);
  const long = ok(p({ text: "x".repeat(5000) }), { maxChars: 800 });
  assert.equal(long.text.length, 800);
});

test("rejects wrong versions, non-objects and bad JSON", () => {
  for (const bad of [null, 5, [], { v: 2, blocks: [] }, { v: 1 }, { v: 1, blocks: "x" }, "{", "[]"]) {
    assert.equal(sanitizeRichDoc(bad).ok, false, JSON.stringify(bad));
  }
  assert.equal(sanitizeRichDoc("x".repeat(1_000_000)).error, "rich_too_large");
});

test("RTL marks are kept; bidi overrides and control characters are removed", () => {
  const r = ok(p({ text: "a\u200Fb\u200Ec\u061Cd" }));
  assert.equal(r.doc.blocks[0].content[0].text, "a\u200Fb\u200Ec\u061Cd");
  const spoof = ok(p({ text: "pay\u202Eexe.txt\u202C \u2066x\u2069 \u0000\u0007ok\u007f" }));
  assert.equal(spoof.doc.blocks[0].content[0].text, "payexe.txt x ok");
  const dir = ok({ v: 1, blocks: [{ type: "p", dir: "evil", content: [{ text: "x" }] }, { type: "p", dir: "rtl", content: [{ text: "y" }] }] });
  assert.deepEqual(dir.doc.blocks.map((b) => b.dir), ["auto", "rtl"]);
});

test("per-paragraph direction survives, empty edge paragraphs are trimmed", () => {
  const r = ok({
    v: 1,
    blocks: [
      { type: "p", content: [] },
      { type: "p", dir: "auto", content: [{ text: "English line" }] },
      { type: "p", dir: "auto", content: [{ text: "سطر عربي" }] },
      { type: "p", content: [{ br: true }] },
    ],
  });
  assert.deepEqual(r.doc.blocks.map((b) => b.content[0].text), ["English line", "سطر عربي"]);
  assert.equal(r.text, "English line\nسطر عربي");
});

test("plainToRich / parseRich / richPlainText round-trip and ignore junk", () => {
  const doc = plainToRich("one\ntwo @sara");
  assert.equal(richPlainText(ok(doc).doc), "one\ntwo @sara");
  assert.equal(parseRich(null), null);
  assert.equal(parseRich("not json"), null);
  assert.equal(parseRich(JSON.stringify({ v: 1, blocks: [{ type: "p", content: [{ text: "x", href: "javascript:1" }] }] })).blocks[0].content[0].href, undefined);
});
