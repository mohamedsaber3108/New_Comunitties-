// Admin broadcasts: segment building, text rules, per-day cap and the delivery
// job. Routes are in server/routes/admin-broadcasts.js (spec section 7 item 12).
//
// Delivery model (safe to stop and restart at any point):
//   1. A broadcast that is "sending" first gets one BroadcastRecipient row per
//      matching member (bulk insert that ignores duplicates; the unique key
//      BroadcastId + UserId makes a re-run harmless).
//   2. Pending rows are taken in batches of 200. Each row is claimed with a
//      conditional UPDATE (pending -> sending), delivered, then marked sent,
//      skipped or failed. A pause of BROADCAST_BATCH_DELAY_MS sits between batches.
//   3. After a crash a row can be left in "sending". On the next run an in-app row
//      is checked against the Notification it would have created (the broadcast id
//      is in its href) and is marked sent or put back to pending. An email row
//      cannot be checked, so it is marked failed (interrupted): never sent twice.
// In-app delivery writes the same Notification row and realtime event as notify()
// in server/index.js, but never sends the per-notification email. Email goes only
// through the outbox (server/jobs.js) and only while BROADCAST_EMAIL_ENABLED=true.
import crypto from "node:crypto";
import { Op, QueryTypes } from "sequelize";
import {
  sequelize, User, Plan, Subscription, UserTag, Membership, Community, Block, Notification, NotificationPreference,
  Broadcast, BroadcastRecipient, AuditLog, ApprovalRequest,
} from "./db.js";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { enqueueEmail } from "./jobs.js";
import { publish } from "./realtime.js";

export const ROLES = ["member", "moderator", "admin", "super_admin"];
export const PERSONAS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEGMENT_KEYS = ["role", "plan", "persona", "tags", "community", "verified", "joinFrom", "joinTo"];
export const PREVIEW_SIZE = 20;
export const PREVIEW_MIN = 5;
const TIME_BUDGET_MS = 45_000;

// ---- Text rules -----------------------------------------------------------
// Plain text only. The one placeholder is {{name}}. Any other {{...}} or any
// HTML tag is refused. Returns the cleaned text, or null when it is not valid.
// { oneLine: true } (subjects, names) collapses every run of whitespace, new
// lines included, into one space. A tag that is never closed ("<img src=x onerror=")
// is refused as well.
export function cleanText(v, max, { oneLine = false } = {}) {
  if (typeof v !== "string") return null;
  // eslint-disable-next-line no-control-regex
  let t = v.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
  if (oneLine) t = t.replace(/\s+/g, " ");
  t = t.trim();
  if (t.length > max) return null;
  if (/<\/?[a-z!][^>]*(?:>|$)/i.test(t) || t.includes("<!--")) return null;
  for (const m of t.matchAll(/\{\{([^{}]*)\}\}/g)) if (m[1].trim() !== "name") return null;
  return t;
}

// Fills {{name}}. The name goes in as plain text in one pass (a replacer
// function, so "$&" in a name is not special, and a name holding "{{name}}" is
// not expanded again). Email output is HTML-escaped later by the email template.
export function renderText(text, name) {
  // eslint-disable-next-line no-control-regex
  const safe = String(name || "").replace(/[\x00-\x1f\x7f<>]/g, "").slice(0, 100).trim() || "";
  return String(text || "").replace(/\{\{\s*name\s*\}\}/g, () => safe);
}

// ---- Segments -------------------------------------------------------------
// Same filters as the admin users list, plus community and verified. Only active
// accounts are ever matched (not suspended, deleted or banned).
export function normalizeSegment(raw) {
  const s = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null;
  if (!s) return { error: "invalid_segment" };
  if (Object.keys(s).some((k) => !SEGMENT_KEYS.includes(k))) return { error: "invalid_segment" };
  const out = {};
  const blank = (v) => v === undefined || v === null || v === "";
  if (!blank(s.role)) { if (!ROLES.includes(s.role)) return { error: "invalid_segment" }; out.role = s.role; }
  if (!blank(s.persona)) { if (!PERSONAS.includes(s.persona)) return { error: "invalid_segment" }; out.persona = s.persona; }
  if (!blank(s.plan)) { if (typeof s.plan !== "string" || s.plan.length > 32) return { error: "invalid_segment" }; out.plan = s.plan; }
  if (!blank(s.community)) { if (typeof s.community !== "string" || s.community.length > 64) return { error: "invalid_segment" }; out.community = s.community; }
  if (!blank(s.verified)) {
    const v = s.verified === "true" ? true : s.verified === "false" ? false : s.verified;
    if (typeof v !== "boolean") return { error: "invalid_segment" };
    out.verified = v;
  }
  if (s.tags !== undefined && s.tags !== null) {
    if (!Array.isArray(s.tags) || s.tags.length > 10 || !s.tags.every((t) => typeof t === "string" && UUID_RE.test(t))) return { error: "invalid_segment" };
    if (s.tags.length) out.tags = [...new Set(s.tags)];
  }
  for (const k of ["joinFrom", "joinTo"]) {
    if (blank(s[k])) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s[k])) || Number.isNaN(Date.parse(`${s[k]}T00:00:00.000Z`))) return { error: "invalid_segment" };
    out[k] = String(s[k]);
  }
  return { segment: out };
}

const qi = () => sequelize.getQueryInterface();
const qt = (M) => qi().queryGenerator.quoteTable(M.getTableName());
const qc = (c) => qi().quoteIdentifier(c);
const esc = (v) => sequelize.escape(v);
const inSelect = (sql) => ({ [Op.in]: sequelize.literal(`(${sql})`) });

export async function segmentWhere(segment) {
  const and = [{ status: "active" }, { isDeleted: false }, { bannedAt: null }];
  if (segment.role) and.push({ role: segment.role });
  if (segment.persona) and.push({ persona: segment.persona });
  if (segment.verified !== undefined) and.push({ emailVerified: segment.verified });
  if (segment.joinFrom || segment.joinTo) {
    const from = segment.joinFrom ? new Date(`${segment.joinFrom}T00:00:00.000Z`) : null;
    const to = segment.joinTo ? new Date(`${segment.joinTo}T00:00:00.000Z`) : null;
    and.push({ createdAt: { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lt]: new Date(to.getTime() + 86400000) } : {}) } });
  }
  if (segment.tags?.length)
    and.push({ id: inSelect(`SELECT ${qc("UserId")} FROM ${qt(UserTag)} WHERE ${qc("TagId")} IN (${segment.tags.map(esc).join(",")})`) });
  if (segment.plan) {
    const plan = await Plan.findOne({ where: { code: segment.plan }, attributes: ["id"] });
    if (!plan) and.push({ id: null }); // unknown plan: nobody
    else
      and.push({
        id: inSelect(`SELECT ${qc("UserId")} FROM ${qt(Subscription)} WHERE ${qc("PlanId")} = ${esc(plan.id)} AND ${qc("status")} IN ('active','free')`),
      });
  }
  if (segment.community) {
    const key = segment.community;
    const c = await Community.findOne({ where: UUID_RE.test(key) ? { [Op.or]: [{ id: key }, { slug: key }] } : { slug: key }, attributes: ["id"] });
    if (!c) and.push({ id: null });
    else and.push({ id: inSelect(`SELECT ${qc("UserId")} FROM ${qt(Membership)} WHERE ${qc("CommunityId")} = ${esc(c.id)}`) });
  }
  return { [Op.and]: and };
}

export async function countSegment(segment) {
  return User.count({ where: await segmentWhere(segment) });
}

// 20 members, no name, email or username: a short reference, role, persona,
// language and join month.
export async function previewSegment(segment) {
  const where = await segmentWhere(segment);
  const [count, rows] = await Promise.all([
    User.count({ where }),
    User.findAll({ where, order: [["createdAt", "DESC"], ["id", "ASC"]], limit: PREVIEW_SIZE, attributes: ["id", "role", "persona", "language", "createdAt"] }),
  ]);
  // Under 5 members a role, persona, language and join month could point at one
  // person, so no sample is shown (same rule as the events summary).
  if (count < PREVIEW_MIN) return { count, items: [], tooFew: true };
  return {
    count,
    tooFew: false,
    items: rows.map((u) => ({
      ref: crypto.createHash("sha256").update(u.id).digest("hex").slice(0, 6).toUpperCase(),
      role: u.role,
      persona: u.persona,
      language: u.language,
      joinedMonth: new Date(u.createdAt).toISOString().slice(0, 7),
    })),
  };
}

