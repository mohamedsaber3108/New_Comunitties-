// Item 8: Arabic-aware search. Folding unit tests plus /search over HTTP.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-search-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { normalizeSearch, searchTokens, escapeLike, buildSearchText } = await import("./search-text.js");
const { initDb, sequelize, User, Post, Event } = await import("./db.js");
const { default: app } = await import("./index.js");

let server, base, author;
const search = async (q) => {
  const r = await fetch(`${base}/api/v1/search?q=${encodeURIComponent(q)}`);
  return r.json();
};
const ev = (title, extra = {}) =>
  Event.create({ title, startsAt: new Date(Date.now() + 86400_000), capacity: 10, status: "published", ...extra });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  author = await User.create({ name: "أحمد سالم", username: "ahmed_s", email: "a@example.test", passwordHash: "x", discoverable: true });
  await User.create({ name: "Gone Person", username: "goneperson", email: "g@example.test", passwordHash: "x", discoverable: true, isDeleted: true, status: "deleted" });
  await Post.create({ UserId: author.id, body: "ورشة عن المدرسة والتعليم" });
  await Post.create({ UserId: author.id, body: "100% discount_code for Workshop" });
  await ev("مُؤتمَر الأعمال");
  await ev("Business Conference 2025", { description: "مؤتمر عن ريادة الأعمال" });
  await ev("ملتقى ٢٠٢٥", { description: "business meetup" });
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("folds tashkeel, tatweel, alef forms, ya, ta marbuta, case and digits", () => {
  assert.equal(normalizeSearch("مُحَمَّد"), "محمد");
  assert.equal(normalizeSearch("الـــعربية"), "العربيه");
  assert.equal(normalizeSearch("أحمد إبراهيم آمنة"), "احمد ابراهيم امنه");
  assert.equal(normalizeSearch("على مدرسة"), "علي مدرسه");
  assert.equal(normalizeSearch("Hello ٢٠٢٥ ۱۲"), "hello 2025 12");
  assert.equal(buildSearchText("Workshop", null, "ورشة"), "workshop ورشه");
});

test("tokens: unique, capped, control characters dropped, empty stays empty", () => {
  assert.deepEqual(searchTokens("  أحمد   احمد \u0000x "), ["احمد", "x"]);
  assert.deepEqual(searchTokens(""), []);
  assert.deepEqual(searchTokens(null), []);
  assert.ok(searchTokens("a b c d e f g h i j").length <= 6);
  assert.ok(searchTokens("x".repeat(500)).join("").length <= 80);
});

test("LIKE wildcards are escaped", () => {
  assert.equal(escapeLike("50%_!"), "50!%!_!!");
});

test("diacritics in the text and the query both match", async () => {
  const a = await search("مؤتمر");
  assert.ok(a.events.some((e) => e.title === "مُؤتمَر الأعمال"));
  const b = await search("مُؤتمَر");
  assert.ok(b.events.some((e) => e.title === "Business Conference 2025"));
});

test("alef forms and ta marbuta match across spellings", async () => {
  assert.equal((await search("احمد")).members.length, 1);
  assert.equal((await search("أحمد")).members.length, 1);
  assert.ok((await search("مدرسه")).posts.length >= 1);
  assert.ok((await search("المدرسة")).posts.length >= 1);
});

test("mixed Arabic and English tokens are ANDed", async () => {
  const r = await search("business الأعمال");
  assert.deepEqual(r.events.map((e) => e.title), ["Business Conference 2025"]);
  assert.equal((await search("business بلا")).events.length, 0);
});

test("Arabic-Indic digits match ASCII digits", async () => {
  assert.ok((await search("2025")).events.some((e) => e.title === "ملتقى ٢٠٢٥"));
  assert.ok((await search("٢٠٢٥")).events.some((e) => e.title === "Business Conference 2025"));
});

test("title match ranks above a description match, with type labels", async () => {
  const r = await search("business");
  assert.deepEqual(r.events.map((e) => e.title), ["Business Conference 2025", "ملتقى ٢٠٢٥"]);
  assert.ok(r.events.every((e) => e.type === "event"));
  assert.deepEqual(r.results.map((x) => x.type), ["event", "event"]);
  assert.deepEqual(r.results.map((x) => x.rank), [2, 1]);
  const m = await search("ahmed_s");
  assert.equal(m.members[0].type, "member");
  assert.equal(m.results[0].type, "member");
});

test("wildcards in the query are literal, not match-all", async () => {
  for (const q of ["%%", "__", "!!", "%_"]) {
    const r = await search(q);
    assert.equal(r.members.length + r.posts.length + r.events.length, 0, q);
  }
  const lit = await search("100%");
  assert.equal(lit.posts.length, 1);
  assert.equal((await search("discount_code")).posts.length, 1);
  assert.equal((await search("discount%code")).posts.length, 0);
  assert.equal((await search("discount_cod_")).posts.length, 0);
});

test("injection-looking input is data", async () => {
  const r = await search("' OR 1=1 --");
  assert.equal(r.members.length + r.posts.length + r.events.length, 0);
});

test("empty and one-character queries return empty lists in the old shape", async () => {
  for (const q of ["", " ", "a"]) {
    assert.deepEqual(await search(q), { members: [], posts: [], events: [], results: [] });
  }
});

test("deleted members are not found; secret column is not exposed", async () => {
  assert.equal((await search("goneperson")).members.length, 0);
  const r = await search("business");
  assert.ok(r.events.every((e) => !("searchText" in e) && !("search_text" in e)));
  assert.ok(r.members.every((m) => !("searchText" in m)));
});

test("search_text follows edits and stays current after a partial update", async () => {
  const e = await ev("Old Title Zeta");
  assert.equal((await search("zeta")).events.length, 1);
  await e.update({ title: "Renamed Omega" });
  assert.equal((await search("zeta")).events.length, 0);
  assert.equal((await search("omega")).events.length, 1);
  await e.update({ capacity: 20 });
  assert.equal((await search("omega")).events.length, 1);
});

test("results are limited to 10 per type", async () => {
  for (let i = 0; i < 14; i++) await ev(`Limitcase item ${i}`);
  const r = await search("limitcase");
  assert.equal(r.events.length, 10);
  assert.ok(r.results.length <= 30);
});

test("migration 0014: backfills search_text, safe to run again, down then up", async () => {
  const { Sequelize } = await import("sequelize");
  const m = await import("./migrations/0014_search_text.js");
  const qi = sequelize.getQueryInterface();
  assert.equal(m.name, "0014_search_text");
  await sequelize.query(`UPDATE ${qi.quoteIdentifier("Events")} SET search_text = NULL`);
  await m.up(qi, Sequelize);
  assert.ok((await search("ملتقى 2025")).events.length === 1, "backfilled from title");
  await m.up(qi, Sequelize);
  await m.down(qi, Sequelize);
  assert.equal(!!(await qi.describeTable("Users")).search_text, false);
  await m.up(qi, Sequelize);
  assert.equal((await search("ahmed_s")).members.length, 1);
});

test("query longer than 80 characters is cut, not an error", async () => {
  const r = await fetch(`${base}/api/v1/search?q=${"a".repeat(5000)}`);
  assert.equal(r.status, 200);
});
