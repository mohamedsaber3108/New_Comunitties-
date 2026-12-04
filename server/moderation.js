// Moderation (COM-ADM-06, plan A-04; matrix ADM-06): mutes, community bans,
// member notices with the reason, and appeals.
//   POST /api/v1/admin/moderation                 moderator+  mute or ban a member
//   GET  /api/v1/admin/moderation                 moderator+  ?active=true, keyset paged
//   POST /api/v1/admin/moderation/:id/lift        moderator+  lift early (note required)
//   GET  /api/v1/admin/appeals                    moderator+  ?status=pending|upheld|lifted
//   POST /api/v1/admin/appeals/:id/decide         moderator+  uphold or lift; not by the one who acted
//   GET  /api/v1/me/moderation                    signed-in   my active actions + appeal state
//   POST /api/v1/me/moderation/:id/appeal         signed-in   one appeal per action
// Every :id here is UUID-checked by app.param("id") in server/index.js (a
// malformed id is a 404 before any handler runs, on every dialect).
// Rules: never on yourself; a moderator acts on members only, an admin on
// members and moderators, a super_admin on anyone but super_admins. A
// platform-wide ban is the existing account suspension (Users tab), not here.
// Enforcement (restriction()) is called by the post, comment, message and
// join routes in server/index.js.

import { publish } from "./realtime.js";
import { logger } from "./logger.js";
import { track } from "./events.js";

const RANK = { member: 0, moderator: 1, admin: 2, super_admin: 3 };

// Notification.text is STRING(240); a long reason is cut there (the full
// reason stays on the action and in GET /me/moderation).
const fit = (s) => (s.length > 240 ? Array.from(s.slice(0, 239)).slice(0, -1).join("") + "…" : s);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The active restriction that blocks this action, or null.
//   kinds: which kinds block it (["mute","ban"] for posting, ["ban"] for joining)
//   communityId: the community of the action, or null for messages
export async function restriction(ModerationAction, Op, userId, { kinds, communityId = null }) {
  const now = new Date();
  const scopes = [{ scope: "platform" }];
  if (communityId) scopes.push({ scope: "community", CommunityId: communityId });
  const rows = await ModerationAction.findAll({
    where: {
      UserId: userId,
      kind: { [Op.in]: kinds },
      liftedAt: null,
      [Op.and]: [{ [Op.or]: scopes }, { [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gt]: now } }] }],
    },
  });
  // The one that ends last (no end = longest). Picked here, not with ORDER BY:
  // PostgreSQL and SQLite sort NULL to opposite ends.
  const end = (a) => (a.endsAt ? new Date(a.endsAt).getTime() : Infinity);
  return rows.reduce((best, a) => (!best || end(a) > end(best) ? a : best), null);
}

// The 403 body a blocked member gets: kind, until, reason and where to appeal.
export const restrictedBody = (a) => ({
  error: a.kind === "ban" ? "banned_from_community" : "muted",
  until: a.endsAt,
  reason: a.reason,
  appeal: "/settings?tab=moderation",
  actionId: a.id,
});