// ---- Per-day cap ----------------------------------------------------------
// A broadcast counts against the UTC day of its scheduledAt (send now sets it to
// the moment of sending), from the moment it is scheduled or sending until it is
// canceled. Drafts and canceled ones do not count.
export const dayRange = (d) => {
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  return [start, new Date(start.getTime() + 86400000)];
};
// A canceled broadcast that had already delivered keeps counting what it sent.
export async function usedOnDay(date, excludeId, transaction) {
  const [from, to] = dayRange(date);
  const range = { scheduledAt: { [Op.gte]: from, [Op.lt]: to } };
  const skip = excludeId ? { id: { [Op.ne]: excludeId } } : {};
  const [live, canceled] = await Promise.all([
    Broadcast.sum("recipientCount", { where: { ...range, ...skip, status: { [Op.in]: ["scheduled", "sending", "sent"] } }, transaction }),
    Broadcast.sum("sentCount", { where: { ...range, ...skip, status: "canceled" }, transaction }),
  ]);
  return (Number(live) || 0) + (Number(canceled) || 0);
}

export const dailyCap = () => config.broadcast.maxPerDay;
// The threshold applies to the day's total, not to one broadcast: `used` is what
// is already counted for the same UTC day.
export const needsApproval = (count, used = 0) => count + used > config.broadcast.approvalThreshold;

// Check-and-claim for the daily cap must not interleave. Within one process a
// queue serialises it; on PostgreSQL a transaction-level advisory lock keyed by
// the UTC day does the same across processes. `work(t)` runs inside the
// transaction: everything it writes commits or rolls back together.
const CAP_LOCK_NS = 5501201;
let capQueue = Promise.resolve();
export function withCapLock(date, work) {
  const [from] = dayRange(date);
  const day = Math.floor(from.getTime() / 86400000);
  const run = () =>
    sequelize.transaction(async (t) => {
      if (sequelize.getDialect() === "postgres") await sequelize.query("SELECT pg_advisory_xact_lock(:ns, :day)", { replacements: { ns: CAP_LOCK_NS, day }, transaction: t });
      return work(t);
    });
  const next = capQueue.then(run, run);
  capQueue = next.catch(() => {});
  return next;
}
export const emailAllowed = () => !!config.broadcast.emailEnabled;
export const hashOf = (b) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify([b.id, b.segment, b.channel, b.subjectAr, b.subjectEn, b.bodyAr, b.bodyEn]))
    .digest("hex");

// ---- Delivery -------------------------------------------------------------
const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
const hrefFor = (b) => `/notifications#broadcast-${b.id}`;

// Language pick: the member's language, then the other one if empty.
export function contentFor(b, user) {
  const ar = user.language === "ar";
  const pick = (a, e) => (ar ? a || e : e || a);
  return { subject: pick(b.subjectAr, b.subjectEn), body: pick(b.bodyAr, b.bodyEn) };
}
function notificationText({ subject, body }) {
  const t = [subject, body].filter(Boolean).join(" - ").replace(/\s+/g, " ").trim();
  return t.length > 240 ? `${t.slice(0, 237)}...` : t;
}

async function auditSystem(b, action, details) {
  try {
    await AuditLog.create({ UserId: b.createdBy, action, subjectType: "broadcast", subjectId: b.id, details: JSON.stringify({ system: true, ...details }) });
  } catch (e) {
    logger.warn("broadcast.audit_failed", { id: b.id, action, error: String(e) });
  }
}

// Stops a broadcast that must not go out (status canceled) and says why in the audit.
async function refuse(b, reason, details = {}) {
  const [n] = await Broadcast.update({ status: "canceled", canceledAt: new Date() }, { where: { id: b.id, status: { [Op.in]: ["scheduled", "sending"] } } });
  if (n) await auditSystem(b, "broadcast_refused", { reason, ...details });
  return false;
}

