// Admin-only member tags (item 11, migration 0018_member_tags).
//   GET    /api/v1/admin/tags                 list tags with member counts
//   POST   /api/v1/admin/tags                 create {name, color}
//   PATCH  /api/v1/admin/tags/:id             rename and/or recolour
//   DELETE /api/v1/admin/tags/:id             only if unused, or ?confirm=true
//   POST   /api/v1/admin/tags/:id/bulk        add to up to 100 members {userIds}
//   POST   /api/v1/admin/users/:id/tags       add a tag to a member {tagId}
//   DELETE /api/v1/admin/users/:id/tags/:memberId   remove a tag (memberId = the tag id)
// Every route is admin+ (the `admin` guard from server/index.js, which is the
// manage_users permission in server/roles.js) and writes an audit row per
// change. Tags are never read by a member-facing route; the only place they
// are returned is GET /admin/users (server/account.js).
import { TAG_COLORS } from "./db.js";

export const BULK_LIMIT = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const publicTag = (t) => ({ id: t.id, name: t.name, color: t.color });

export function registerTagRoutes(app, deps) {
  const { sequelize, Op, auth, admin, fail, clean, audit, User, Tag, UserTag } = deps;

  const parseName = (v) => clean(v, 40).replace(/\s+/g, " ").trim();
  const keyOf = (name) => name.toLowerCase();

  app.get("/api/v1/admin/tags", auth, admin, async (req, res, next) => {
    try {
      const tags = await Tag.findAll({ order: [["nameKey", "ASC"]] });
      const links = await UserTag.findAll({ attributes: ["TagId"] });
      const counts = new Map();
      for (const l of links) counts.set(l.TagId, (counts.get(l.TagId) || 0) + 1);
      res.json({
        colors: TAG_COLORS,
        items: tags.map((t) => ({ ...publicTag(t), members: counts.get(t.id) || 0 })),
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/tags", auth, admin, async (req, res, next) => {
    try {
      const name = parseName(req.body.name);
      const color = req.body.color === undefined ? "gray" : String(req.body.color);
      if (name.length < 1) return fail(res, 400, "invalid_tag_name");
      if (!TAG_COLORS.includes(color)) return fail(res, 400, "invalid_tag_color");
      if (await Tag.findOne({ where: { nameKey: keyOf(name) } })) return fail(res, 409, "tag_exists");
      let tag;
      try {
        tag = await Tag.create({ name, nameKey: keyOf(name), color, createdById: req.user.id });
      } catch (err) {
        if (err?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "tag_exists");
        throw err;
      }
      await audit(req, "create_tag", "tag", tag.id, tag.name);
      res.status(201).json(publicTag(tag));
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/admin/tags/:id", auth, admin, async (req, res, next) => {
    try {
      const tag = await Tag.findByPk(req.params.id);
      if (!tag) return fail(res, 404, "not_found");
      const patch = {};
      if (req.body.name !== undefined) {
        const name = parseName(req.body.name);
        if (name.length < 1) return fail(res, 400, "invalid_tag_name");
        const clash = await Tag.findOne({ where: { nameKey: keyOf(name), id: { [Op.ne]: tag.id } } });
        if (clash) return fail(res, 409, "tag_exists");
        patch.name = name;
        patch.nameKey = keyOf(name);
      }
      if (req.body.color !== undefined) {
        if (!TAG_COLORS.includes(String(req.body.color))) return fail(res, 400, "invalid_tag_color");
        patch.color = String(req.body.color);
      }
      if (!Object.keys(patch).length) return fail(res, 400, "nothing_to_update");
      const was = tag.name;
      try {
        await tag.update(patch);
      } catch (err) {
        if (err?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "tag_exists");
        throw err;
      }
      await audit(req, "update_tag", "tag", tag.id, `${was} -> ${tag.name} (${tag.color})`);
      res.json(publicTag(tag));
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/admin/tags/:id", auth, admin, async (req, res, next) => {
    try {
      const tag = await Tag.findByPk(req.params.id);
      if (!tag) return fail(res, 404, "not_found");
      const used = await UserTag.count({ where: { TagId: tag.id } });
      const confirm = req.query.confirm === "true" || req.body?.confirm === true;
      if (used > 0 && !confirm) return res.status(409).json({ error: "tag_in_use", members: used });
      await sequelize.transaction(async (transaction) => {
        await UserTag.destroy({ where: { TagId: tag.id }, transaction });
        await tag.destroy({ transaction });
      });
      await audit(req, "delete_tag", "tag", tag.id, `${tag.name} members:${used}`);
      res.json({ ok: true, removedFrom: used });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/users/:id/tags", auth, admin, async (req, res, next) => {
    try {
      const tagId = String(req.body.tagId || "");
      if (!UUID_RE.test(tagId)) return fail(res, 400, "invalid_tag");
      const [user, tag] = await Promise.all([User.findByPk(req.params.id, { attributes: ["id"] }), Tag.findByPk(tagId)]);
      if (!user || !tag) return fail(res, 404, "not_found");
      const [, created] = await UserTag.findOrCreate({ where: { UserId: user.id, TagId: tag.id } });
      if (created) await audit(req, "add_member_tag", "user", user.id, tag.name);
      res.status(created ? 201 : 200).json({ ok: true, added: created });
    } catch (e) {
      if (e?.name === "SequelizeUniqueConstraintError") return res.json({ ok: true, added: false });
      next(e);
    }
  });

  app.delete("/api/v1/admin/users/:id/tags/:memberId", auth, admin, async (req, res, next) => {
    try {
      const tag = await Tag.findByPk(req.params.memberId);
      if (!tag) return fail(res, 404, "not_found");
      const removed = await UserTag.destroy({ where: { UserId: req.params.id, TagId: tag.id } });
      if (removed) await audit(req, "remove_member_tag", "user", req.params.id, tag.name);
      res.json({ ok: true, removed: removed > 0 });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/tags/:id/bulk", auth, admin, async (req, res, next) => {
    try {
      const tag = await Tag.findByPk(req.params.id);
      if (!tag) return fail(res, 404, "not_found");
      const raw = req.body.userIds;
      if (!Array.isArray(raw) || raw.length < 1) return fail(res, 400, "invalid_user_ids");
      const ids = [...new Set(raw.map(String))];
      if (ids.length > BULK_LIMIT) return res.status(400).json({ error: "bulk_limit", max: BULK_LIMIT });
      if (!ids.every((i) => UUID_RE.test(i))) return fail(res, 400, "invalid_user_ids");
      const users = await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ["id"] });
      const existing = await UserTag.findAll({
        where: { TagId: tag.id, UserId: { [Op.in]: users.map((u) => u.id) } },
        attributes: ["UserId"],
      });
      const has = new Set(existing.map((r) => r.UserId));
      const todo = users.map((u) => u.id).filter((id) => !has.has(id));
      if (todo.length) await UserTag.bulkCreate(todo.map((UserId) => ({ UserId, TagId: tag.id })));
      await audit(req, "bulk_add_member_tag", "tag", tag.id, `${tag.name} added:${todo.length} requested:${ids.length}`);
      res.json({ ok: true, added: todo.length, alreadyTagged: has.size, notFound: ids.length - users.length });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerTagRoutes };
