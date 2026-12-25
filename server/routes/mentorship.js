// Mentors and mentorship requests.
//   GET   /api/v1/mentors                 public list (published profiles only)
//   POST  /api/v1/mentors                 save my mentor profile
//   POST  /api/v1/mentors/:id/request     ask a mentor
//   GET   /api/v1/mentorship              my profile, my requests, requests to me
//   PATCH /api/v1/mentorship/:id          the mentor accepts or declines, once
//   GET   /api/v1/admin/mentors           profiles and edits waiting for review
//   PATCH /api/v1/admin/mentors/:id       approve
// GET /api/v1/mentors/:id lives in routes/public-pages.js.

// A member can ask the same mentor again this long after an answer.
export const ASK_AGAIN_DAYS = 30;
const DAY = 86400_000;

// Can a member ask this mentor now? `last` is the newest request between them.
// The answer date is updatedAt: a request changes only when it is decided.
export function askState(last, now = Date.now()) {
  if (!last) return { can: true };
  if (last.status === "pending") return { can: false, error: "request_exists" };
  const at = new Date(last.updatedAt).getTime() + ASK_AGAIN_DAYS * DAY;
  return at <= now ? { can: true } : { can: false, error: "request_cooldown", askAgainAt: new Date(at) };
}

export function registerMentorshipRoutes(app, deps) {
  const { sequelize, auth, admin, requireVerified, fail, clean, audit, notify, blocked, publish, User, Mentor, MentorRequest, Conversation, Message } = deps;

  const lastRequest = (MentorId, UserId) => MentorRequest.findOne({ where: { MentorId, UserId }, order: [["createdAt", "DESC"]] });

  app.get("/api/v1/mentors", async (req, res, next) => {
    try {
      const rows = await Mentor.findAll({
        where: { published: true },
        attributes: ["id", "expertise", "availability", "createdAt", "UserId"],
        include: [{ model: User, attributes: ["id", "name", "username", "bio", "location"] }],
      });
      res.json({ items: rows });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/mentors/:id/request", auth, requireVerified, async (req, res, next) => {
    try {
      const mentor = await Mentor.findOne({ where: { id: req.params.id, published: true } });
      if (!mentor || mentor.UserId === req.user.id || (await blocked(req.user.id, mentor.UserId))) return fail(res, 404, "not_found");
      const message = clean(req.body.message, 1000);
      if (message.length < 10) return fail(res, 400, "invalid_message");
      const state = askState(await lastRequest(mentor.id, req.user.id));
      if (!state.can) return res.status(409).json({ error: state.error, askAgainAt: state.askAgainAt });
      const r = await MentorRequest.create({ MentorId: mentor.id, UserId: req.user.id, message });
      await notify(mentor.UserId, "mentor_request", { t: "mentor_request", name: req.user.name }, "/mentorship");
      res.status(201).json({ id: r.id, status: r.status });
    } catch (e) {
      next(e);
    }
  });

  // Editing a published profile keeps the approved text public: the new text
  // waits in the pending columns until staff approve it.
  app.post("/api/v1/mentors", auth, requireVerified, async (req, res, next) => {
    try {
      const expertise = clean(req.body.expertise, 160),
        availability = clean(req.body.availability, 160);
      if (expertise.length < 3) return fail(res, 400, "invalid_expertise");
      const [m] = await Mentor.findOrCreate({ where: { UserId: req.user.id }, defaults: { expertise, availability, published: false } });
      if (m.published) {
        const same = m.expertise === expertise && (m.availability || "") === availability;
        await m.update({ pendingExpertise: same ? null : expertise, pendingAvailability: same ? null : availability });
        return res.json({ id: m.id, status: same ? "published" : "edit_pending_review" });
      }
      await m.update({ expertise, availability });
      res.json({ id: m.id, status: "pending_review" });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/mentorship", auth, async (req, res, next) => {
    try {
      const own = await Mentor.findOne({ where: { UserId: req.user.id } });
      const [sent, incoming] = await Promise.all([
        MentorRequest.findAll({
          where: { UserId: req.user.id },
          include: [{ model: Mentor, attributes: ["id", "expertise", "UserId"], include: [{ model: User, attributes: ["id", "name", "username"] }] }],
          order: [["createdAt", "DESC"]],
        }),
        own
          ? MentorRequest.findAll({ where: { MentorId: own.id }, include: [{ model: User, attributes: ["id", "name", "username"] }], order: [["createdAt", "DESC"]] })
          : [],
      ]);
      // An accepted request links to its conversation.
      const pair = (a, b) => [a, b].sort().join(":");
      const keys = [...sent.map((r) => pair(req.user.id, r.Mentor?.UserId || "")), ...incoming.map((r) => pair(req.user.id, r.UserId))];
      const chats = new Map((keys.length ? await Conversation.findAll({ where: { pairKey: keys }, attributes: ["id", "pairKey"] }) : []).map((c) => [c.pairKey, c.id]));
      const view = (r, other) => ({ ...r.toJSON(), conversationId: r.status === "accepted" ? chats.get(pair(req.user.id, other || "")) || null : null });
      res.json({ mentor: own, sent: sent.map((r) => view(r, r.Mentor?.UserId)), incoming: incoming.map((r) => view(r, r.UserId)) });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/mentorship/:id", auth, async (req, res, next) => {
    try {
      const r = await MentorRequest.findByPk(req.params.id, { include: Mentor });
      if (!r) return fail(res, 404, "not_found");
      if (r.Mentor.UserId !== req.user.id) return fail(res, 403, "forbidden");
      const { status } = req.body;
      if (!["accepted", "declined"].includes(status)) return fail(res, 400, "invalid_status");
      if (status === "accepted" && (await blocked(req.user.id, r.UserId))) return fail(res, 403, "messaging_unavailable");
      const out = await sequelize.transaction(async (transaction) => {
        // Only a waiting request can be decided, and only once.
        const [n] = await MentorRequest.update({ status }, { where: { id: r.id, status: "pending" }, transaction });
        if (!n) return null;
        if (status !== "accepted") return {};
        // Accepting is the consent: the conversation opens for both, and the
        // request is its first message.
        const [c] = await Conversation.findOrCreate({
          where: { pairKey: [req.user.id, r.UserId].sort().join(":") },
          defaults: { FirstUserId: r.UserId, SecondUserId: req.user.id, initiatorId: r.UserId, status: "accepted" },
          transaction,
        });
        if (c.status !== "accepted") await c.update({ status: "accepted" }, { transaction });
        await Message.create({ ConversationId: c.id, SenderId: r.UserId, body: r.message, clientId: `mentorship-${r.id}` }, { transaction });
        c.changed("updatedAt", true);
        await c.save({ transaction });
        return { conversationId: c.id };
      });
      if (!out) return fail(res, 409, "already_decided");
      const member = await User.findByPk(r.UserId, { attributes: ["messagesEnabled"] });
      if (out.conversationId) for (const id of [req.user.id, r.UserId]) publish(id, "message", { conversationId: out.conversationId });
      await notify(r.UserId, "mentor_response", { t: "mentor_response", status }, out.conversationId ? `/messages/${out.conversationId}` : "/mentorship");
      res.json({
        status,
        ...out,
        // Accepting does not switch messages on for anyone; the page says so.
        ...(out.conversationId ? { messagesOff: !req.user.messagesEnabled ? "you" : !member?.messagesEnabled ? "them" : null } : {}),
      });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/admin/mentors", auth, admin, async (req, res, next) => {
    try {
      const rows = await Mentor.findAll({ include: [{ model: User, attributes: ["name", "username"] }], order: [["updatedAt", "DESC"]] });
      res.json({ items: rows.filter((m) => !m.published || m.pendingExpertise) });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/admin/mentors/:id", auth, admin, async (req, res, next) => {
    try {
      const m = await Mentor.findByPk(req.params.id);
      if (!m) return fail(res, 404, "not_found");
      if (req.body.published !== true) return fail(res, 400, "invalid_status");
      const edit = m.pendingExpertise ? { expertise: m.pendingExpertise, availability: m.pendingAvailability || "" } : {};
      await m.update({ published: true, ...edit, pendingExpertise: null, pendingAvailability: null });
      await audit(req, "approve_mentor", "mentor", m.id);
      await notify(m.UserId, "mentor_review", { t: "mentor_published" }, "/mentorship");
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerMentorshipRoutes };
