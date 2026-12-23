// Admin broadcasts (spec section 7 item 12). Migration 0024_broadcasts.
//   GET    /api/v1/admin/broadcasts/config               switches, caps, used today
//   POST   /api/v1/admin/broadcasts/segment/count        { segment } -> { count }
//   POST   /api/v1/admin/broadcasts/segment/preview      { segment } -> { count, items[20] } (anonymised)
//   GET    /api/v1/admin/broadcast-templates             list
//   POST   /api/v1/admin/broadcast-templates             create
//   PATCH  /api/v1/admin/broadcast-templates/:id         edit
//   DELETE /api/v1/admin/broadcast-templates/:id         delete
//   GET    /api/v1/admin/broadcasts                      list (?status=&page=)
//   POST   /api/v1/admin/broadcasts                      create a draft
//   GET    /api/v1/admin/broadcasts/:id                  detail with progress and audit trail
//   PATCH  /api/v1/admin/broadcasts/:id                  edit a draft
//   DELETE /api/v1/admin/broadcasts/:id                  delete a draft
//   POST   /api/v1/admin/broadcasts/:id/test             send a test to the caller only
//   POST   /api/v1/admin/broadcasts/:id/send             send now
//   POST   /api/v1/admin/broadcasts/:id/schedule         schedule for a later time
//   POST   /api/v1/admin/broadcasts/:id/cancel           cancel (draft, scheduled or sending)
//
// Rules, all enforced here on the server:
//   - admin or super_admin only; every write is audited with IP and request id.
//   - Sending needs { confirmCount } equal to the live recipient count.
//   - More than 500 recipients in the UTC day's total (this broadcast plus what is
//     already counted) needs a second admin (server/approvals.js action
//     send_broadcast): the first call with a reason creates the request, the
//     requester repeats the call with approvalId once it is approved. The grant is
//     bound to the exact content, segment, channel and recipient count, is single
//     use, and is consumed in the same transaction that claims the broadcast.
//   - At most BROADCAST_MAX_PER_DAY (default 2000) recipients per UTC day. The
//     check and the claim run under one lock (advisory lock on PostgreSQL).
//   - When the job starts a scheduled broadcast it checks again: creator still an
//     active admin, cap, the 500 rule and the approved count (server/broadcasts.js).
//   - The email channel is refused unless BROADCAST_EMAIL_ENABLED=true.
//   - Text is plain: no HTML, only the {{name}} placeholder.
import { Op } from "sequelize";
import { Broadcast, BroadcastTemplate, BroadcastRecipient, AuditLog, ApprovalRequest, User, Notification, BROADCAST_STATUSES } from "../db.js";
import { config } from "../config.js";
import { adminUsersLimiter, adminBroadcastReadLimiter } from "../ratelimit.js";
import { enqueueEmail, registerScheduled } from "../jobs.js";
import { publish } from "../realtime.js";
import {
  cleanText, renderText, normalizeSegment, countSegment, previewSegment, usedOnDay, dailyCap, needsApproval, emailAllowed, hashOf,
  contentFor, processBroadcasts, withCapLock,
} from "../broadcasts.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRANT_TTL_MS = 60 * 60 * 1000;
const SUBJECT_MAX = 200;
const BODY_MAX = 2000;
const NAME_MAX = 120;
const PAGE_SIZE = 25;