// At start time the audience may be bigger than what was confirmed (and
// approved) when the broadcast was scheduled. The cap, the approval rule and the
// approved count are checked again against the live audience, before any row is
// written. Returns true when it may go on.
async function recheck(b, segment) {
  const total = await countSegment(segment);
  if (total < 1) return refuse(b, "no_recipients");
  const used = await usedOnDay(b.scheduledAt || new Date(), b.id);
  if (used + total > dailyCap()) return refuse(b, "daily_cap_exceeded", { total, used, cap: dailyCap() });
  if (needsApproval(total, used)) {
    let approved = 0;
    if (b.approvalId) {
      const g = await ApprovalRequest.findByPk(b.approvalId);
      approved = Number(JSON.parse(g?.payload || "{}").count) || 0;
    }
    if (!b.approvalId || total > Math.floor(approved * config.broadcast.growthTolerance))
      return refuse(b, b.approvalId ? "audience_grew_past_approval" : "approval_required", { total, used, approved, confirmed: b.recipientCount });
  }
  return true;
}

async function materialize(b) {
  const segment = JSON.parse(b.segment || "{}");
  if (!(await recheck(b, segment))) return false;
  const where = await segmentWhere(segment);
  let last = null;
  for (;;) {
    const rows = await User.findAll({
      where: last ? { [Op.and]: [where, { id: { [Op.gt]: last } }] } : where,
      attributes: ["id"],
      order: [["id", "ASC"]],
      limit: 1000,
    });
    if (!rows.length) break;
    await BroadcastRecipient.bulkCreate(rows.map((r) => ({ BroadcastId: b.id, UserId: r.id })), { ignoreDuplicates: true });
    last = rows[rows.length - 1].id;
    if (rows.length < 1000) break;
  }
  const total = await BroadcastRecipient.count({ where: { BroadcastId: b.id } });
  await Broadcast.update({ materializedAt: new Date(), recipientCount: total }, { where: { id: b.id } });
  await auditSystem(b, "broadcast_recipients_materialized", { recipients: total });
  return true;
}

// Only rows that have sat in "sending" for a few minutes are recovered: a newer
// one may belong to a runner that is still working on it.
async function recoverInterrupted(b) {
  const cutoff = new Date(Date.now() - config.broadcast.recoverAfterMs);
  const stuck = await BroadcastRecipient.findAll({ where: { BroadcastId: b.id, status: "sending", updatedAt: { [Op.lt]: cutoff } }, limit: 5000 });
  for (const r of stuck) {
    let sent = false;
    if (b.channel === "in_app") sent = !!(await Notification.findOne({ where: { UserId: r.UserId, kind: "broadcast", href: hrefFor(b) }, attributes: ["id"] }));
    if (b.channel === "in_app" && !sent) await BroadcastRecipient.update({ status: "pending" }, { where: { id: r.id, status: "sending" } });
    else
      await BroadcastRecipient.update(
        sent ? { status: "sent", processedAt: new Date() } : { status: "failed", reason: "interrupted", processedAt: new Date() },
        { where: { id: r.id, status: "sending" } },
      );
  }
  if (stuck.length) await auditSystem(b, "broadcast_recovered", { rows: stuck.length });
}

// One batch: returns the number of rows handled (0 = nothing pending).
export async function runBatch(b) {
  const candidates = await BroadcastRecipient.findAll({
    where: { BroadcastId: b.id, status: "pending" },
    order: [["id", "ASC"]],
    limit: config.broadcast.batchSize,
  });
  if (!candidates.length) return 0;
  // Claim with one conditional UPDATE ... RETURNING (pending -> sending) and
  // deliver only the rows this call really won. A second runner that picked the
  // same candidates gets back fewer rows (or none) and sends nothing twice.
  const won = await sequelize.query(
    `UPDATE ${qt(BroadcastRecipient)} SET ${qc("status")} = 'sending', ${qc("updatedAt")} = ${esc(new Date())} ` +
      `WHERE ${qc("status")} = 'pending' AND ${qc("id")} IN (${candidates.map((r) => esc(r.id)).join(",")}) RETURNING ${qc("id")}`,
    { type: QueryTypes.SELECT },
  );
  const wonIds = new Set(won.map((r) => r.id));
  const rows = candidates.filter((r) => wonIds.has(r.id));
  if (!rows.length) return candidates.length; // another runner has them; look again next round
  const ids = rows.map((r) => r.UserId);
  const [users, prefs, blocks] = await Promise.all([
    User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ["id", "name", "email", "language", "status", "isDeleted", "bannedAt", "emailVerified"] }),
    NotificationPreference.findAll({ where: { UserId: { [Op.in]: ids } } }),
    Block.findAll({
      where: { [Op.or]: [{ UserId: { [Op.in]: ids }, BlockedUserId: b.createdBy }, { UserId: b.createdBy, BlockedUserId: { [Op.in]: ids } }] },
      attributes: ["UserId", "BlockedUserId"],
    }),
  ]);
  const userBy = new Map(users.map((u) => [u.id, u]));
  const prefBy = new Map(prefs.map((p) => [p.UserId, p]));
  const blocked = new Set(blocks.flatMap((x) => [x.UserId, x.BlockedUserId]));
  const outcome = new Map(); // row id -> { status, reason }
  const inApp = []; // { row, data }
  for (const r of rows) {
    const u = userBy.get(r.UserId);
    const p = prefBy.get(r.UserId);
    let allow = [];
    try { allow = p ? JSON.parse(p.kinds || "[]") : []; } catch { allow = []; }
    const skip = (reason) => outcome.set(r.id, { status: "skipped", reason });
    if (!u || u.isDeleted || u.status !== "active" || u.bannedAt) skip("inactive");
    else if (blocked.has(u.id)) skip("blocked");
    else if (allow.length && !allow.includes("broadcast")) skip("preference");
    else if (b.channel === "in_app" && p && p.inApp === false) skip("preference");
    else if (b.channel === "email" && !(p && p.email === true)) skip("preference");
    else if (b.channel === "email" && !u.emailVerified) skip("unverified");
    else {
      const c = contentFor(b, u);
      const subject = renderText(c.subject, u.name);
      const text = renderText(c.body, u.name);
      if (b.channel === "in_app") inApp.push({ row: r, data: { UserId: u.id, kind: "broadcast", text: notificationText({ subject, body: text }), href: hrefFor(b) } });
      else {
        try {
          await enqueueEmail(u.email, "broadcast", { subject, body: text });
          outcome.set(r.id, { status: "sent", reason: null });
        } catch (e) {
          outcome.set(r.id, { status: "failed", reason: "error" });
          logger.warn("broadcast.deliver_failed", { id: b.id, userId: r.UserId, error: String(e) });
        }
      }
    }
  }
  if (inApp.length) {
    try {
      const made = await Notification.bulkCreate(inApp.map((x) => x.data));
      for (const n of made) publish(n.UserId, "notification", { id: n.id, kind: "broadcast", text: n.text, href: n.href, createdAt: n.createdAt });
      for (const x of inApp) outcome.set(x.row.id, { status: "sent", reason: null });
    } catch (e) {
      for (const x of inApp) outcome.set(x.row.id, { status: "failed", reason: "error" });
      logger.warn("broadcast.deliver_failed", { id: b.id, error: String(e) });
    }
  }
  // One UPDATE per distinct result (at most a handful per batch).
  const groups = new Map();
  for (const [id, o] of outcome) {
    const k = `${o.status}|${o.reason || ""}`;
    if (!groups.has(k)) groups.set(k, { ...o, ids: [] });
    groups.get(k).ids.push(id);
  }
  const stat = { sent: 0, skipped: 0, failed: 0 };
  for (const g of groups.values()) {
    await BroadcastRecipient.update({ status: g.status, reason: g.reason, processedAt: new Date() }, { where: { id: { [Op.in]: g.ids } } });
    stat[g.status] += g.ids.length;
  }
  const counts = {};
  for (const s of ["sent", "skipped", "failed"]) counts[s] = await BroadcastRecipient.count({ where: { BroadcastId: b.id, status: s } });
  await Broadcast.update({ sentCount: counts.sent, skippedCount: counts.skipped, failedCount: counts.failed }, { where: { id: b.id } });
  await auditSystem(b, "broadcast_batch", { batch: rows.length, ...stat });
  return rows.length;
}

