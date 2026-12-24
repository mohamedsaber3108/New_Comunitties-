// Public status page and its incidents (spec section 6 item 5). Migration 0027.
//   GET   /api/v1/status                 public: current status + last 10 incidents. Never internals.
//   GET   /api/v1/admin/incidents        admin+: every incident, newest first
//   POST  /api/v1/admin/incidents        admin+: post an incident
//   PATCH /api/v1/admin/incidents/:id    admin+: update text or status (resolved sets the end time)
// Admin writes are audited with before and after values, IP and request id.
import { INCIDENT_IMPACTS, INCIDENT_STATUSES, Incident, sequelize } from "../db.js";

// What the public sees of one incident: text and times only.
const view = (i) => ({
  id: i.id,
  titleAr: i.titleAr,
  titleEn: i.titleEn,
  bodyAr: i.bodyAr,
  bodyEn: i.bodyEn,
  status: i.status,
  impact: i.impact,
  startedAt: i.startedAt,
  resolvedAt: i.resolvedAt,
});

// The overall status: a database that does not answer is an outage; otherwise
// the worst open incident decides (critical = outage, minor or major = degraded).
export function overallStatus(dbOk, open) {
  if (!dbOk || open.some((i) => i.impact === "critical")) return "outage";
  return open.length ? "degraded" : "operational";
}

export function validateIncident(body, { partial = false } = {}) {
  const out = {};
  const text = (k, max, min = 0) => {
    if (body[k] === undefined) return !partial && min > 0 ? k : null;
    if (typeof body[k] !== "string") return k;
    const v = body[k].replace(/\r\n/g, "\n").trim();
    if (v.length < min || v.length > max) return k;
    out[k] = v;
    return null;
  };
  for (const [k, max, min] of [["titleAr", 160, 3], ["titleEn", 160, 3], ["bodyAr", 2000, 0], ["bodyEn", 2000, 0]]) {
    const bad = text(k, max, min);
    if (bad) return { ok: false, field: bad };
  }
  if (body.status !== undefined) {
    if (!INCIDENT_STATUSES.includes(body.status)) return { ok: false, field: "status" };
    out.status = body.status;
  }
  if (body.impact !== undefined) {
    if (!INCIDENT_IMPACTS.includes(body.impact)) return { ok: false, field: "impact" };
    out.impact = body.impact;
  }
  return { ok: true, values: out };
}

export function registerStatusPageRoutes(app, { auth, admin, fail, audit }) {
  app.get("/api/v1/status", async (req, res) => {
    res.set("Cache-Control", "public, max-age=15");
    let dbOk = true;
    try {
      await sequelize.authenticate();
    } catch {
      dbOk = false;
    }
    let recent = [];
    if (dbOk) {
      try {
        recent = await Incident.findAll({ order: [["startedAt", "DESC"]], limit: 10 });
      } catch {
        recent = [];
      }
    }
    const open = recent.filter((i) => i.status !== "resolved");
    // An open incident older than the newest ten still counts.
    const older = dbOk ? await Incident.findAll({ where: { status: ["investigating", "identified", "monitoring"] }, limit: 20 }).catch(() => []) : [];
    const openAll = [...new Map([...open, ...older].map((i) => [i.id, i])).values()];
    const status = overallStatus(dbOk, openAll);
    res.json({
      status,
      checkedAt: new Date().toISOString(),
      components: [
        { key: "website", status: "operational" },
        { key: "database", status: dbOk ? "operational" : "outage" },
      ],
      open: openAll.map(view),
      incidents: recent.map(view),
    });
  });

  app.get("/api/v1/admin/incidents", auth, admin, async (req, res, next) => {
    try {
      const rows = await Incident.findAll({ order: [["startedAt", "DESC"]], limit: 100 });
      res.json({ items: rows.map(view), statuses: INCIDENT_STATUSES, impacts: INCIDENT_IMPACTS });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/incidents", auth, admin, async (req, res, next) => {
    try {
      const r = validateIncident(req.body || {});
      if (!r.ok) return res.status(400).json({ error: "invalid_incident", field: r.field });
      const values = { status: "investigating", impact: "minor", ...r.values, createdById: req.user.id, startedAt: new Date() };
      if (values.status === "resolved") values.resolvedAt = new Date();
      let item;
      await sequelize.transaction(async (t) => {
        item = await Incident.create(values, { transaction: t });
        await audit(req, "create_incident", "incident", item.id, { diff: { created: { from: null, to: view(item) } } }, t);
      });
      res.status(201).json({ item: view(item) });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/admin/incidents/:id", auth, admin, async (req, res, next) => {
    try {
      const item = await Incident.findByPk(String(req.params.id));
      if (!item) return fail(res, 404, "not_found");
      const r = validateIncident(req.body || {}, { partial: true });
      if (!r.ok) return res.status(400).json({ error: "invalid_incident", field: r.field });
      const before = view(item);
      const values = { ...r.values };
      if (values.status === "resolved" && item.status !== "resolved") values.resolvedAt = new Date();
      if (values.status && values.status !== "resolved") values.resolvedAt = null;
      await sequelize.transaction(async (t) => {
        await item.update(values, { transaction: t });
        await audit(req, "update_incident", "incident", item.id, { diff: { incident: { from: before, to: view(item) } } }, t);
      });
      res.json({ item: view(item) });
    } catch (e) {
      next(e);
    }
  });
}
