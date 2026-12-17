# Arabic-aware search (item 8)

`GET /api/v1/search?q=...` finds members, posts and published events.

## How it matches
- Each of `Users`, `Posts`, `Events` has a `search_text` column (migration `0014_search_text`).
  It holds the folded text: member name + username, post body, event title + description.
- The column is kept current by model hooks in `server/db.js` on every create and on any save that
  changes the source fields. Bulk `Model.update` calls skip hooks; none of them touch these fields today.
- Folding (`server/search-text.js`, built on `src/normalizeAr.js`): tashkeel and tatweel removed;
  أ إ آ -> ا; ى -> ي; ة -> ه; Latin lower-cased; Arabic-Indic and Persian digits -> ASCII.
  Query and stored text use the same function.
- The query is cut to 80 characters, control characters are dropped, split on spaces into at most 6
  unique tokens. A row must contain every token (AND), via `LIKE '%token%' ESCAPE '!'` on `search_text`.
  `%`, `_` and `!` in the query are escaped, so they match themselves only.
- No database extension is needed (SQLite and PostgreSQL both use plain LIKE).
  Queries shorter than 2 characters return empty lists.

## Ranking and response
- Members and events: a row whose title/name holds every token ranks above a row matched only through
  the description or username. Then newest first. Posts have no title (all rank 1, newest first).
- Each list is capped at 10 items.
- The old keys `members`, `posts`, `events` keep their shape. Additive: each item has `type`
  (`member`, `post`, `event`), and the response has `results`: one ranked list of
  `{ type, rank, id, title }` (`rank` 2 = title match, 1 = other match).
- Members who are deleted, suspended or not discoverable are excluded. `search_text` is never returned.

## Deploy
- Run migration `0014_search_text` (adds three nullable columns and backfills them in batches of 500).
  Before it runs, a production server that has the new code would fail on the missing column, so
  run the migration with the release as for any other migration.
- No env switch.
