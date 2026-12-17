# Polls in posts (item 13)

A member can add one poll when they publish a post. Other members vote once.

## Rules

- One poll per post, created with the post by its author (`POST /api/v1/posts`, field `poll`). It cannot be added later.
- Question: 2 to 200 characters. Options: 2 to 6, each 1 to 100 characters, no duplicates (case-insensitive). Text is plain: HTML tags and control characters are removed, whitespace is collapsed. Over-long text is refused, not cut.
- Optional `closesAt`: a future time, at most 365 days ahead. Without it the poll never closes.
- One vote per member per poll, and it is final (no change). The unique index `PollId + UserId` settles two parallel votes.
- Voting needs a signed-in member with a verified email, who can see the post (published, no block between viewer and author) and is not banned from that community. A closed poll answers 409 `poll_closed`.
- Counts: shown only to a member who has voted, or to everyone once the poll is closed. Before that the payload carries `votes: null` and `totalVotes: null`. Voter identities are never sent. The author gets no early look.
- Rate limit: `pollVoteLimiter` in `server/ratelimit.js`, 30 votes per member per 10 minutes (`RATE_LIMIT_POLL_VOTE_PER_10MIN`), on top of the general write limit.

## API

- `POST /api/v1/posts` body adds `poll: { question, options: [text, ...], closesAt? }`. Errors: `invalid_poll`, `invalid_poll_options`, `invalid_poll_close` (400). No post is created when the poll is invalid.
- `POST /api/v1/polls/:id/vote` body `{ optionId }`. 201 with `{ poll }`. Errors: 401, 404 `not_found`, 400 `invalid_option`, 409 `already_voted`, 409 `poll_closed`, 403 (ban), 429.
- `GET /api/v1/posts` and `GET /api/v1/posts/:id` include `poll` (or `null`): `{ id, question, closesAt, closed, voted, myOptionId, showResults, totalVotes, options: [{ id, text, votes }] }`.

## Data

Migration `0016_polls` (0014 and 0015 belong to other PRs). Tables `Polls`, `PollOptions`, `PollVotes`. Housekeeping removes a purged account's votes. Down: drops the three tables.

## Screen

`src/PollCard.jsx`. The composer has an "Add a poll" button. The card is a form with native radio buttons in a fieldset (legend = question) before voting, and a list with result bars after. Text, counts and percentages are real text, so the bars are decoration only. Arabic and English strings, logical CSS properties for RTL.

## Tests

`server/polls.test.js`: option bounds, sanitizing, one vote only, database unique index, closed poll, counts hidden before voting, no voter identity, invisible post (hidden, blocked, signed out), rate limit.
