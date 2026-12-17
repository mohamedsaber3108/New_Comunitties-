// Polls in posts (item 13): creation limits, one final vote, counts hidden
// until the viewer has voted or the poll is closed, visibility, rate limit.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase, signupLogin } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.REQUIRE_EMAIL_VERIFICATION = "false";
process.env.WORKER_ENABLED = "false";
process.env.RATE_LIMIT_POLL_VOTE_PER_10MIN = "3";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-polls-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Post, Poll, PollVote, Block } = await import("./db.js");
const { default: app } = await import("./index.js");
const { parsePoll } = await import("./polls.js");
const { resetLimiters } = await import("./ratelimit.js");
// The vote limit is 3 per member; each test starts with empty counters.
beforeEach(() => resetLimiters());

let server, base;
const c = {};
const id = {};
async function req(route, method = "GET", body, cookie) {
  const r = await fetch(base + "/api/v1" + route, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function signup(key) {
  const email = `${key}@polls.test`;
  await signupLogin(req, { name: "User " + key, email, password: "abcdef1234", persona: "launchpad" });
  const cookie = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "abcdef1234" }),
  }).then((x) => x.headers.get("set-cookie")?.split(";")[0]);
  await User.update({ username: key }, { where: { email } });
  c[key] = cookie;
  id[key] = (await User.findOne({ where: { email } })).id;
}
const poll = (extra = {}) => ({ question: "Which day works best?", options: ["Sunday", "Tuesday", "Thursday"], ...extra });
async function makePost(poll_, who = "ann") {
  const r = await req("/posts", "POST", { community: "launchpad", body: "Poll time", poll: poll_ }, c[who]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id;
}
const getPoll = async (postId, who) => (await req(`/posts/${postId}`, "GET", null, who && c[who])).body.item.poll;

before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const k of ["ann", "bob", "cy", "dee", "eve"]) await signup(k);
  await req("/communities/launchpad/join", "POST", null, c.ann);
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("parsePoll: 2 to 6 plain-text options, no duplicates, sane close date", () => {
  assert.equal(parsePoll(poll({ options: ["Only one"] })).error, "invalid_poll_options");
  assert.equal(parsePoll(poll({ options: ["a", "b", "c", "d", "e", "f", "g"] })).error, "invalid_poll_options");
  assert.equal(parsePoll(poll({ options: ["a", "  ", ""] })).error, "invalid_poll_options");
  assert.equal(parsePoll(poll({ options: ["Yes", "yes"] })).error, "invalid_poll_options");
  assert.equal(parsePoll(poll({ options: "yes,no" })).error, "invalid_poll_options");
  assert.equal(parsePoll({ question: "", options: ["a", "b"] }).error, "invalid_poll");
  assert.equal(parsePoll("x").error, "invalid_poll");
  assert.equal(parsePoll(poll({ closesAt: "2001-01-01" })).error, "invalid_poll_close");
  assert.equal(parsePoll(poll({ closesAt: "not a date" })).error, "invalid_poll_close");
  const ok = parsePoll(poll({ options: ["a", "b", "c", "d", "e", "f"] }));
  assert.equal(ok.poll.options.length, 6);
  assert.equal(parsePoll(poll({ options: ["x".repeat(101), "Two"] })).error, "invalid_poll_options");
  assert.equal(parsePoll(poll({ options: ["x".repeat(100), "Two"] })).poll.options[0].length, 100);
  assert.equal(parsePoll(poll({ question: "q".repeat(201) })).error, "invalid_poll");
  const clean = parsePoll(poll({ options: ["<b>Bold</b>\n\n  text\u0000", "Two"] }));
  assert.equal(clean.poll.options[0], "Bold text");
});

test("options bounds are enforced on POST /posts and no post is created on error", async () => {
  const before = await Post.count();
  for (const options of [["one"], ["1", "2", "3", "4", "5", "6", "7"], []]) {
    const r = await req("/posts", "POST", { community: "launchpad", body: "Bad poll", poll: poll({ options }) }, c.ann);
    assert.equal(r.status, 400);
    assert.equal(r.body.error, "invalid_poll_options");
  }
  assert.equal(await Post.count(), before);
  const six = await req("/posts", "POST", { community: "launchpad", body: "Six", poll: poll({ options: ["a", "b", "c", "d", "e", "f"] }) }, c.ann);
  assert.equal(six.status, 201);
  const two = await req("/posts", "POST", { community: "launchpad", body: "Two", poll: poll({ options: ["a", "b"] }) }, c.ann);
  assert.equal(two.status, 201);
});