async function processOne(b0, deadline) {
  let b = b0;
  if (b.channel === "email" && !emailAllowed()) return; // paused until the flag is on
  if (!b.materializedAt && !(await materialize(b))) return; // refused: canceled and audited
  b = await Broadcast.findByPk(b.id);
  await recoverInterrupted(b);
  while (Date.now() < deadline) {
    const fresh = await Broadcast.findByPk(b.id);
    if (!fresh || fresh.status !== "sending") return; // canceled meanwhile
    const n = await runBatch(fresh);
    if (!n) {
      // Rows another runner is still working on: finish on a later round.
      if (await BroadcastRecipient.count({ where: { BroadcastId: b.id, status: "sending" } })) return;
      const [done] = await Broadcast.update({ status: "sent", completedAt: new Date() }, { where: { id: b.id, status: "sending" } });
      if (done) {
        const f = await Broadcast.findByPk(b.id);
        await auditSystem(f, "broadcast_completed", { sent: f.sentCount, skipped: f.skippedCount, failed: f.failedCount, recipients: f.recipientCount });
      }
      return;
    }
    await sleep(config.broadcast.batchDelayMs);
  }
}

// A scheduled broadcast only starts while its creator is still an active,
// unbanned admin or super_admin. Otherwise it is canceled and audited.
async function creatorMayStart(b) {
  const u = await User.findByPk(b.createdBy, { attributes: ["id", "role", "status", "isDeleted", "bannedAt"] });
  if (u && u.status === "active" && !u.isDeleted && !u.bannedAt && ["admin", "super_admin"].includes(u.role)) return true;
  await refuse(b, "creator_not_allowed", { creatorStatus: u ? u.status : "missing", creatorRole: u ? u.role : null });
  return false;
}

// One delivery run at a time across processes. PostgreSQL: a transaction-level
// try-lock (held for the run; a second process skips). SQLite: one process only.
const RUN_LOCK = 5501202;
async function withRunLock(fn) {
  if (sequelize.getDialect() !== "postgres") return fn();
  return sequelize.transaction(async (t) => {
    const [row] = await sequelize.query("SELECT pg_try_advisory_xact_lock(:k) AS ok", { replacements: { k: RUN_LOCK }, type: QueryTypes.SELECT, transaction: t });
    if (!row?.ok) return { skipped: true };
    return fn();
  });
}

let running = false;
// The job: start due scheduled broadcasts, then work every "sending" one.
// Safe to call at any time and from several places; one run at a time.
export async function processBroadcasts(opts = {}) {
  if (running) return { skipped: true };
  running = true;
  try {
    return await withRunLock(() => processLocked(opts));
  } finally {
    running = false;
  }
}

async function processLocked({ now = new Date(), budgetMs = TIME_BUDGET_MS } = {}) {
  {
    const due = await Broadcast.findAll({ where: { status: "scheduled", scheduledAt: { [Op.lte]: now } }, order: [["scheduledAt", "ASC"]], limit: 20 });
    let started = 0;
    for (const b of due) {
      if (b.channel === "email" && !emailAllowed()) continue;
      if (!(await creatorMayStart(b))) continue;
      const [n] = await Broadcast.update({ status: "sending", startedAt: new Date() }, { where: { id: b.id, status: "scheduled" } });
      if (n) {
        started++;
        await auditSystem(b, "broadcast_started", { scheduled: true });
      }
    }
    const active = await Broadcast.findAll({ where: { status: "sending" }, order: [["startedAt", "ASC"]], limit: 20 });
    const deadline = Date.now() + budgetMs;
    for (const b of active) await processOne(b, deadline);
    return { started, worked: active.length };
  }
}

export default { processBroadcasts };
