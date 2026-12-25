// -------------------------------------------------------------------------
// Direct messages (spec section 10, features 22, 23, 24; migration 0029).
//
//   GET    /messages?tab=inbox|requests         conversation list + requestCount
//   POST   /messages/start                      open (or find) a conversation
//   GET    /messages/:id[?before=|since=]       thread (newest page, older page, or newer than a cursor)
//   POST   /messages/:id                        send { body, clientId?, imageIds? }
//   PATCH  /messages/:id/read                   mark read (receipts only if both sides share them)
//   POST   /messages/:id/typing                 ephemeral typing signal (1 per 2 s, never stored)
//   POST   /messages/:id/accept | /decline      recipient answers a request (decline is silent)
//   POST   /messages/:id/report                 report the conversation / one message
//   POST   /messages/:id/images                 upload one DM image (png/jpeg/webp, 5 MB)
//   GET    /messages/:id/images/:imageId        participants only
//   DELETE /messages/:id/images/:imageId        remove my unsent upload
//   GET    /admin/message-reports               moderator
//   GET    /admin/messages/held                 moderator: first messages held by a content rule
//   POST   /admin/messages/held/:id/release     moderator
//
// Rules in one place:
//   - dmPolicy (everyone | followed-or-requests | nobody) decides inbox vs request.
//   - A request holds ONE message from the sender until the recipient answers.
//   - A decline is silent: the sender sees nothing; messages sent during the
//     cooldown (DM_DECLINE_COOLDOWN_HOURS) are stored but never delivered.
//   - Content rules (ContentRule) apply to the first message of a request:
//     "hold" keeps the request hidden until a moderator releases it, "flag"
//     delivers it and records an audit row. Staff are never held.
//   - No link previews are ever fetched (links are plain text).
// -------------------------------------------------------------------------
import { consume, sendDenied } from "../entitlements.js";
import { checkContent } from "./admin-communities.js";
import { decodeCursor, encodeCursor } from "./engagement.js";
import storage from "../storage.js";
import { prepareImage } from "../media.js";

export const DM_POLICIES = ["everyone", "followed-or-requests", "nobody"];
export const DM_IMAGE_PATH_RE = /^\/api\/v1\/messages\/[0-9a-f-]{36}\/images$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 2000;
const MAX_IMAGES = 4;
const TYPING_MIN_GAP_MS = 2000;
export const TYPING_TTL_MS = 6000;
const DM_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const envNum = (name, d) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 && process.env[name] !== "" && process.env[name] != null ? n : d;
};
export const newConversationsPerDay = () => envNum("DM_NEW_CONVERSATIONS_PER_DAY", 20);
export const declineCooldownMs = () => envNum("DM_DECLINE_COOLDOWN_HOURS", 168) * 3600_000;
export const dmImageMaxBytes = () => envNum("DM_IMAGE_MAX_BYTES", 5 * 1024 * 1024);

const typingSeen = new Map(); // `${userId}:${conversationId}` -> last accepted ms
export function resetTypingLimiter() {
  typingSeen.clear();
}
function typingAllowed(key, now = Date.now()) {
  const last = typingSeen.get(key) || 0;
  if (now - last < TYPING_MIN_GAP_MS) return false;
  typingSeen.set(key, now);
  if (typingSeen.size > 5000)
    for (const [k, t] of typingSeen) if (now - t > 10_000) typingSeen.delete(k);
  return true;
}

const peerOf = (c, uid) => (c.FirstUserId === uid ? c.SecondUserId : c.FirstUserId);
const isRecipientOfRequest = (c, uid) => c.status === "request" && c.initiatorId !== uid;

// Which conversations feed the inbox and the unread badge: accepted ones, plus
// the member's own outgoing requests. Requests TO the member are counted apart.
export async function visibleConversationIds({ Conversation, Op }, uid) {
  const rows = await Conversation.findAll({
    where: { [Op.or]: [{ FirstUserId: uid }, { SecondUserId: uid }] },
    attributes: ["id", "status", "initiatorId", "requestedAt"],
  });
  const inbox = [];
  let requests = 0;
  for (const c of rows) {
    if (c.status === "accepted" || c.initiatorId === uid) inbox.push(c.id);
    else if (c.status === "request" && c.requestedAt) requests++;
  }
  return { inbox, requests };
}

