// Moderator queue, bulk actions and saved replies (item 9).
//   POST   /api/v1/admin/reports/batch      moderator+  resolve or dismiss up to 25 reports
//   GET    /api/v1/admin/saved-replies      moderator+  list
//   POST   /api/v1/admin/saved-replies      moderator+  create (max 50 in total)
//   PATCH  /api/v1/admin/saved-replies/:id  creator, or admin+
//   DELETE /api/v1/admin/saved-replies/:id  creator, or admin+
// Batch rules:
//   - Only "resolved" and "dismissed" are accepted. Destructive actions (hide
//     or remove content, suspend) are NOT offered in bulk: they stay one by
//     one, where each already has its own checks (SEC-04 step-up is for them
//     once a bulk form exists; none does).
//   - Every id is checked on its own: it must exist, still be open, and not be
//     a held new-member post (those need the publish decision one by one).
//   - Each item is saved with its own audit row in one transaction, so an
//     item either has both or neither. A failed item never stops the others.
//   - The answer is always a result list, one entry per id, in request order.
// An optional `reply` (a saved reply's text) goes to the reporter as a
// notification after the item is saved.
export const BATCH_MAX = 25;
export const REPLY_MAX = 240;
export const SAVED_REPLY_LIMIT = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEW_MEMBER_REVIEW = "new_member_review";

export function registerReportBulkRoutes(app, deps) {
  const { sequelize, auth, moderator, fail, clean, audit, notify, hasRole, denyStaff, Report, SavedReply } = deps;

  // Per-item permission, checked on the server for every id.
  const canReview = (user) => hasRole(user, "moderator");

  async function sendReply(report, reply) {
    if (reply && report.UserId) await notify(report.UserId, "report_reply", reply, "/notifications");
  }

  app.post("/api/v1/admin/reports/batch", auth, moderator, async (req, res, next) => {
    try {
      const { ids, status } = req.body;
      if (!["resolved", "dismissed"].includes(status)) return fail(res, 400, "invalid_status");
      if (!Array.isArray(ids) || ids.length === 0) return fail(res, 400, "invalid_ids");
      if (ids.length > BATCH_MAX) return fail(res, 400, "batch_too_large");
      if (ids.some((x) => typeof x !== "string" || !UUID_RE.test(x))) return fail(res, 400, "invalid_ids");
      if (new Set(ids).size !== ids.length) return fail(res, 400, "duplicate_ids");
      const reply = clean(req.body.reply, REPLY_MAX);
      const results = [];
      for (const id of ids) {
        try {
          if (!canReview(req.user)) {
            results.push({ id, ok: false, error: "forbidden" });
            continue;
          }
          const r = await Report.findByPk(id);
          if (!r) {
            results.push({ id, ok: false, error: "not_found" });
            continue;
          }
          if (r.reason === NEW_MEMBER_REVIEW) {
            results.push({ id, ok: false, error: "needs_individual_review" });
            continue;
          }
          const changed = await sequelize.transaction(async (t) => {
            const [n] = await Report.update({ status }, { where: { id, status: "open" }, transaction: t });
            if (!n) return false;
            await audit(req, "review_report", "report", id, `bulk:${status}`, t);
            return true;
          });
          if (!changed) {
            results.push({ id, ok: false, error: "already_closed" });
            continue;
          }
          await sendReply(r, reply);
          results.push({ id, ok: true });
        } catch {
          // One bad item never stops the rest; the cause is not echoed.
          results.push({ id, ok: false, error: "failed" });
        }
      }
      const okCount = results.filter((x) => x.ok).length;
      res.json({ results, okCount, failedCount: results.length - okCount });
    } catch (e) {
      next(e);
    }
  });

  const view = (s) => ({ id: s.id, title: s.title, body: s.body, createdById: s.createdById });
  function fields(req) {
    const title = clean(req.body.title, 80);
    const body = clean(req.body.body, REPLY_MAX);
    return title.length >= 2 && body.length >= 2 ? { title, body } : null;
  }
  const mayEdit = (user, s) => s.createdById === user.id || hasRole(user, "admin");

  app.get("/api/v1/admin/saved-replies", auth, moderator, async (req, res, next) => {
    try {
      const rows = await SavedReply.findAll({ order: [["title", "ASC"]], limit: SAVED_REPLY_LIMIT });
      res.json({ items: rows.map(view) });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/v1/admin/saved-replies", auth, moderator, async (req, res, next) => {
    try {
      const f = fields(req);
      if (!f) return fail(res, 400, "invalid_saved_reply");
      if ((await SavedReply.count()) >= SAVED_REPLY_LIMIT) return fail(res, 409, "saved_reply_limit");
      const s = await SavedReply.create({ ...f, createdById: req.user.id });
      await audit(req, "create_saved_reply", "saved_reply", s.id);
      res.status(201).json({ item: view(s) });
    } catch (e) {
      next(e);
    }
  });
  app.patch("/api/v1/admin/saved-replies/:id", auth, moderator, async (req, res, next) => {
    try {
      const s = await SavedReply.findByPk(req.params.id);
      if (!s) return fail(res, 404, "not_found");
      if (!mayEdit(req.user, s)) return denyStaff(req, res, "saved_reply_owner_required", "admin");
      const f = fields(req);
      if (!f) return fail(res, 400, "invalid_saved_reply");
      await s.update(f);
      await audit(req, "update_saved_reply", "saved_reply", s.id);
      res.json({ item: view(s) });
    } catch (e) {
      next(e);
    }
  });
  app.delete("/api/v1/admin/saved-replies/:id", auth, moderator, async (req, res, next) => {
    try {
      const s = await SavedReply.findByPk(req.params.id);
      if (!s) return fail(res, 404, "not_found");
      if (!mayEdit(req.user, s)) return denyStaff(req, res, "saved_reply_owner_required", "admin");
      await s.destroy();
      await audit(req, "delete_saved_reply", "saved_reply", s.id);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerReportBulkRoutes };
