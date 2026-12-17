// Polls in posts (item 13).
// - Created together with a post, by its author only (see POST /posts).
// - 2 to 6 options, plain text. One vote per member per poll, final (no change).
// - Counts are shown only to a member who has voted, or to everyone once the
//   poll is closed. Voter identities never leave the server.
// - Voting needs a verified email, a visible post (published, no block between
//   viewer and author) and no ban in that community.
import { pollVoteLimiter } from "./ratelimit.js";

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 6;
export const POLL_QUESTION_MAX = 200;
export const POLL_OPTION_MAX = 100;
export const POLL_MAX_DAYS = 365;

// Plain text only: control characters, angle brackets and runs of whitespace
// are removed. React escapes output as well; this keeps stored text clean.
export function plainText(v, max) {
  if (typeof v !== "string") return "";
  return v
    .replace(/<[^<>]*>/g, "")
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\x00-\x1f\x7f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

// raw: the `poll` object from the request. Returns { poll } or { error }.
export function parsePoll(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "invalid_poll" };
  const question = plainText(raw.question, POLL_QUESTION_MAX + 1);
  if (question.length < 2 || question.length > POLL_QUESTION_MAX) return { error: "invalid_poll" };
  if (!Array.isArray(raw.options)) return { error: "invalid_poll_options" };
  if (raw.options.length > POLL_MAX_OPTIONS * 2) return { error: "invalid_poll_options" };
  const options = [];
  for (const o of raw.options) {
    const t = plainText(o, POLL_OPTION_MAX + 1);
    if (t.length > POLL_OPTION_MAX) return { error: "invalid_poll_options" };
    if (t) options.push(t);
  }
  if (options.length < POLL_MIN_OPTIONS || options.length > POLL_MAX_OPTIONS) return { error: "invalid_poll_options" };
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: "invalid_poll_options" };
  let closesAt = null;
  if (raw.closesAt !== undefined && raw.closesAt !== null && raw.closesAt !== "") {
    const d = new Date(String(raw.closesAt));
    if (Number.isNaN(d.getTime()) || d.getTime() <= now || d.getTime() > now + POLL_MAX_DAYS * 86400_000)
      return { error: "invalid_poll_close" };
    closesAt = d;
  }
  return { poll: { question, options, closesAt } };
}

// Inside the post's transaction.
export async function createPoll({ Poll, PollOption }, postId, poll, transaction) {
  const row = await Poll.create({ PostId: postId, question: poll.question, closesAt: poll.closesAt }, { transaction });
  for (let i = 0; i < poll.options.length; i++)
    await PollOption.create({ PollId: row.id, text: poll.options[i], position: i }, { transaction });
  return row;
}

const isClosed = (poll, now = Date.now()) => !!poll.closesAt && new Date(poll.closesAt).getTime() <= now;

// Map PostId -> poll view for a page of posts (3 small queries, bounded by the
// page size). `options[].votes` and `totalVotes` are null while hidden.
export async function pollViews({ Poll, PollOption, PollVote, sequelize, Op }, postIds, viewer) {
  const out = new Map();
  if (!postIds.length) return out;
  const polls = await Poll.findAll({ where: { PostId: { [Op.in]: postIds } } });
  if (!polls.length) return out;
  const pollIds = polls.map((p) => p.id);
  const [options, counts, mine] = await Promise.all([
    PollOption.findAll({ where: { PollId: { [Op.in]: pollIds } }, order: [["position", "ASC"]] }),
    PollVote.findAll({
      attributes: ["PollOptionId", [sequelize.fn("COUNT", sequelize.col("id")), "n"]],
      where: { PollId: { [Op.in]: pollIds } },
      group: ["PollOptionId"],
      raw: true,
    }),
    viewer
      ? PollVote.findAll({ attributes: ["PollId", "PollOptionId"], where: { UserId: viewer.id, PollId: { [Op.in]: pollIds } }, raw: true })
      : [],
  ]);
  const n = new Map(counts.map((c) => [c.PollOptionId, Number(c.n)]));
  const my = new Map(mine.map((v) => [v.PollId, v.PollOptionId]));
  for (const p of polls) {
    const closed = isClosed(p);
    const voted = my.has(p.id);
    const showResults = voted || closed;
    const opts = options.filter((o) => o.PollId === p.id);
    out.set(p.PostId, {
      id: p.id,
      question: p.question,
      closesAt: p.closesAt,
      closed,
      voted,
      myOptionId: my.get(p.id) || null,
      showResults,
      totalVotes: showResults ? opts.reduce((s, o) => s + (n.get(o.id) || 0), 0) : null,
      options: opts.map((o) => ({ id: o.id, text: o.text, votes: showResults ? n.get(o.id) || 0 : null })),
    });
  }
  return out;
}

export function registerPollRoutes(app, deps) {
  const { Poll, PollOption, PollVote, Post, Op, auth, requireVerified, fail, blocked, restriction, restrictedBody, ModerationAction } = deps;
  app.post("/api/v1/polls/:id/vote", auth, requireVerified, pollVoteLimiter, async (req, res, next) => {
    try {
      const optionId = typeof req.body?.optionId === "string" ? req.body.optionId : "";
      const poll = await Poll.findByPk(req.params.id);
      if (!poll) return fail(res, 404, "not_found");
      const post = await Post.findOne({ where: { id: poll.PostId, status: "published" } });
      if (!post || (await blocked(req.user.id, post.UserId))) return fail(res, 404, "not_found");
      const banned = await restriction(ModerationAction, Op, req.user.id, { kinds: ["ban"], communityId: post.CommunityId });
      if (banned) return res.status(403).json(restrictedBody(banned));
      if (isClosed(poll)) return fail(res, 409, "poll_closed");
      const option = optionId ? await PollOption.findOne({ where: { id: optionId, PollId: poll.id } }) : null;
      if (!option) return fail(res, 400, "invalid_option");
      if (await PollVote.findOne({ where: { PollId: poll.id, UserId: req.user.id } })) return fail(res, 409, "already_voted");
      try {
        await PollVote.create({ PollId: poll.id, PollOptionId: option.id, UserId: req.user.id });
      } catch (e) {
        // The unique index (PollId, UserId) settles two parallel votes.
        if (e?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "already_voted");
        throw e;
      }
      const views = await pollViews(deps, [post.id], req.user);
      res.status(201).json({ poll: views.get(post.id) });
    } catch (e) {
      next(e);
    }
  });
}

export default { parsePoll, createPoll, pollViews, registerPollRoutes };