export function registerModerationRoutes(app, deps) {
  const { sequelize, Op, auth, moderator, fail, clean, audit, Notification, NotificationPreference, enqueueEmail, denyStaff, keysetPage, User, Community, ModerationAction, ModerationAppeal } = deps;

  // A moderation notice is written in the same transaction as the action and
  // its audit row, so the three land together or not at all. It is a safety
  // notice: it is always written in-app, whatever the member chose for other
  // kinds. The live push goes out only after the commit.
  const NOTICE_HREF = "/settings?tab=moderation";
  async function noticeRow(UserId, text, transaction) {
    return Notification.create({ UserId, kind: "moderation", text: fit(text), href: NOTICE_HREF }, { transaction });
  }
  // After the commit: the live push, and the email exactly as notify() sends
  // it (member chose email with digest off, account active). Neither can fail
  // the request: the action, audit row and notice are already saved.
  async function pushNotice(n) {
    if (!n) return;
    try {
      publish(n.UserId, "notification", { id: n.id, kind: n.kind, text: n.text, href: n.href, createdAt: n.createdAt });
      const prefs = await NotificationPreference.findOne({ where: { UserId: n.UserId } });
      if (prefs?.email && prefs.digest === "off") {
        const member = await User.findByPk(n.UserId, { attributes: ["email", "name", "isDeleted", "status"] });
        if (member && !member.isDeleted && member.status === "active")
          await enqueueEmail(member.email, "notification", { name: member.name, text: n.text, href: n.href });
      }
    } catch (err) {
      // The saved rows stand; log it like notify() does.
      logger.warn("moderation.notice_push_failed", { UserId: n.UserId, error: String(err) });
    }
  }

  const view = (a) => ({
    id: a.id,
    kind: a.kind,
    scope: a.scope,
    community: a.Community ? { slug: a.Community.slug, nameEn: a.Community.nameEn, nameAr: a.Community.nameAr } : null,
    reason: a.reason,
    endsAt: a.endsAt,
    createdAt: a.createdAt,
    createdById: a.createdById,
    liftedAt: a.liftedAt,
    liftNote: a.liftNote,
    active: !a.liftedAt && (!a.endsAt || new Date(a.endsAt) > new Date()),
    member: a.User ? { id: a.User.id, name: a.User.name, username: a.User.username } : undefined,
    appeal: a.ModerationAppeal
      ? { id: a.ModerationAppeal.id, status: a.ModerationAppeal.status, message: a.ModerationAppeal.message, decisionNote: a.ModerationAppeal.decisionNote }
      : null,
  });

  app.post("/api/v1/admin/moderation", auth, moderator, async (req, res, next) => {
    try {
      // The member is named by userId or, from the admin screen, by username.
      // A non-UUID id would be a 500 on PostgreSQL (uuid column), not a 404.
      let target = null;
      if (req.body.userId !== undefined) {
        if (!UUID_RE.test(String(req.body.userId))) return fail(res, 404, "not_found");
        target = await User.findByPk(String(req.body.userId));
      } else {
        const username = clean(req.body.username, 50).replace(/^@/, "");
        if (!username) return fail(res, 404, "not_found");
        target = await User.findOne({ where: { username } });
      }
      if (!target || target.isDeleted) return fail(res, 404, "not_found");
      if (target.id === req.user.id) return fail(res, 400, "cannot_moderate_self");
      // A moderator acts on members only; an admin also on moderators; no one
      // below super_admin on an admin; nobody on a super_admin here.
      const mine = RANK[req.user.role] ?? 0, theirs = RANK[target.role] ?? 0;
      if (theirs >= mine || target.role === "super_admin") return denyStaff(req, res, "moderation_rank_required", "higher_role");
      const kind = req.body.kind;
      const scope = req.body.scope;
      if (!["mute", "ban"].includes(kind) || !["platform", "community"].includes(scope)) return fail(res, 400, "invalid_action");
      if (kind === "ban" && scope === "platform") return fail(res, 400, "use_account_suspension");
      let community = null;
      if (scope === "community") {
        community = await Community.findOne({ where: { slug: clean(req.body.community, 64) } });
        if (!community) return fail(res, 400, "invalid_community");
      }
      const reason = clean(req.body.reason, 500);
      if (reason.length < 10) return fail(res, 400, "reason_required");
      const days = req.body.days === null || req.body.days === undefined ? (kind === "mute" ? 7 : null) : Number(req.body.days);
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) return fail(res, 400, "invalid_days");
      const endsAt = days === null ? null : new Date(Date.now() + days * 86400_000);
      const where = community ? ` (${community.nameEn})` : "";
      const text = `${kind === "ban" ? "You were banned" : "You were muted"}${where}${endsAt ? ` until ${endsAt.toISOString().slice(0, 10)}` : ""}. You can appeal in Settings. Reason: ${reason}`;
      // Action, audit row and notice: one transaction.
      const [a, n] = await sequelize.transaction(async (transaction) => {
        const row = await ModerationAction.create(
          { UserId: target.id, kind, scope, CommunityId: community?.id || null, reason, endsAt, createdById: req.user.id },
          { transaction },
        );
        // The audit row carries the reason too, so the log reads on its own.
        await audit(req, `moderation_${kind}`, "user", target.id, `${scope}${community ? ":" + community.slug : ""} until:${endsAt ? endsAt.toISOString() : "no end"} reason:${reason}`, transaction);
        return [row, await noticeRow(target.id, text, transaction)];
      });
      await pushNotice(n);
      res.status(201).json({ item: view(a) });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/admin/moderation", auth, moderator, async (req, res, next) => {
    try {
      const where = {};
      if (req.query.active === "true") {
        where.liftedAt = null;
        where[Op.or] = [{ endsAt: null }, { endsAt: { [Op.gt]: new Date() } }];
      }
      const page = await keysetPage(ModerationAction, where, req, {
        include: [
          { model: User, attributes: ["id", "name", "username"] },
          { model: Community, attributes: ["slug", "nameEn", "nameAr"] },
          { model: ModerationAppeal },
        ],
      });
      if (!page) return fail(res, 400, "invalid_cursor");
      res.json({ items: page.items.map(view), hasMore: page.hasMore, nextCursor: page.nextCursor });
    } catch (e) {
      next(e);
    }
  });

  // Lifting or judging an action needs the rank to place it on that member,
  // and no less rank than the one who placed it (now): a moderator cannot
  // undo an admin action.
  async function mayUndo(req, a) {
    const [t, actor] = await Promise.all([
      User.findByPk(a.UserId, { attributes: ["id", "role"] }),
      User.findByPk(a.createdById, { attributes: ["id", "role"] }),
    ]);
    const mine = RANK[req.user.role] ?? 0;
    if (!t || t.id === req.user.id || t.role === "super_admin" || (RANK[t.role] ?? 0) >= mine) return false;
    // Actor row gone (should not happen: purge keeps the row): admins only.
    if (!actor) return mine >= RANK.admin;
    return (RANK[actor.role] ?? 0) <= mine;
  }

  // Guarded on liftedAt so two lifts at once cannot both win. Returns rows changed.
  async function liftRow(req, a, note, transaction) {
    const [n] = await ModerationAction.update(
      { liftedAt: new Date(), liftedById: req.user.id, liftNote: note },
      { where: { id: a.id, liftedAt: null }, transaction },
    );
    return n;
  }
  // The lift audit row and notice, inside the caller transaction.
  async function liftRecords(req, a, note, transaction) {
    await audit(req, "moderation_lift", "user", a.UserId, `${a.kind}:${a.id} note:${note}`, transaction);
    return noticeRow(a.UserId, `Your ${a.kind} was lifted. ${note}`, transaction);
  }

  app.post("/api/v1/admin/moderation/:id/lift", auth, moderator, async (req, res, next) => {
    try {
      const a = await ModerationAction.findByPk(req.params.id);
      if (!a) return fail(res, 404, "not_found");
      if (a.liftedAt) return fail(res, 409, "already_lifted");
      if (!(await mayUndo(req, a))) return denyStaff(req, res, "moderation_rank_required", "higher_role");
      const note = clean(req.body.note, 500);
      if (note.length < 5) return fail(res, 400, "note_required");
      // Lift, audit row and notice: one transaction.
      const n = await sequelize.transaction(async (transaction) => {
        if (!(await liftRow(req, a, note, transaction))) return null;
        return liftRecords(req, a, note, transaction);
      });
      if (!n) return fail(res, 409, "already_lifted");
      await pushNotice(n);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/admin/appeals", auth, moderator, async (req, res, next) => {
    try {
      const status = ["pending", "upheld", "lifted"].includes(req.query.status) ? req.query.status : "pending";
      const page = await keysetPage(ModerationAppeal, { status }, req, {
        oldestFirst: status === "pending",
        include: [
          { model: User, attributes: ["id", "name", "username"] },
          { model: ModerationAction, include: [{ model: Community, attributes: ["slug", "nameEn", "nameAr"] }] },
        ],
      });
      if (!page) return fail(res, 400, "invalid_cursor");
      res.json({
        items: page.items.map((p) => ({
          id: p.id,
          status: p.status,
          message: p.message,
          createdAt: p.createdAt,
          decisionNote: p.decisionNote,
          member: p.User ? { id: p.User.id, name: p.User.name, username: p.User.username } : null,
          action: p.ModerationAction ? view(p.ModerationAction) : null,
        })),
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/appeals/:id/decide", auth, moderator, async (req, res, next) => {
    try {
      const ap = await ModerationAppeal.findByPk(req.params.id, { include: [ModerationAction] });
      if (!ap) return fail(res, 404, "not_found");
      if (ap.status !== "pending") return fail(res, 409, "appeal_decided");
      // A second pair of eyes: the person who acted does not judge the appeal.
      if (ap.ModerationAction.createdById === req.user.id) return denyStaff(req, res, "appeal_needs_another_moderator", "another_moderator");
      if (!(await mayUndo(req, ap.ModerationAction))) return denyStaff(req, res, "moderation_rank_required", "higher_role");
      const decision = req.body.decision;
      if (!["uphold", "lift"].includes(decision)) return fail(res, 400, "invalid_decision");
      const note = clean(req.body.note, 500);
      if (note.length < 5) return fail(res, 400, "note_required");
      // One transaction: the appeal decision (guarded on status so two
      // deciders cannot both win) and the lift land together or not at all.
      const status = decision === "lift" ? "lifted" : "upheld";
      const liftNote = `Appeal accepted: ${note}`;
      // Decision, lift, both audit rows and the notice: one transaction.
      const kind = ap.ModerationAction.kind;
      const notice = await sequelize.transaction(async (transaction) => {
        const [n] = await ModerationAppeal.update(
          { status, decidedById: req.user.id, decidedAt: new Date(), decisionNote: note },
          { where: { id: ap.id, status: "pending" }, transaction },
        );
        if (!n) return false;
        await audit(req, "appeal_decide", "appeal", ap.id, `${decision} note:${note}`, transaction);
        if (decision === "lift" && (await liftRow(req, ap.ModerationAction, liftNote, transaction)))
          return liftRecords(req, ap.ModerationAction, liftNote, transaction);
        if (decision === "lift") return noticeRow(ap.UserId, `Your appeal was accepted. ${note}`, transaction);
        return noticeRow(ap.UserId, `Your appeal was reviewed and the ${kind} stays. ${note}`, transaction);
      });
      if (notice === false) return fail(res, 409, "appeal_decided");
      ap.status = status;
      await pushNotice(notice);
      res.json({ ok: true, status: ap.status });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/me/moderation", auth, async (req, res, next) => {
    try {
      const rows = await ModerationAction.findAll({
        where: { UserId: req.user.id },
        include: [{ model: Community, attributes: ["slug", "nameEn", "nameAr"] }, { model: ModerationAppeal }],
        order: [["createdAt", "DESC"]],
        limit: 50,
      });
      // The member sees the reason, the end and the appeal, not who acted.
      res.json({ items: rows.map((a) => ({ ...view(a), createdById: undefined })) });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/me/moderation/:id/appeal", auth, async (req, res, next) => {
    try {
      const a = await ModerationAction.findOne({ where: { id: req.params.id, UserId: req.user.id } });
      if (!a) return fail(res, 404, "not_found");
      if (a.liftedAt || (a.endsAt && new Date(a.endsAt) <= new Date())) return fail(res, 409, "not_active");
      const message = clean(req.body.message, 2000);
      if (message.length < 20) return fail(res, 400, "message_too_short");
      const existing = await ModerationAppeal.findOne({ where: { ModerationActionId: a.id } });
      if (existing) return fail(res, 409, "appeal_exists");
      // Appeal and its audit row: one transaction.
      const ap = await sequelize.transaction(async (transaction) => {
        const row = await ModerationAppeal.create({ ModerationActionId: a.id, UserId: req.user.id, message }, { transaction });
        await audit(req, "appeal_create", "appeal", row.id, a.kind, transaction);
        return row;
      });
      track("appeal_create", req.user);
      res.status(201).json({ ok: true, id: ap.id });
    } catch (e) {
      if (e?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "appeal_exists");
      next(e);
    }
  });
}

export default { registerModerationRoutes, restriction, restrictedBody };