test("counts are hidden before the viewer votes and shown after; no voter identity is exposed", async () => {
  const postId = await makePost(poll());
  const anon = await getPoll(postId);
  assert.equal(anon.voted, false);
  assert.equal(anon.showResults, false);
  assert.equal(anon.totalVotes, null);
  assert.ok(anon.options.every((o) => o.votes === null));
  const feed = (await req("/posts?community=launchpad", "GET", null, c.bob)).body.items.find((p) => p.id === postId);
  assert.equal(feed.poll.showResults, false);
  assert.ok(feed.poll.options.every((o) => o.votes === null));

  const optionId = anon.options[1].id;
  const v = await req(`/polls/${anon.id}/vote`, "POST", { optionId }, c.bob);
  assert.equal(v.status, 201);
  assert.equal(v.body.poll.voted, true);
  assert.equal(v.body.poll.myOptionId, optionId);
  assert.equal(v.body.poll.totalVotes, 1);
  assert.equal(v.body.poll.options[1].votes, 1);
  assert.equal(v.body.poll.options[0].votes, 0);

  // A different member who has not voted still sees no counts.
  const other = await getPoll(postId, "cy");
  assert.equal(other.showResults, false);
  assert.equal(other.totalVotes, null);
  // Nothing in any payload names a voter.
  const raw = JSON.stringify([v.body, await getPoll(postId, "bob"), feed]);
  assert.ok(!raw.includes(id.bob) && !raw.includes("bob@polls.test"));
});

test("one vote only: a second vote is refused and counts do not change", async () => {
  const postId = await makePost(poll());
  const p = await getPoll(postId);
  const [a, b] = p.options;
  assert.equal((await req(`/polls/${p.id}/vote`, "POST", { optionId: a.id }, c.cy)).status, 201);
  const same = await req(`/polls/${p.id}/vote`, "POST", { optionId: a.id }, c.cy);
  assert.equal(same.status, 409);
  assert.equal(same.body.error, "already_voted");
  const change = await req(`/polls/${p.id}/vote`, "POST", { optionId: b.id }, c.cy);
  assert.equal(change.status, 409);
  assert.equal(change.body.error, "already_voted");
  assert.equal(await PollVote.count({ where: { PollId: p.id } }), 1);
  const after = await getPoll(postId, "cy");
  assert.equal(after.myOptionId, a.id);
  assert.equal(after.totalVotes, 1);
});

test("the database refuses a second vote by the same member", async () => {
  const postId = await makePost(poll());
  const p = await getPoll(postId);
  await PollVote.create({ PollId: p.id, PollOptionId: p.options[0].id, UserId: id.dee });
  await assert.rejects(PollVote.create({ PollId: p.id, PollOptionId: p.options[1].id, UserId: id.dee }));
});

test("a closed poll rejects votes and shows counts to everyone", async () => {
  const postId = await makePost(poll({ closesAt: new Date(Date.now() + 3600_000).toISOString() }));
  const p = await getPoll(postId);
  assert.equal(p.closed, false);
  assert.equal((await req(`/polls/${p.id}/vote`, "POST", { optionId: p.options[0].id }, c.bob)).status, 201);
  await Poll.update({ closesAt: new Date(Date.now() - 1000) }, { where: { id: p.id } });
  const late = await req(`/polls/${p.id}/vote`, "POST", { optionId: p.options[0].id }, c.dee);
  assert.equal(late.status, 409);
  assert.equal(late.body.error, "poll_closed");
  const view = await getPoll(postId, "dee");
  assert.equal(view.closed, true);
  assert.equal(view.voted, false);
  assert.equal(view.showResults, true);
  assert.equal(view.totalVotes, 1);
  assert.equal((await getPoll(postId)).options[0].votes, 1);
});

test("an option of another poll or a missing option is refused", async () => {
  const p1 = await getPoll(await makePost(poll()));
  const p2 = await getPoll(await makePost(poll()));
  const wrong = await req(`/polls/${p1.id}/vote`, "POST", { optionId: p2.options[0].id }, c.dee);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error, "invalid_option");
  assert.equal((await req(`/polls/${p1.id}/vote`, "POST", {}, c.dee)).status, 400);
  assert.equal((await req(`/polls/${p1.id}/vote`, "POST", { optionId: { $ne: 1 } }, c.dee)).status, 400);
  assert.equal(await PollVote.count({ where: { PollId: p1.id } }), 0);
});

test("a viewer who cannot see the post cannot vote: sign-in, hidden post, blocked author", async () => {
  const postId = await makePost(poll());
  const p = await getPoll(postId);
  const opt = p.options[0].id;
  assert.equal((await req(`/polls/${p.id}/vote`, "POST", { optionId: opt })).status, 401);
  assert.equal((await req(`/polls/00000000-0000-4000-8000-000000000000/vote`, "POST", { optionId: opt }, c.dee)).status, 404);

  await Block.create({ UserId: id.eve, BlockedUserId: id.ann });
  const blocked = await req(`/polls/${p.id}/vote`, "POST", { optionId: opt }, c.eve);
  assert.equal(blocked.status, 404);
  assert.equal((await req(`/posts/${postId}`, "GET", null, c.eve)).status, 404);

  await Post.update({ status: "hidden" }, { where: { id: postId } });
  const hidden = await req(`/polls/${p.id}/vote`, "POST", { optionId: opt }, c.dee);
  assert.equal(hidden.status, 404);
  assert.equal(await PollVote.count({ where: { PollId: p.id } }), 0);
});

test("votes are rate limited per member", async () => {
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(await getPoll(await makePost(poll())));
  const results = [];
  for (const p of ids) results.push((await req(`/polls/${p.id}/vote`, "POST", { optionId: p.options[0].id }, c.dee)).status);
  assert.deepEqual(results, [201, 201, 201, 429]);
});