export function registerAdminBroadcastRoutes(app, deps) {
  const { auth, admin, fail, audit } = deps;
  const limit = adminUsersLimiter;
  const readLimit = adminBroadcastReadLimiter;
  // The delivery job: picks due scheduled broadcasts and continues "sending"
  // ones after a restart. Runs once a minute when the worker is enabled.
  registerScheduled("broadcasts", 60_000, () => processBroadcasts());
  const body = (req) => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

  const guardId = (req, res) => {
    if (!UUID_RE.test(String(req.params.id))) return fail(res, 404, "not_found"), false;
    return true;
  };
  const run = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      next(e);
    }
  };

  // Text fields: undefined stays undefined; anything else must pass cleanText.
  function textFields(b, { required = false } = {}) {
    const out = {};
    for (const [k, max] of [["subjectAr", SUBJECT_MAX], ["subjectEn", SUBJECT_MAX], ["bodyAr", BODY_MAX], ["bodyEn", BODY_MAX]]) {
      if (b[k] === undefined) continue;
      const v = cleanText(b[k], max, { oneLine: /^subject/.test(k) });
      if (v === null) return { error: /^body/.test(k) ? "invalid_body" : "invalid_subject" };
      out[k] = v;
    }
    if (required && !(out.bodyAr || out.bodyEn)) return { error: "invalid_body" };
    return { fields: out };
  }

  const view = (r) => ({
    id: r.id,
    templateId: r.templateId,
    subjectAr: r.subjectAr,
    subjectEn: r.subjectEn,
    bodyAr: r.bodyAr,
    bodyEn: r.bodyEn,
    segment: JSON.parse(r.segment || "{}"),
    channel: r.channel,
    status: r.status,
    scheduledAt: r.scheduledAt,
    startedAt: r.startedAt,
    completedAt: r.completedAt,
    canceledAt: r.canceledAt,
    createdBy: r.createdBy,
    recipientCount: r.recipientCount,
    sentCount: r.sentCount,
    skippedCount: r.skippedCount,
    failedCount: r.failedCount,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  });
  const tplView = (t) => ({
    id: t.id, name: t.name, subjectAr: t.subjectAr, subjectEn: t.subjectEn, bodyAr: t.bodyAr, bodyEn: t.bodyEn, createdAt: t.createdAt, updatedAt: t.updatedAt,
  });
  const diff = (before, after) => {
    const d = {};
    for (const k of Object.keys(after)) if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) d[k] = { from: before[k] ?? null, to: after[k] ?? null };
    return d;
  };

  // ---- Config ---------------------------------------------------------------
  app.get("/api/v1/admin/broadcasts/config", auth, admin, readLimit, run(async (req, res) => {
    const used = await usedOnDay(new Date());
    res.json({
      emailEnabled: emailAllowed(),
      emailDisabledReason: emailAllowed() ? null : "email_provider_not_chosen",
      maxPerDay: dailyCap(),
      usedToday: used,
      approvalThreshold: config.broadcast.approvalThreshold,
      batchSize: config.broadcast.batchSize,
    });
  }));

  // ---- Segment count and preview -------------------------------------------
  app.post("/api/v1/admin/broadcasts/segment/count", auth, admin, readLimit, run(async (req, res) => {
    const s = normalizeSegment(body(req).segment ?? {});
    if (s.error) return fail(res, 400, s.error);
    res.json({ count: await countSegment(s.segment) });
  }));
  app.post("/api/v1/admin/broadcasts/segment/preview", auth, admin, readLimit, run(async (req, res) => {
    const s = normalizeSegment(body(req).segment ?? {});
    if (s.error) return fail(res, 400, s.error);
    res.json(await previewSegment(s.segment));
  }));

  // ---- Templates ------------------------------------------------------------
  app.get("/api/v1/admin/broadcast-templates", auth, admin, readLimit, run(async (req, res) => {
    const rows = await BroadcastTemplate.findAll({ order: [["name", "ASC"]], limit: 200 });
    res.json({ items: rows.map(tplView) });
  }));

  app.post("/api/v1/admin/broadcast-templates", auth, admin, limit, run(async (req, res) => {
    const b = body(req);
    const name = cleanText(b.name, NAME_MAX);
    if (!name || name.length < 2 || /\{\{/.test(name)) return fail(res, 400, "invalid_name");
    const t = textFields(b, { required: true });
    if (t.error) return fail(res, 400, t.error);
    const row = await BroadcastTemplate.create({ name, subjectAr: "", subjectEn: "", bodyAr: "", bodyEn: "", ...t.fields, createdBy: req.user.id });
    await audit(req, "broadcast_template_create", "broadcast_template", row.id, { diff: diff({}, tplView(row)) });
    res.status(201).json(tplView(row));
  }));

  app.patch("/api/v1/admin/broadcast-templates/:id", auth, admin, limit, run(async (req, res) => {
    if (!guardId(req, res)) return;
    const row = await BroadcastTemplate.findByPk(req.params.id);
    if (!row) return fail(res, 404, "not_found");
    const b = body(req);
    const patch = {};
    if (b.name !== undefined) {
      const name = cleanText(b.name, NAME_MAX);
      if (!name || name.length < 2 || /\{\{/.test(name)) return fail(res, 400, "invalid_name");
      patch.name = name;
    }
    const t = textFields(b);
    if (t.error) return fail(res, 400, t.error);
    Object.assign(patch, t.fields);
    const merged = { ...tplView(row), ...patch };
    if (!(merged.bodyAr || merged.bodyEn)) return fail(res, 400, "invalid_body");
    const before = tplView(row);
    await row.update(patch);
    await audit(req, "broadcast_template_update", "broadcast_template", row.id, { diff: diff(before, tplView(row)) });
    res.json(tplView(row));
  }));

  app.delete("/api/v1/admin/broadcast-templates/:id", auth, admin, limit, run(async (req, res) => {
    if (!guardId(req, res)) return;
    const row = await BroadcastTemplate.findByPk(req.params.id);
    if (!row) return fail(res, 404, "not_found");
    const before = tplView(row);
    await row.destroy();
    await audit(req, "broadcast_template_delete", "broadcast_template", before.id, { diff: diff(before, {}) });
    res.json({ ok: true });
  }));

  // ---- Broadcasts: draft CRUD ----------------------------------------------
  async function names(ids) {
    const list = [...new Set(ids.filter(Boolean))];
    const rows = list.length ? await User.findAll({ where: { id: { [Op.in]: list } }, attributes: ["id", "name"] }) : [];
    return new Map(rows.map((u) => [u.id, u.name]));
  }

  app.get("/api/v1/admin/broadcasts", auth, admin, readLimit, run(async (req, res) => {
    const where = BROADCAST_STATUSES.includes(req.query.status) ? { status: req.query.status } : {};
    const page = Math.max(1, Math.min(1000, Number(req.query.page) || 1));
    const { rows, count } = await Broadcast.findAndCountAll({ where, order: [["createdAt", "DESC"]], limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
    const by = await names(rows.map((r) => r.createdBy));
    res.json({
      items: rows.map((r) => ({ ...view(r), createdByName: by.get(r.createdBy) || null })),
      page, pageSize: PAGE_SIZE, total: count, totalPages: Math.ceil(count / PAGE_SIZE),
    });
  }));

  function checkChannel(res, channel) {
    if (channel !== "in_app" && channel !== "email") return fail(res, 400, "invalid_channel"), false;
    if (channel === "email" && !emailAllowed()) return fail(res, 409, "email_channel_disabled"), false;
    return true;
  }

  app.post("/api/v1/admin/broadcasts", auth, admin, limit, run(async (req, res) => {
    const b = body(req);
    const channel = b.channel === undefined ? "in_app" : b.channel;
    if (!checkChannel(res, channel)) return;
    const s = normalizeSegment(b.segment ?? {});
    if (s.error) return fail(res, 400, s.error);
    const t = textFields(b);
    if (t.error) return fail(res, 400, t.error);
    let base = {};
    let templateId = null;
    if (b.templateId !== undefined && b.templateId !== null && b.templateId !== "") {
      const tpl = UUID_RE.test(String(b.templateId)) ? await BroadcastTemplate.findByPk(b.templateId) : null;
      if (!tpl) return fail(res, 400, "unknown_template");
      templateId = tpl.id;
      base = { subjectAr: tpl.subjectAr, subjectEn: tpl.subjectEn, bodyAr: tpl.bodyAr, bodyEn: tpl.bodyEn };
    }
    const f = { subjectAr: "", subjectEn: "", bodyAr: "", bodyEn: "", ...base, ...t.fields };
    if (!(f.bodyAr || f.bodyEn)) return fail(res, 400, "invalid_body");
    const row = await Broadcast.create({ ...f, templateId, segment: JSON.stringify(s.segment), channel, status: "draft", createdBy: req.user.id });
    await audit(req, "broadcast_create", "broadcast", row.id, { diff: diff({}, view(row)) });
    res.status(201).json(view(row));
  }));

  app.get("/api/v1/admin/broadcasts/:id", auth, admin, readLimit, run(async (req, res) => {
    if (!guardId(req, res)) return;
    const row = await Broadcast.findByPk(req.params.id);
    if (!row) return fail(res, 404, "not_found");
    const [pending, working, trail, reasons, by] = await Promise.all([
      BroadcastRecipient.count({ where: { BroadcastId: row.id, status: "pending" } }),
      BroadcastRecipient.count({ where: { BroadcastId: row.id, status: "sending" } }),
      AuditLog.findAll({ where: { subjectType: "broadcast", subjectId: row.id }, order: [["createdAt", "DESC"]], limit: 100 }),
      BroadcastRecipient.findAll({ where: { BroadcastId: row.id, status: { [Op.in]: ["skipped", "failed"] } }, attributes: ["reason"] }),
      names([row.createdBy]),
    ]);
    const skipReasons = {};
    for (const r of reasons) skipReasons[r.reason || "other"] = (skipReasons[r.reason || "other"] || 0) + 1;
    const actors = await names(trail.map((a) => a.UserId));
    res.json({
      ...view(row),
      createdByName: by.get(row.createdBy) || null,
      progress: { total: row.recipientCount, pending, working, sent: row.sentCount, skipped: row.skippedCount, failed: row.failedCount },
      skipReasons,
      trail: trail.map((a) => ({ id: a.id, action: a.action, actorId: a.UserId, actorName: actors.get(a.UserId) || null, details: a.details, createdAt: a.createdAt })),
    });
  }));

  async function loadDraft(req, res) {
    if (!guardId(req, res)) return null;
    const row = await Broadcast.findByPk(req.params.id);
    if (!row) return fail(res, 404, "not_found"), null;
    return row;
  }

  app.patch("/api/v1/admin/broadcasts/:id", auth, admin, limit, run(async (req, res) => {
    const row = await loadDraft(req, res);
    if (!row) return;
    if (row.status !== "draft") return fail(res, 409, "invalid_state");
    const b = body(req);
    const patch = {};
    if (b.channel !== undefined) {
      if (!checkChannel(res, b.channel)) return;
      patch.channel = b.channel;
    }
    if (b.segment !== undefined) {
      const s = normalizeSegment(b.segment);
      if (s.error) return fail(res, 400, s.error);
      patch.segment = JSON.stringify(s.segment);
    }
    const t = textFields(b);
    if (t.error) return fail(res, 400, t.error);
    Object.assign(patch, t.fields);
    const next = { ...view(row), ...patch };
    if (!(next.bodyAr || next.bodyEn)) return fail(res, 400, "invalid_body");
    const before = view(row);
    await row.update({ ...patch, approvalId: null });
    await audit(req, "broadcast_update", "broadcast", row.id, { diff: diff(before, view(row)) });
    res.json(view(row));
  }));

  app.delete("/api/v1/admin/broadcasts/:id", auth, admin, limit, run(async (req, res) => {
    const row = await loadDraft(req, res);
    if (!row) return;
    if (row.status !== "draft") return fail(res, 409, "invalid_state");
    const before = view(row);
    await row.destroy();
    await audit(req, "broadcast_delete", "broadcast", before.id, { diff: diff(before, {}) });
    res.json({ ok: true });
  }));

  // ---- Test to me -----------------------------------------------------------
  app.post("/api/v1/admin/broadcasts/:id/test", auth, admin, limit, run(async (req, res) => {
    const row = await loadDraft(req, res);
    if (!row) return;
    if (row.channel === "email" && !emailAllowed()) return fail(res, 409, "email_channel_disabled");
    const c = contentFor(row, req.user);
    const subject = renderText(c.subject, req.user.name);
    const text = renderText(c.body, req.user.name);
    if (row.channel === "in_app") {
      const line = [subject, text].filter(Boolean).join(" - ").replace(/\s+/g, " ");
      const n = await Notification.create({ UserId: req.user.id, kind: "broadcast_test", text: `[Test] ${line}`.slice(0, 240), href: "/notifications" });
      publish(req.user.id, "notification", { id: n.id, kind: n.kind, text: n.text, href: n.href, createdAt: n.createdAt });
    } else {
      await enqueueEmail(req.user.email, "broadcast", { subject: `[Test] ${subject}`, body: text });
    }
    await audit(req, "broadcast_test_send", "broadcast", row.id, { channel: row.channel, to: "self" });
    res.json({ ok: true, channel: row.channel });
  }));

  // ---- Send now / schedule --------------------------------------------------
  // Grant check for the two-person rule. Same shape as the other grant actions
  // (server/routes/admin-user-actions.js): approved by someone else, used once.
  // The grant is read and consumed inside the launch transaction (see launch),
  // so a failed claim rolls the consumption back. The grant binds the content,
  // the segment, the channel and the approved recipient count.
  const bindOf = (row) => hashOf({ ...row.toJSON(), segment: row.segment });
  async function readGrant(req, row, count, t) {
    const approvalId = body(req).approvalId;
    const g = UUID_RE.test(String(approvalId))
      ? await ApprovalRequest.findOne({ where: { id: approvalId, action: "send_broadcast", targetId: row.id, requestedById: req.user.id }, transaction: t })
      : null;
    if (!g) return { status: 404, error: "approval_not_found" };
    if (g.status === "pending") return { status: 409, error: "approval_pending" };
    if (g.status !== "approved") return { status: 409, error: "approval_not_approved" };
    if (!g.decidedAt || Date.now() - new Date(g.decidedAt).getTime() > GRANT_TTL_MS) return { status: 409, error: "approval_expired" };
    const p = JSON.parse(g.payload || "{}");
    if (p.bind !== bindOf(row) || Number(p.count) !== count) return { status: 409, error: "approval_mismatch" };
    if (p.usedAt) return { status: 409, error: "approval_used" };
    return { g, p };
  }
  class Rollback extends Error {
    constructor(code) {
      super(code);
      this.code = code;
    }
  }

  async function launch(req, res, mode) {
    const row = await loadDraft(req, res);
    if (!row) return;
    if (row.status !== "draft") return fail(res, 409, "invalid_state");
    if (row.channel === "email" && !emailAllowed()) return fail(res, 409, "email_channel_disabled");
    let when = new Date();
    if (mode === "schedule") {
      const raw = body(req).scheduledAt;
      when = typeof raw === "string" ? new Date(raw) : null;
      if (!when || Number.isNaN(when.getTime())) return fail(res, 400, "invalid_schedule");
      if (when.getTime() < Date.now() + 60_000 || when.getTime() > Date.now() + 366 * 86400_000) return fail(res, 400, "invalid_schedule");
    }
    const segment = JSON.parse(row.segment || "{}");
    const count = await countSegment(segment);
    if (count < 1) return fail(res, 400, "no_recipients");
    // The admin must have seen the number they are about to send to.
    if (Number(body(req).confirmCount) !== count) return res.status(409).json({ error: "confirm_count_mismatch", count });
    const before = view(row);
    const given = body(req).approvalId;
    const hasGrant = !(given === undefined || given === null || given === "");
    // One lock per UTC day: the day's total, the approval rule, the grant and the
    // claim all happen inside one transaction, so two launches cannot both fit.
    let out;
    try {
      out = await withCapLock(when, async (t) => {
        const used = await usedOnDay(when, row.id, t);
        if (used + count > dailyCap()) return { status: 409, json: { error: "daily_cap_exceeded", cap: dailyCap(), used, count } };
        let approvalId = null;
        if (needsApproval(count, used)) {
          if (!hasGrant) return { request: true };
          const r = await readGrant(req, row, count, t);
          if (r.error) return { status: r.status, json: { error: r.error } };
          const [n] = await ApprovalRequest.update(
            { payload: JSON.stringify({ ...r.p, usedAt: new Date().toISOString() }) },
            { where: { id: r.g.id, payload: r.g.payload }, transaction: t },
          );
          if (!n) return { status: 409, json: { error: "approval_used" } };
          approvalId = r.g.id;
        }
        const [claimed] = await Broadcast.update(
          mode === "schedule"
            ? { status: "scheduled", scheduledAt: when, recipientCount: count, approvalId }
            : { status: "sending", scheduledAt: when, startedAt: when, recipientCount: count, approvalId },
          { where: { id: row.id, status: "draft" }, transaction: t },
        );
        if (!claimed) throw new Rollback("invalid_state"); // also undoes the grant
        return { ok: true, approvalId };
      });
    } catch (e) {
      if (e instanceof Rollback) return fail(res, 409, e.code);
      throw e;
    }
    if (out.request)
      return deps.requestApproval(req, res, {
        action: "send_broadcast",
        targetType: "broadcast",
        targetId: row.id,
        payload: { bind: bindOf(row), count, channel: row.channel, subject: row.subjectEn || row.subjectAr },
      });
    if (!out.ok) return res.status(out.status).json(out.json);
    const approvalId = out.approvalId;
    const after = await Broadcast.findByPk(row.id);
    await audit(req, mode === "schedule" ? "broadcast_schedule" : "broadcast_send", "broadcast", row.id, {
      diff: diff(before, view(after)), confirmCount: count, approvalId, channel: row.channel,
    });
    if (mode === "send") await processBroadcasts({ budgetMs: 8000 });
    res.json(view(await Broadcast.findByPk(row.id)));
  }
  app.post("/api/v1/admin/broadcasts/:id/send", auth, admin, limit, run((req, res) => launch(req, res, "send")));
  app.post("/api/v1/admin/broadcasts/:id/schedule", auth, admin, limit, run((req, res) => launch(req, res, "schedule")));

  app.post("/api/v1/admin/broadcasts/:id/cancel", auth, admin, limit, run(async (req, res) => {
    const row = await loadDraft(req, res);
    if (!row) return;
    const from = row.status;
    if (!["draft", "scheduled", "sending"].includes(from)) return fail(res, 409, "invalid_state");
    const [n] = await Broadcast.update({ status: "canceled", canceledAt: new Date() }, { where: { id: row.id, status: from } });
    if (!n) return fail(res, 409, "state_changed");
    const after = await Broadcast.findByPk(row.id);
    await audit(req, "broadcast_cancel", "broadcast", row.id, { diff: diff({ status: from }, { status: "canceled" }), sent: after.sentCount, recipients: after.recipientCount });
    res.json(view(after));
  }));
}

export default { registerAdminBroadcastRoutes };