// SSE reconnect: message events newer than the Last-Event-ID (an ISO time).
export function messagingReplay({ Conversation, Message, Op }) {
  return async (uid, lastId) => {
    const since = new Date(lastId);
    if (Number.isNaN(since.getTime())) return [];
    const { inbox } = await visibleConversationIds({ Conversation, Op }, uid);
    if (!inbox.length) return [];
    const rows = await Message.findAll({
      where: { ConversationId: { [Op.in]: inbox }, createdAt: { [Op.gt]: since } },
      order: [["createdAt", "ASC"]],
      limit: 200,
    });
    return rows.map((m) => ({
      id: m.createdAt.toISOString(),
      event: "message",
      data: { conversationId: m.ConversationId, messageId: m.id, senderId: m.SenderId, createdAt: m.createdAt },
    }));
  };
}

export function registerMessagingRoutes(app, deps) {
  const {
    Op, sequelize, User, Conversation, Message, MessageImage, MessageReport, Follow, Block, ContentRule, ModerationAction,
    AuditLog, auth, moderator, requireVerified, fail, clean, audit, notify, hasRole, blocked, restriction, restrictedBody, track, publish,
  } = deps;

  const sendable = (u) => u && u.status !== "suspended" && u.status !== "deleted" && !u.isDeleted;

  async function loadConversation(req, res, { allowBlocked = false } = {}) {
    const c = await Conversation.findByPk(req.params.id);
    if (!c || ![c.FirstUserId, c.SecondUserId].includes(req.user.id)) {
      fail(res, 404, "not_found");
      return null;
    }
    // A request/held/declined conversation is invisible to the recipient until it is a live request.
    if (c.initiatorId && c.initiatorId !== req.user.id && (c.status === "held" || c.status === "declined" || !c.requestedAt && c.status === "request")) {
      fail(res, 404, "not_found");
      return null;
    }
    if (!allowBlocked && (await blocked(c.FirstUserId, c.SecondUserId))) {
      fail(res, 403, "messaging_unavailable");
      return null;
    }
    return c;
  }

  const receiptsShared = (me, other) => me?.readReceiptsEnabled !== false && other?.readReceiptsEnabled !== false;

  function messageDto(m, { viewerId, shared, images }) {
    const mine = m.SenderId === viewerId;
    return {
      id: m.id,
      ConversationId: m.ConversationId,
      SenderId: m.SenderId,
      body: m.body,
      createdAt: m.createdAt,
      clientId: mine ? m.clientId || null : null,
      // "Seen" only when both members share receipts. The sender never learns
      // the time otherwise, and my own view of their messages is unaffected.
      readAt: mine ? (shared ? m.readAt : null) : m.readAt,
      images: (images.get(m.id) || []).map((i) => ({
        id: i.id,
        url: `/api/v1/messages/${m.ConversationId}/images/${i.id}`,
        width: i.width,
        height: i.height,
        alt: i.alt || "",
      })),
    };
  }
  async function imagesFor(messageIds) {
    const map = new Map();
    if (!messageIds.length) return map;
    const rows = await MessageImage.findAll({
      where: { MessageId: { [Op.in]: messageIds } },
      order: [["position", "ASC"]],
    });
    for (const i of rows) {
      if (!map.has(i.MessageId)) map.set(i.MessageId, []);
      map.get(i.MessageId).push(i);
    }
    return map;
  }

  async function newStartsSince(uid, exceptId = null) {
    const since = new Date(Date.now() - 86400_000);
    return Conversation.count({
      where: { initiatorId: uid, ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}), [Op.or]: [{ createdAt: { [Op.gt]: since } }, { requestedAt: { [Op.gt]: since } }] },
    });
  }
  async function sendBlock(req, res) {
    const r = await restriction(ModerationAction, Op, req.user.id, { kinds: ["mute", "ban"] });
    if (r) {
      res.status(403).json(restrictedBody(r));
      return true;
    }
    return false;
  }
  // inbox | request for a first message from `sender` to `recipient`; null = refused.
  async function deliveryFor(sender, recipient) {
    const policy = DM_POLICIES.includes(recipient.dmPolicy) ? recipient.dmPolicy : "followed-or-requests";
    if (policy === "nobody") return null;
    if (policy === "everyone") return "accepted";
    const follows = await Follow.findOne({ where: { FollowerId: recipient.id, FollowingId: sender.id }, attributes: ["id"] });
    return follows ? "accepted" : "request";
  }

  const LIST_PAGE = 50;
  // ---- list ---------------------------------------------------------------
  app.get("/api/v1/messages", auth, async (req, res, next) => {
    try {
      const me = req.user.id;
      const tab = req.query.tab === "requests" ? "requests" : "inbox";
      const cur = req.query.cursor ? decodeCursor(req.query.cursor) : null;
      if (req.query.cursor && !cur) return fail(res, 400, "invalid_cursor");
      const blocks = await Block.findAll({
        where: { [Op.or]: [{ UserId: me }, { BlockedUserId: me }] },
        attributes: ["UserId", "BlockedUserId"],
      });
      const hidden = [...new Set(blocks.map((b) => (b.UserId === me ? b.BlockedUserId : b.UserId)))];
      const peer = hidden.length ? { [Op.notIn]: hidden } : { [Op.ne]: null };
      const mine = { [Op.or]: [{ FirstUserId: me, SecondUserId: peer }, { SecondUserId: me, FirstUserId: peer }] };
      const requests = { status: "request", requestedAt: { [Op.ne]: null }, [Op.or]: [{ initiatorId: null }, { initiatorId: { [Op.ne]: me } }] };
      const box = tab === "requests" ? requests : { [Op.or]: [{ status: "accepted" }, { initiatorId: me }] };
      // Older than the cursor's (updatedAt, id).
      const at = cur && new Date(cur.t);
      const older = cur ? [{ [Op.or]: [{ updatedAt: { [Op.lt]: at } }, { updatedAt: at, id: { [Op.lt]: cur.id } }] }] : [];
      const requestCount = await Conversation.count({ where: { [Op.and]: [mine, requests] } });
      const found = await Conversation.findAll({
        where: { [Op.and]: [mine, box, ...older] },
        include: [
          { model: User, as: "first", attributes: ["id", "name", "username", "readReceiptsEnabled"] },
          { model: User, as: "second", attributes: ["id", "name", "username", "readReceiptsEnabled"] },
        ],
        order: [["updatedAt", "DESC"], ["id", "DESC"]],
        limit: LIST_PAGE + 1,
      });
      const isReq = (c) => c.status === "request" && c.initiatorId !== me && !!c.requestedAt;
      const rows = found.slice(0, LIST_PAGE);
      const lastRow = rows[rows.length - 1];
      const ids = rows.map((c) => c.id);
      const [lastRows, unreadRows] = ids.length
        ? await Promise.all([
            Message.findAll({
              where: { ConversationId: { [Op.in]: ids } },
              attributes: ["ConversationId", [sequelize.fn("MAX", sequelize.col("createdAt")), "at"]],
              group: ["ConversationId"],
              raw: true,
            }).then((maxes) =>
              maxes.length
                ? Message.findAll({
                    where: { [Op.or]: maxes.map((x) => ({ ConversationId: x.ConversationId, createdAt: new Date(x.at) })) },
                    attributes: ["id", "ConversationId", "body", "SenderId", "createdAt"],
                  })
                : [],
            ),
            tab === "requests"
              ? []
              : Message.findAll({
                  where: { ConversationId: { [Op.in]: ids }, SenderId: { [Op.ne]: me }, readAt: null },
                  attributes: ["ConversationId", [sequelize.fn("COUNT", sequelize.col("id")), "n"]],
                  group: ["ConversationId"],
                  raw: true,
                }),
          ])
        : [[], []];
      const imgCount = lastRows.length
        ? await MessageImage.count({ where: { MessageId: { [Op.in]: lastRows.map((m) => m.id) } }, group: ["MessageId"] })
        : [];
      const withImage = new Set((Array.isArray(imgCount) ? imgCount : []).map((r) => r.MessageId));
      const last = new Map();
      for (const m of lastRows) if (!last.has(m.ConversationId)) last.set(m.ConversationId, m);
      const unread = new Map(unreadRows.map((r) => [r.ConversationId, Number(r.n)]));
      res.json({
        tab,
        requestCount,
        nextCursor: found.length > rows.length ? encodeCursor({ createdAt: lastRow.updatedAt, id: lastRow.id }) : null,
        items: rows.map((c) => {
          const m = last.get(c.id);
          return {
            id: c.id,
            status: c.status === "accepted" || isReq(c) ? c.status : "accepted", // the sender never sees held/declined
            other: c.FirstUserId === me ? { id: c.second.id, name: c.second.name, username: c.second.username } : { id: c.first.id, name: c.first.name, username: c.first.username },
            updatedAt: c.updatedAt,
            lastMessage: m
              ? { body: m.body.slice(0, 120), mine: m.SenderId === me, createdAt: m.createdAt, hasImage: withImage.has(m.id) }
              : null,
            unread: unread.get(c.id) || 0,
          };
        }),
        // The badge counts the inbox only; requests are counted separately.
        unreadTotal: tab === "requests" ? 0 : [...unread.values()].reduce((a, b) => a + b, 0),
      });
    } catch (e) {
      next(e);
    }
  });

  // ---- start --------------------------------------------------------------
  app.post("/api/v1/messages/start", auth, requireVerified, async (req, res, next) => {
    try {
      const target = await User.findOne({ where: { username: clean(req.body.username, 50) } });
      if (
        !target ||
        target.id === req.user.id ||
        !sendable(target) ||
        !target.discoverable ||
        !target.messagesEnabled ||
        !req.user.messagesEnabled ||
        target.dmPolicy === "nobody"
      )
        return fail(res, 403, "messaging_unavailable");
      if (await blocked(req.user.id, target.id)) return fail(res, 403, "messaging_unavailable");
      if (await sendBlock(req, res)) return;
      const pairKey = [req.user.id, target.id].sort().join(":");
      const existing = await Conversation.findOne({ where: { pairKey } });
      if (existing) return res.json({ id: existing.id });
      // A shared community is required to start (unchanged from before).
      const mine = await deps.Membership.findAll({ where: { UserId: req.user.id }, attributes: ["CommunityId"] });
      if (
        !mine.length ||
        !(await deps.Membership.findOne({ where: { UserId: target.id, CommunityId: { [Op.in]: mine.map((m) => m.CommunityId) } } }))
      )
        return fail(res, 403, "shared_community_required");
      if ((await newStartsSince(req.user.id)) >= newConversationsPerDay()) return fail(res, 429, "dm_new_conversation_limit");
      const c = await deps.sequelize.transaction(async (transaction) => {
        const [row, created] = await Conversation.findOrCreate({
          where: { pairKey },
          defaults: { FirstUserId: req.user.id, SecondUserId: target.id, initiatorId: req.user.id, status: "request" },
          transaction,
        });
        if (created) await consume(req.user, "contacts.monthly", transaction);
        return row;
      });
      res.json({ id: c.id });
    } catch (e) {
      if (sendDenied(res, e)) return;
      next(e);
    }
  });

  // ---- thread -------------------------------------------------------------
  app.get("/api/v1/messages/:id", auth, async (req, res, next) => {
    try {
      const c = await loadConversation(req, res);
      if (!c) return;
      const me = req.user;
      const other = await User.findByPk(peerOf(c, me.id), { attributes: ["id", "name", "username", "readReceiptsEnabled"] });
      const shared = receiptsShared(me, other);
      const PAGE = 50;
      const where = { ConversationId: c.id };
      let items;
      let hasMore = false;
      if (req.query.since) {
        const since = new Date(String(req.query.since));
        if (Number.isNaN(since.getTime())) return fail(res, 400, "invalid_cursor");
        // Inclusive: the client de-duplicates by id, so ties on a timestamp cannot lose a message.
        where.createdAt = { [Op.gte]: since };
        items = await Message.findAll({ where, order: [["createdAt", "ASC"]], limit: 100 });
      } else {
        if (req.query.before) {
          const before = new Date(String(req.query.before));
          if (Number.isNaN(before.getTime())) return fail(res, 400, "invalid_cursor");
          where.createdAt = { [Op.lt]: before };
        }
        const page = await Message.findAll({ where, order: [["createdAt", "DESC"]], limit: PAGE + 1 });
        hasMore = page.length > PAGE;
        items = page.slice(0, PAGE).reverse();
      }
      const imgs = await imagesFor(items.map((m) => m.id));
      res.json({
        other: { id: other.id, name: other.name, username: other.username },
        status: c.status === "accepted" || isRecipientOfRequest(c, me.id) ? c.status : "accepted",
        isRequest: isRecipientOfRequest(c, me.id),
        receipts: shared,
        items: items.map((m) => messageDto(m, { viewerId: me.id, shared, images: imgs })),
        hasMore,
        nextBefore: hasMore ? items[0].createdAt : null,
      });
    } catch (e) {
      next(e);
    }
  });

  // ---- send ---------------------------------------------------------------
  app.post("/api/v1/messages/:id", auth, requireVerified, async (req, res, next) => {
    try {
      const c = await loadConversation(req, res);
      if (!c) return;
      const me = req.user;
      const recipientId = peerOf(c, me.id);
      const recipient = await User.findByPk(recipientId);
      if (!sendable(recipient) || !recipient.messagesEnabled || !me.messagesEnabled) return fail(res, 403, "messaging_unavailable");
      if (await sendBlock(req, res)) return;

      const clientId = req.body.clientId == null ? null : clean(req.body.clientId, 64) || null;
      if (clientId) {
        const dup = await Message.findOne({ where: { SenderId: me.id, clientId } });
        if (dup) {
          if (dup.ConversationId !== c.id) return fail(res, 409, "duplicate_client_id");
          return res.status(200).json({ id: dup.id, createdAt: dup.createdAt, duplicate: true });
        }
      }
      const body = clean(req.body.body, MAX_BODY);
      const rawIds = Array.isArray(req.body.imageIds) ? req.body.imageIds.map(String) : [];
      const imageIds = [...new Set(rawIds)];
      if (imageIds.length > MAX_IMAGES || imageIds.some((x) => !UUID_RE.test(x))) return fail(res, 400, "invalid_image");
      if (!body && !imageIds.length) return fail(res, 400, "invalid_message");
      const assets = imageIds.length
        ? await MessageImage.findAll({ where: { id: { [Op.in]: imageIds }, ConversationId: c.id, UserId: me.id, MessageId: null } })
        : [];
      if (assets.length !== imageIds.length) return fail(res, 400, "invalid_image");

      // ---- request lifecycle ----
      const iInitiated = c.initiatorId === me.id || !c.initiatorId;
      const mineCount = await Message.count({ where: { ConversationId: c.id, SenderId: me.id } });
      let status = c.status;
      let requestedAt = c.requestedAt;
      let ruleHit = null;
      if (!iInitiated) {
        // A reply from the recipient accepts the request.
        if (status === "request") status = "accepted";
      } else if (status === "accepted") {
        if (recipient.dmPolicy === "nobody") return fail(res, 403, "messaging_unavailable");
      } else if (status === "request" || status === "held") {
        if (mineCount >= 1) return fail(res, 409, "request_pending");
      }
      const cooledDown = c.declinedAt && Date.now() - new Date(c.declinedAt).getTime() >= declineCooldownMs();
      const firstOfRequest = iInitiated && ((status === "request" && mineCount === 0) || (status === "declined" && cooledDown));
      if (firstOfRequest) {
        // This conversation already counts when it was opened by /start, so leave it out.
        if ((await newStartsSince(me.id, c.id)) >= newConversationsPerDay()) return fail(res, 429, "dm_new_conversation_limit");
        const verdict = await deliveryFor(me, recipient);
        if (!verdict) return fail(res, 403, "messaging_unavailable");
        status = verdict;
        requestedAt = verdict === "request" ? new Date() : requestedAt;
        if (verdict === "request" && !hasRole(me, "moderator")) {
          ruleHit = await checkContent(ContentRule, body);
          if (ruleHit?.action === "hold") status = "held";
        }
      }
      // A decline is silent: inside the cooldown the message is stored, never delivered.
      const silent = status === "declined" && iInitiated;

      const m = await sequelize.transaction(async (t) => {
        const created = await Message.create(
          { ConversationId: c.id, SenderId: me.id, body, clientId, ...(ruleHit ? { flaggedRuleId: ruleHit.rule.id } : {}) },
          { transaction: t },
        );
        // Optional descriptions for screen readers: { [imageId]: text }, own keys only.
        const alts = req.body.imageAlts && typeof req.body.imageAlts === "object" ? req.body.imageAlts : {};
        for (const [i, a] of assets.entries()) {
          const patch = { MessageId: created.id, position: i };
          if (Object.hasOwn(alts, a.id) && typeof alts[a.id] === "string") patch.alt = clean(alts[a.id], 300);
          await a.update(patch, { transaction: t });
        }
        const patch = { status, requestedAt, updatedAt: new Date() };
        if (!c.initiatorId) patch.initiatorId = me.id;
        await c.update(patch, { transaction: t });
        if (ruleHit) {
          await AuditLog.create(
            {
              UserId: me.id,
              action: ruleHit.action === "hold" ? "dm_request_held" : "dm_request_flagged",
              subjectType: "conversation",
              subjectId: c.id,
              details: JSON.stringify({ ruleId: ruleHit.rule.id, messageId: created.id }),
            },
            { transaction: t },
          );
        }
        return created;
      });
      track("message_send", me);
      const frameId = m.createdAt.toISOString();
      const live = { conversationId: c.id, messageId: m.id, senderId: me.id, createdAt: m.createdAt };
      publish(me.id, "message", live, frameId); // the sender's other tabs
      if (!silent && status === "accepted") {
        publish(recipientId, "message", live, frameId);
        await notify(recipientId, "message", { t: "message", name: me.name }, `/messages/${c.id}`);
      } else if (!silent && status === "request") {
        // Only a request count changes; no notification, no unread badge.
        publish(recipientId, "request", { conversationId: c.id });
      }
      res.status(201).json({ id: m.id, createdAt: m.createdAt });
    } catch (e) {
      next(e);
    }
  });

  // ---- read ---------------------------------------------------------------
  app.patch("/api/v1/messages/:id/read", auth, async (req, res, next) => {
    try {
      const c = await loadConversation(req, res);
      if (!c) return;
      // Looking at a request does not mark it read (the sender must not see "Seen").
      if (isRecipientOfRequest(c, req.user.id)) return res.json({ ok: true, pending: true });
      await Message.update(
        { readAt: new Date() },
        { where: { ConversationId: c.id, SenderId: { [Op.ne]: req.user.id }, readAt: null } },
      );
      const otherId = peerOf(c, req.user.id);
      const other = await User.findByPk(otherId, { attributes: ["id", "readReceiptsEnabled"] });
      if (receiptsShared(req.user, other)) publish(otherId, "read", { conversationId: c.id });
      publish(req.user.id, "read", { conversationId: c.id });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ---- typing (ephemeral: nothing is stored) --------------------------------
  app.post("/api/v1/messages/:id/typing", auth, async (req, res, next) => {
    try {
      const c = await loadConversation(req, res);
      if (!c) return;
      if (c.status !== "accepted") return res.status(204).end();
      if (!typingAllowed(`${req.user.id}:${c.id}`)) return res.status(429).json({ error: "typing_rate_limited", retryAfterMs: TYPING_MIN_GAP_MS });
      const otherId = peerOf(c, req.user.id);
      const other = await User.findByPk(otherId, { attributes: ["id", "messagesEnabled", "status"] });
      if (sendable(other) && other.messagesEnabled && req.user.messagesEnabled)
        publish(otherId, "typing", { conversationId: c.id, userId: req.user.id, expiresAt: new Date(Date.now() + TYPING_TTL_MS).toISOString() });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // ---- accept / decline -----------------------------------------------------
  async function answer(req, res, next, to) {
    try {
      const c = await loadConversation(req, res);
      if (!c) return;
      if (!isRecipientOfRequest(c, req.user.id)) return fail(res, 409, "not_a_request");
      await c.update(to === "accepted" ? { status: "accepted" } : { status: "declined", declinedAt: new Date() });
      await audit(req, `dm_request_${to === "accepted" ? "accept" : "decline"}`, "conversation", c.id);
      publish(req.user.id, "request", { conversationId: c.id });
      if (to === "accepted") {
        // The first message now lands in the inbox: let the recipient's tabs refresh their badge.
        publish(req.user.id, "message", { conversationId: c.id });
      }
      res.json({ ok: true, status: to });
    } catch (e) {
      next(e);
    }
  }
  app.post("/api/v1/messages/:id/accept", auth, (req, res, next) => answer(req, res, next, "accepted"));
  app.post("/api/v1/messages/:id/decline", auth, (req, res, next) => answer(req, res, next, "declined"));

  // ---- report ---------------------------------------------------------------
  app.post("/api/v1/messages/:id/report", auth, async (req, res, next) => {
    try {
      const c = await loadConversation(req, res, { allowBlocked: true });
      if (!c) return;
      const reason = clean(req.body.reason, 400);
      if (reason.length < 8) return fail(res, 400, "invalid_report");
      let MessageId = null;
      if (req.body.messageId) {
        const m = UUID_RE.test(String(req.body.messageId)) ? await Message.findOne({ where: { id: String(req.body.messageId), ConversationId: c.id } }) : null;
        if (!m) return fail(res, 400, "invalid_report");
        MessageId = m.id;
      }
      const r = await MessageReport.create({ ConversationId: c.id, MessageId, UserId: req.user.id, reportedUserId: peerOf(c, req.user.id), reason });
      await audit(req, "dm_report", "conversation", c.id, { reportId: r.id, messageId: MessageId });
      track("report_create", req.user, { targetType: "message" });
      res.status(201).json({ id: r.id });
    } catch (e) {
      next(e);
    }
  });

  // ---- images ---------------------------------------------------------------
  app.post("/api/v1/messages/:id/images", auth, requireVerified, async (req, res, next) => {
    try {
      const c = await loadConversation(req, res);
      if (!c) return;
      if (await sendBlock(req, res)) return;
      const today = await MessageImage.count({ where: { UserId: req.user.id, createdAt: { [Op.gt]: new Date(Date.now() - 86400_000) } } });
      if (today >= 40) return fail(res, 429, "upload_limit_reached");
      const open = await MessageImage.count({ where: { UserId: req.user.id, ConversationId: c.id, MessageId: null } });
      if (open >= MAX_IMAGES * 2) return fail(res, 429, "upload_limit_reached");
      const img = prepareImage(req.body?.image);
      if (!img.ok) return fail(res, 400, img.error);
      if (!DM_IMAGE_TYPES.has(img.mimeType)) return fail(res, 400, "unsupported_image");
      if (img.buffer.length > dmImageMaxBytes()) return fail(res, 400, "file_too_large");
      const stored = await storage.storeObject({
        buffer: img.buffer,
        mimeType: img.mimeType,
        prefix: `dm/${c.id}`,
        ext: img.ext,
        privateObject: true,
      });
      const row = await MessageImage.create({
        ConversationId: c.id,
        UserId: req.user.id,
        storageKey: stored.key,
        mimeType: img.mimeType,
        sizeBytes: img.buffer.length,
        width: img.size?.width || null,
        height: img.size?.height || null,
        alt: clean(req.body?.alt, 300),
      });
      res.status(201).json({
        id: row.id,
        url: `/api/v1/messages/${c.id}/images/${row.id}`,
        width: row.width,
        height: row.height,
        alt: row.alt,
      });
    } catch (e) {
      next(e);
    }
  });
  app.get("/api/v1/messages/:id/images/:imageId", auth, async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.imageId))) return fail(res, 404, "not_found");
      const c = await loadConversation(req, res);
      if (!c) return;
      const img = await MessageImage.findOne({ where: { id: req.params.imageId, ConversationId: c.id } });
      // An image not yet attached to a message is visible to its uploader only.
      if (!img || (!img.MessageId && img.UserId !== req.user.id)) return fail(res, 404, "not_found");
      const buf = await storage.readObject(img.storageKey);
      if (!buf) return fail(res, 404, "not_found");
      res.set({
        "Content-Type": img.mimeType,
        "Content-Length": String(buf.length),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Cache-Control": "private, max-age=3600",
      });
      res.send(buf);
    } catch (e) {
      next(e);
    }
  });

  // Remove an upload that was not sent yet (the composer's "remove" button).
  app.delete("/api/v1/messages/:id/images/:imageId", auth, async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.imageId))) return fail(res, 404, "not_found");
      const c = await loadConversation(req, res);
      if (!c) return;
      const img = await MessageImage.findOne({ where: { id: req.params.imageId, ConversationId: c.id, UserId: req.user.id, MessageId: null } });
      if (!img) return fail(res, 404, "not_found");
      await img.destroy();
      storage.deleteObject(img.storageKey).catch(() => {});
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  // ---- moderators -------------------------------------------------------------
  app.get("/api/v1/admin/message-reports", auth, moderator, async (req, res, next) => {
    try {
      const rows = await MessageReport.findAll({ order: [["createdAt", "DESC"]], limit: 100 });
      const msgs = await Message.findAll({ where: { id: { [Op.in]: rows.map((r) => r.MessageId).filter(Boolean) } }, attributes: ["id", "body"] });
      const body = new Map(msgs.map((m) => [m.id, m.body]));
      res.json({ items: rows.map((r) => ({ id: r.id, conversationId: r.ConversationId, reporterId: r.UserId, reportedUserId: r.reportedUserId, reason: r.reason, status: r.status, message: r.MessageId ? body.get(r.MessageId) || "" : "", createdAt: r.createdAt })) });
    } catch (e) {
      next(e);
    }
  });
  app.get("/api/v1/admin/messages/held", auth, moderator, async (req, res, next) => {
    try {
      const rows = await Conversation.findAll({ where: { status: "held" }, order: [["updatedAt", "DESC"]], limit: 100 });
      const items = [];
      for (const c of rows) {
        const m = await Message.findOne({ where: { ConversationId: c.id }, order: [["createdAt", "ASC"]] });
        items.push({ id: c.id, senderId: c.initiatorId, body: m?.body || "", ruleId: m?.flaggedRuleId || null, createdAt: c.updatedAt });
      }
      res.json({ items });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/v1/admin/messages/held/:id/release", auth, moderator, async (req, res, next) => {
    try {
      const c = await Conversation.findByPk(req.params.id);
      if (!c || c.status !== "held") return fail(res, 404, "not_found");
      await c.update({ status: "request", requestedAt: new Date() });
      await audit(req, "dm_request_released", "conversation", c.id);
      publish(peerOf(c, c.initiatorId), "request", { conversationId: c.id });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
}
