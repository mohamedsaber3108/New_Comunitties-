// Security hardening round (branch p8): CSP violation reports, request ids in logs, admin
// health metrics, member-created communities behind the communities.member_create flag
// (migration 0032), trigram index statements. Real server on a temp database.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_DISABLED = "true";
process.env.RATE_LIMIT_CSP_REPORT_PER_10MIN = "5";
process.env.RATE_LIMIT_COMMUNITY_CREATE_PER_DAY = "2";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-p8-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Community, FeatureFlag, CommunityRole, Membership, ContentRule } = await import("./db.js");
const { default: app } = await import("./index.js");
const { resetMetrics, parseCspReports, percentile, requestMetrics, recordRequest, cspSummary } = await import("./telemetry.js");
const { resetLimiters } = await import("./ratelimit.js");
const { logger, runWithRequestId } = await import("./logger.js");
const { TRIGRAM_INDEXES } = await import("./db.js");

let server, base;
const c = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), headers: r.headers };
}
async function signup(key, role) {
  const email = `${key}@p8.test`;
  const r = await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  assert.ok(r.status < 300, "signup " + key);
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  await User.update({ role: role || "member", username: key }, { where: { email } });
  c[key] = cookie;
}
const post = (route, body, contentType, cookie) =>
  fetch(base + "/api/v1" + route, { method: "POST", headers: { "Content-Type": contentType, ...(cookie ? { Cookie: cookie } : {}) }, body });

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  await signup("mem");
  await signup("mem2");
  await signup("adm", "admin");
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("telemetry: percentiles and the sliding window", () => {
  resetMetrics();
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([1, 2, 3, 4], 50), 2);
  assert.equal(percentile([1, 2, 3, 4], 95), 4);
  const now = Date.now();
  recordRequest(10, 200, now - 10 * 60_000); // outside the 5 minute window
  for (const ms of [10, 20, 30, 40]) recordRequest(ms, 200, now);
  recordRequest(500, 503, now);
  const m = requestMetrics(now);
  assert.equal(m.requests, 5);
  assert.equal(m.errors, 1);
  assert.equal(m.errorRate, 0.2);
  assert.equal(m.p50Ms, 30);
  assert.equal(m.p95Ms, 500);
  assert.equal(m.totalSinceStart, 6);
});

test("CSP reports: both formats are parsed, only hosts are kept", () => {
  const legacy = parseCspReports({ "csp-report": { "violated-directive": "script-src-elem", "effective-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js?token=abc", "document-uri": "https://site.test/me?t=1" } });
  assert.deepEqual(legacy, [{ directive: "script-src-elem", blocked: "evil.example", document: "site.test" }]);
  const modern = parseCspReports([{ type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "inline", documentURL: "https://site.test/" } }, { type: "network-error", body: {} }, null]);
  assert.deepEqual(modern, [{ directive: "img-src", blocked: "inline", document: "site.test" }]);
  assert.deepEqual(parseCspReports("nope"), []);
  assert.deepEqual(parseCspReports({}), []);
});

test("POST /csp-report: 204, aggregated on the admin health page, size limited, no secrets kept", async () => {
  resetMetrics();
  resetLimiters();
  const body = JSON.stringify({ "csp-report": { "effective-directive": "script-src", "blocked-uri": "https://evil.example/a.js?secret=zzz", "document-uri": "https://site.test/" } });
  for (let i = 0; i < 2; i++) assert.equal((await post("/csp-report", body, "application/csp-report")).status, 204);
  const modern = JSON.stringify([{ type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "https://img.example/p.png" } }]);
  assert.equal((await post("/csp-report", modern, "application/reports+json")).status, 204);
  assert.equal((await post("/csp-report", "not json", "application/json")).status, 400);
  const big = JSON.stringify({ "csp-report": { "blocked-uri": "x".repeat(20000) } });
  assert.equal((await post("/csp-report", big, "application/csp-report")).status, 413);

  assert.equal((await req("/admin/status", "GET", undefined, c.mem)).status, 403);
  const s = (await req("/admin/status", "GET", undefined, c.adm)).body;
  assert.equal(s.cspReports.total, 3);
  const g = s.cspReports.groups.find((x) => x.directive === "script-src");
  assert.equal(g.count, 2);
  assert.equal(g.blocked, "evil.example");
  assert.ok(!JSON.stringify(s.cspReports).includes("zzz"), "the query string is never stored");

  // Rate limit: 5 per window per IP (RATE_LIMIT_CSP_REPORT_PER_10MIN) with limiters on.
  process.env.RATE_LIMIT_DISABLED = "false";
  resetLimiters();
  try {
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await post("/csp-report", body, "application/csp-report")).status);
    assert.deepEqual(codes.slice(0, 5), [204, 204, 204, 204, 204]);
    assert.equal(codes[5], 429);
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
    resetLimiters();
  }
  assert.ok(cspSummary().total >= 3);
});

test("CSP header: report-uri added, script-src still 'self' only", async () => {
  const r = await fetch(base + "/api/v1/health");
  const csp = r.headers.get("content-security-policy");
  assert.match(csp, /report-uri \/api\/v1\/csp-report/);
  assert.match(csp, /report-to csp-endpoint/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.ok(!/unsafe-eval/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp));
  assert.equal(r.headers.get("reporting-endpoints"), 'csp-endpoint="/api/v1/csp-report"');
});

test("request id: echoed, generated, and carried by log lines written during the request", async () => {
  const given = "abcd1234-test-id";
  const r = await fetch(base + "/api/v1/health", { headers: { "X-Request-Id": given } });
  assert.equal(r.headers.get("x-request-id"), given);
  const made = (await fetch(base + "/api/v1/health")).headers.get("x-request-id");
  assert.match(made, /^[0-9a-f-]{36}$/);
  const bad = (await fetch(base + "/api/v1/health", { headers: { "X-Request-Id": "bad id with spaces!" } })).headers.get("x-request-id");
  assert.notEqual(bad, "bad id with spaces!");

  const lines = [];
  const orig = console.warn;
  console.warn = (l) => lines.push(String(l));
  try {
    runWithRequestId("req-from-test-1", () => logger.warn("something.odd", { detail: "x" }));
    logger.warn("outside.request", {});
  } finally {
    console.warn = orig;
  }
  assert.ok(lines[0].includes("req-from-test-1"), lines[0]);
  assert.ok(!lines[1].includes("req-from-test-1"));
});

test("admin health: request metrics, db pool, queue sizes", async () => {
  for (let i = 0; i < 3; i++) await req("/health");
  const s = (await req("/admin/status", "GET", undefined, c.adm)).body;
  assert.ok(s.metrics.requests.requests >= 3);
  assert.equal(typeof s.metrics.requests.p50Ms, "number");
  assert.equal(typeof s.metrics.requests.p95Ms, "number");
  assert.ok(s.metrics.requests.p95Ms >= s.metrics.requests.p50Ms);
  assert.equal(typeof s.metrics.requests.errorRate, "number");
  assert.ok("max" in s.metrics.dbPool && "inUse" in s.metrics.dbPool);
  assert.equal(typeof s.metrics.queues.outbox, "object");
  assert.equal(typeof s.metrics.queues.reportsOpen, "number");
  assert.equal(typeof s.app.uptimeSeconds, "number");
  assert.ok("backup" in s);
});

const proposal = (slug, extra = {}) => ({ slug, nameAr: "مجتمع تجريبي", nameEn: "Test community", descriptionEn: "About it", ...extra });

test("communities.member_create OFF (no flag row, or flag off): the route does not exist for anyone", async () => {
  await FeatureFlag.destroy({ where: { key: "communities.member_create" } });
  assert.equal((await req("/communities", "POST", proposal("off-one"), c.mem)).status, 404);
  assert.equal((await req("/communities", "POST", proposal("off-one"))).status, 404, "signed out");
  await FeatureFlag.create({ key: "communities.member_create", enabled: false });
  assert.equal((await req("/communities", "POST", proposal("off-one"), c.mem)).status, 404);
  assert.equal(await Community.count({ where: { slug: "off-one" } }), 0);
  // The admin route is unchanged.
  const a = await req("/admin/communities", "POST", { slug: "admin-made", nameAr: "من المدير", nameEn: "Admin made" }, c.adm);
  assert.equal(a.status, 201);
});

