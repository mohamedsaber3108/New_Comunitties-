// Hub landing content (COM-ADM-11, matrix ADM-14): the programs, rooms and
// partners text on the public pages, with draft, preview, publish and rollback.
//   GET  /api/v1/hub-content                    public  the published version, or the built-in text
//   GET  /api/v1/admin/hub-content              admin+  published, draft, built-in and version list
//   GET  /api/v1/admin/hub-content/preview      admin+  the draft only (404 when there is none)
//   POST /api/v1/admin/hub-content/draft        admin+  save the draft
//   POST /api/v1/admin/hub-content/publish      admin+  publish the draft (archives the old one)
//   POST /api/v1/admin/hub-content/rollback     admin+  publish a copy of an older version
// Staff rules come from the `admin` guard (role, and two-factor when the
// deployment requires it), the same as every other staff write.
// Stale edits: `version` is one number for the table that goes up on every
// write. A write must send the `baseVersion` it loaded; any other value is a
// 409, so two admins cannot overwrite each other. Text only: no HTML, no
// images; the page renders it as React text.
import { programs, rooms, partners } from "../src/hub-content.js";
import { track } from "./events.js";

const BUILTIN = { programs, rooms, partners };
const PERSONAS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];
const MAX_ITEMS = 12;
const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// No angle brackets (no HTML) and no control characters.
// eslint-disable-next-line no-control-regex
const BAD_TEXT = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

// key -> rule. A string rule is a max length; an array is an allowed list.
const SHAPE = {
  programs: { id: "id", persona: PERSONAS, titleAr: 120, titleEn: 120, lengthAr: 80, lengthEn: 80, summaryAr: 400, summaryEn: 400, status: ["open", "upcoming"] },
  rooms: { id: "id", persona: PERSONAS, titleAr: 120, titleEn: 120, formatAr: 80, formatEn: 80, summaryAr: 400, summaryEn: 400 },
  partners: { id: "id", titleAr: 120, titleEn: 120, summaryAr: 400, summaryEn: 400 },
};

// Checks the whole shape against the allow-list. Returns { data } (trimmed,
// keys in a fixed order) or { fields } naming each bad path. Unknown keys and
// unknown sections are errors, never dropped silently.
// Direction and invisible marks that can reorder or hide text. They are
// removed before the checks. ZWNJ and ZWJ (U+200C, U+200D) stay: Arabic and
// Persian words need them.
// eslint-disable-next-line no-misleading-character-class
const INVISIBLE = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

// Reasons are short codes: invalid, unknown, empty, too_long, forbidden_chars,
// duplicate, count. `reasons` maps each bad path to its code.
export function validateHubContent(input) {
  const fields = [];
  const reasons = Object.create(null);
  const bad = (p, why = "invalid") => {
    if (fields.length < 30 && !Object.hasOwn(reasons, p)) {
      fields.push(p);
      reasons[p] = why;
    }
  };
  const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (!plain(input)) return { fields: ["data"], reasons: { data: "invalid" } };
  for (const k of Object.keys(input)) if (!Object.hasOwn(SHAPE, k)) bad(k, "unknown");
  const data = {};
  for (const [section, rules] of Object.entries(SHAPE)) {
    const list = Object.hasOwn(input, section) ? input[section] : undefined;
    if (!Array.isArray(list) || list.length < 1 || list.length > MAX_ITEMS) {
      bad(section, "count");
      continue;
    }
    const ids = new Set();
    data[section] = list.map((item, i) => {
      const path = `${section}.${i}`;
      if (!plain(item)) {
        bad(path);
        return null;
      }
      for (const k of Object.keys(item)) if (!Object.hasOwn(rules, k)) bad(`${path}.${k}`, "unknown");
      const out = {};
      for (const [key, rule] of Object.entries(rules)) {
        const raw = Object.hasOwn(item, key) && typeof item[key] === "string" ? item[key] : "";
        const v = Array.isArray(rule) || rule === "id" ? raw.trim() : raw.replace(INVISIBLE, "").trim();
        if (rule === "id") {
          if (!ID_RE.test(v)) bad(`${path}.${key}`);
        } else if (Array.isArray(rule)) {
          if (!rule.includes(v)) bad(`${path}.${key}`);
        } else if (!v.length) bad(`${path}.${key}`, "empty");
        else if (Array.from(v).length > rule) bad(`${path}.${key}`, "too_long");
        else if (BAD_TEXT.test(v)) bad(`${path}.${key}`, "forbidden_chars");
        out[key] = v;
      }
      if (ids.has(out.id)) bad(`${path}.id`, "duplicate");
      ids.add(out.id);
      return out;
    });
  }
  return fields.length ? { fields, reasons } : { data };
}

export function registerHubContentRoutes(app, deps) {
  const { sequelize, Op, auth, admin, fail, clean, audit, User, HubContentVersion } = deps;

  const parse = (row) => JSON.parse(row.data);
  const latestVersion = async (transaction) => (await HubContentVersion.max("version", { transaction })) || 0;
  const view = (row, withData) =>
    row && {
      id: row.id,
      status: row.status,
      version: row.version,
      note: row.note,
      createdById: row.createdById,
      publishedById: row.publishedById,
      publishedAt: row.publishedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      ...(withData ? { data: parse(row) } : {}),
    };
  // A stale or racing write: a different `baseVersion`, or the unique version
  // number taken by another writer a moment earlier.
  class Stale extends Error {}
  // SQLITE_BUSY is a parallel writer holding the file lock: also a 409.
  const isStale = (e) =>
    e instanceof Stale || e?.name === "SequelizeUniqueConstraintError" || e?.original?.code === "SQLITE_BUSY" || e?.parent?.code === "SQLITE_BUSY";
  // Compare-and-set on one existing row: the write only lands when the row
  // still has the version we read. Zero rows changed means another writer won.
  const swap = async (row, values, extraWhere, transaction) => {
    const [n] = await HubContentVersion.update(values, { where: { id: row.id, version: row.version, ...extraWhere }, transaction });
    if (n !== 1) throw new Stale();
    await row.reload({ transaction });
  };
  const baseOf = (body) => (Number.isInteger(body?.baseVersion) && body.baseVersion >= 0 ? body.baseVersion : null);

  // Runs `work(transaction, next)` where next is the new version number, after
  // checking the caller's baseVersion against the current one.
  async function write(req, res, work) {
    const base = baseOf(req.body);
    if (base === null) return fail(res, 400, "invalid_base_version");
    try {
      const out = await sequelize.transaction(async (transaction) => {
        // PostgreSQL (READ COMMITTED) takes a fresh snapshot per statement, so
        // a writer could read the version before another commits and then read
        // that writer's new row. One transaction-scoped lock makes the writers
        // take turns; the later one sees the new version and gets a 409. The
        // lock frees at commit or rollback. SQLite already serialises writes.
        if (sequelize.getDialect() === "postgres") await sequelize.query("SELECT pg_advisory_xact_lock(5501101)", { transaction });
        const latest = await latestVersion(transaction);
        if (latest !== base) throw new Stale();
        return work(transaction, latest + 1);
      });
      if (out?.status) return res.status(out.status).json(out.body);
      return res.json(out);
    } catch (e) {
      if (isStale(e)) return res.status(409).json({ error: "stale_version", latestVersion: await latestVersion() });
      throw e;
    }
  }
  const bail = (status, error, extra = {}) => ({ status, body: { error, ...extra } });

  app.get("/api/v1/hub-content", async (req, res, next) => {
    try {
      const row = await HubContentVersion.findOne({ where: { status: "published" }, order: [["version", "DESC"]] });
      res.set("Cache-Control", "no-cache");
      // Nothing published yet: the built-in text, which is what the site showed before.
      res.json(row ? { source: "published", version: row.version, ...parse(row) } : { source: "builtin", version: 0, ...BUILTIN });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/admin/hub-content", auth, admin, async (req, res, next) => {
    try {
      const rows = await HubContentVersion.findAll({ order: [["version", "DESC"]], limit: 50 });
      const ids = [...new Set(rows.flatMap((r) => [r.createdById, r.publishedById]).filter(Boolean))];
      const users = ids.length ? await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ["id", "name"] }) : [];
      const names = new Map(users.map((u) => [u.id, u.name]));
      const items = rows.map((r) => ({ ...view(r, false), createdByName: names.get(r.createdById) || null, publishedByName: names.get(r.publishedById) || null }));
      // Looked up on their own: the published row can be older than the 50 listed.
      const [published, draft] = await Promise.all(["published", "draft"].map((status) => HubContentVersion.findOne({ where: { status } })));
      res.json({
        latestVersion: await latestVersion(),
        builtin: BUILTIN,
        published: view(published, true) || null,
        draft: view(draft, true) || null,
        items,
      });
    } catch (e) {
      next(e);
    }
  });

  // Staff only, and never cached: the draft is not public.
  app.get("/api/v1/admin/hub-content/preview", auth, admin, async (req, res, next) => {
    try {
      const row = await HubContentVersion.findOne({ where: { status: "draft" } });
      if (!row) return fail(res, 404, "no_draft");
      res.set("Cache-Control", "no-store");
      res.json({ source: "draft", version: row.version, ...parse(row) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/hub-content/draft", auth, admin, async (req, res, next) => {
    try {
      const checked = validateHubContent(req.body?.data);
      if (checked.fields) return res.status(400).json({ error: "invalid_hub_content", fields: checked.fields, reasons: checked.reasons });
      const note = clean(req.body?.note, 200);
      await write(req, res, async (transaction, next) => {
        const text = JSON.stringify(checked.data);
        let row = await HubContentVersion.findOne({ where: { status: "draft" }, transaction });
        if (row) await swap(row, { data: text, version: next, note, createdById: req.user.id }, { status: "draft" }, transaction);
        else row = await HubContentVersion.create({ status: "draft", version: next, data: text, createdById: req.user.id, note }, { transaction });
        await audit(req, "hub_content_save_draft", "hub_content", row.id, `v${next}: ${note}`.slice(0, 240), transaction);
        return { item: view(row, true), latestVersion: next };
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/hub-content/publish", auth, admin, async (req, res, next) => {
    try {
      const note = clean(req.body?.note, 200);
      let published = null;
      await write(req, res, async (transaction, next) => {
        const draft = await HubContentVersion.findOne({ where: { status: "draft" }, transaction });
        if (!draft) return bail(404, "no_draft");
        published = next;
        await HubContentVersion.update({ status: "archived" }, { where: { status: "published" }, transaction });
        await swap(draft, { status: "published", version: next, publishedById: req.user.id, publishedAt: new Date(), note: note || draft.note }, { status: "draft" }, transaction);
        await audit(req, "hub_content_publish", "hub_content", draft.id, `v${next}: ${note || draft.note}`.slice(0, 240), transaction);
        return { item: view(draft, true), latestVersion: next };
      });
      if (published && res.statusCode === 200) track("hub_content_publish", req.user, { version: published });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/hub-content/rollback", auth, admin, async (req, res, next) => {
    try {
      const target = String(req.body?.versionId || "");
      if (!UUID_RE.test(target)) return fail(res, 400, "invalid_version");
      const note = clean(req.body?.note, 200);
      await write(req, res, async (transaction, next) => {
        const old = await HubContentVersion.findByPk(target, { transaction });
        if (!old || old.status === "draft") return bail(404, "not_found");
        if (old.status === "published") return bail(400, "already_published");
        // A copy is published, so the old row stays as history.
        await HubContentVersion.update({ status: "archived" }, { where: { status: "published" }, transaction });
        const copy = await HubContentVersion.create(
          {
            status: "published",
            version: next,
            data: old.data,
            createdById: req.user.id,
            publishedById: req.user.id,
            publishedAt: new Date(),
            note: `Rollback to v${old.version}${note ? `: ${note}` : ""}`.slice(0, 240),
          },
          { transaction },
        );
        await audit(req, "hub_content_rollback", "hub_content", copy.id, `v${next} from v${old.version}: ${note}`.slice(0, 240), transaction);
        return { item: view(copy, true), latestVersion: next };
      });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerHubContentRoutes, validateHubContent };