test("communities.member_create ON: proposal waits for review, is hidden, then approve or reject", async () => {
  await FeatureFlag.update({ enabled: true }, { where: { key: "communities.member_create" } });
  assert.equal((await req("/communities", "POST", proposal("new-one"))).status, 401, "signed out");
  assert.equal((await req("/communities", "POST", proposal("N"), c.mem)).body.error, "invalid_slug");
  assert.equal((await req("/communities", "POST", proposal("ok-slug", { nameEn: "x" }), c.mem)).body.error, "invalid_name");
  assert.equal((await req("/communities", "POST", proposal("ok-slug", { visibility: "secret" }), c.mem)).body.error, "invalid_visibility");

  const made = await req("/communities", "POST", proposal("new-one"), c.mem);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.pendingReview, true);
  assert.equal(made.body.item.reviewStatus, "pending");
  const row = await Community.findOne({ where: { slug: "new-one" } });
  assert.ok(row.archivedAt, "stored archived, so every public query ignores it");
  assert.equal(row.isOfficial, false);
  assert.ok(await CommunityRole.findOne({ where: { communityId: row.id, role: "owner" } }));
  assert.ok(await Membership.findOne({ where: { CommunityId: row.id } }));

  // Hidden everywhere public.
  assert.ok(!(await req("/communities")).body.items.some((x) => x.slug === "new-one"));
  assert.ok(!(await req("/communities", "GET", undefined, c.mem)).body.items.some((x) => x.slug === "new-one"));
  assert.equal((await req("/communities/new-one")).status, 404);
  assert.equal((await req("/communities/new-one/join", "POST", null, c.mem2)).status, 409, "archived, nobody can join");
  assert.equal((await req("/communities", "POST", proposal("new-one"), c.mem2)).status, 409, "slug taken");

  // The admin sees it as pending; a member cannot approve; unarchive is refused.
  const list = (await req("/admin/communities", "GET", undefined, c.adm)).body.items;
  assert.equal(list.find((x) => x.slug === "new-one").reviewStatus, "pending");
  assert.equal((await req(`/admin/communities/${row.id}/approve`, "POST", null, c.mem)).status, 403);
  assert.equal((await req(`/admin/communities/${row.id}/unarchive`, "POST", null, c.adm)).body.error, "review_pending");
  const ok = await req(`/admin/communities/${row.id}/approve`, "POST", null, c.adm);
  assert.equal(ok.status, 200);
  assert.equal((await req(`/admin/communities/${row.id}/approve`, "POST", null, c.adm)).status, 409);
  assert.ok((await req("/communities")).body.items.some((x) => x.slug === "new-one"));
  assert.equal((await req("/communities/new-one")).status, 200);

  // Reject path: stays hidden, marked rejected, audited.
  const second = await req("/communities", "POST", proposal("new-two"), c.mem);
  assert.equal(second.status, 201);
  const row2 = await Community.findOne({ where: { slug: "new-two" } });
  assert.equal((await req(`/admin/communities/${row2.id}/reject`, "POST", null, c.adm)).status, 200);
  assert.equal((await Community.findByPk(row2.id)).reviewStatus, "rejected");
  assert.equal((await req("/communities/new-two")).status, 404);
  const audit = await sequelize.query("SELECT action FROM \"AuditLogs\" WHERE action IN ('propose_community','approve_community','reject_community')", { type: "SELECT" });
  assert.deepEqual(audit.map((a) => a.action).sort(), ["approve_community", "propose_community", "propose_community", "reject_community"]);
});

test("communities.member_create: the keyword rules apply, 3 may wait at once, 2 a day with limiters on", async () => {
  await ContentRule.destroy({ where: {} });
  await ContentRule.create({ kind: "keyword", pattern: "casino", language: "any", action: "hold" });
  assert.equal((await req("/communities", "POST", proposal("bad-one", { descriptionEn: "best casino deals" }), c.mem2)).body.error, "content_rejected");
  await ContentRule.destroy({ where: {} });

  for (const n of [1, 2, 3]) assert.equal((await req("/communities", "POST", proposal(`wait-${n}`), c.mem2)).status, 201);
  const over = await req("/communities", "POST", proposal("wait-4"), c.mem2);
  assert.equal(over.status, 429);
  assert.equal(over.body.error, "too_many_pending");

  process.env.RATE_LIMIT_DISABLED = "false";
  resetLimiters();
  try {
    const codes = [];
    for (const n of [1, 2, 3]) codes.push((await req("/communities", "POST", proposal(`lim-${n}`), c.mem)).status);
    assert.deepEqual(codes, [201, 201, 429]);
  } finally {
    process.env.RATE_LIMIT_DISABLED = "true";
    resetLimiters();
  }
});

test("migration 0032 is additive and idempotent; trigram list covers the search_text columns", async () => {
  const mig = await import("./migrations/0032_security_hardening.js");
  assert.equal(mig.name, "0032_security_hardening");
  const qi = sequelize.getQueryInterface();
  const { Sequelize } = await import("sequelize");
  await mig.up(qi, Sequelize, null);
  await mig.up(qi, Sequelize, null);
  assert.ok((await qi.describeTable("Communities")).reviewStatus);
  assert.equal(await FeatureFlag.count({ where: { key: "communities.member_create" } }), 1);
  for (const t of ["Users", "Posts", "Events"]) assert.ok(TRIGRAM_INDEXES.some(([tb, col]) => tb === t && col === "search_text"), t);
  // Without PostgreSQL the index step is a no-op; with it, the same call must be repeatable.
  const { ensureTrigramIndexes } = await import("./db.js");
  const first = await ensureTrigramIndexes();
  assert.equal(await ensureTrigramIndexes(), first);
  if (process.env.TEST_DB_DIALECT === "postgres" && first) {
    const [rows] = await sequelize.query("SELECT indexname FROM pg_indexes WHERE indexname LIKE 'idx_%_search_text_trgm'");
    assert.equal(rows.length, 3);
  }
});
