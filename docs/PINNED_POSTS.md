# Pinned posts (item 14)

Moderators and admins can keep up to 3 posts at the top of a community feed.

- Data: `Posts.pinnedAt` (date) and `Posts.pinnedBy` (user id), both NULL when not pinned. Migration `0014_pinned_posts` (additive, safe to re-run). Run `node server/migrate.js up` on deploy (MIGRATIONS=true does it on start). No env switch.
- `POST /api/v1/posts/:id/pin`: moderator or higher (server-side guard). 404 if the post is missing or hidden. 409 `pin_limit_reached` when the community already has 3 pinned. Pinning a pinned post is a no-op. Writes audit row `pin_post` (subject: post id, details: community id).
- `DELETE /api/v1/posts/:id/pin`: moderator or higher. Clears both columns. Writes audit row `unpin_post`.
- Feed: `GET /api/v1/posts?community=<slug>` returns the pinned posts first (newest pin first), on the first page only (no `before` cursor). They are excluded from the cursor list, so no post appears twice across pages, and they do not count toward `limit`. Each post carries `pinned` and `pinnedAt`. Feeds without `community` and the `following` mode are unchanged.
- UI (`src/main.jsx`, `PostList`): a "Pinned" / "مثبّت" badge next to the date, and a Pin / Unpin button in the post actions, shown to moderator, admin and super admin only.
- Tests: `server/pinned-posts.test.js` (member refused, limit of 3, ordering, unpin, pagination without duplicates, audit rows).
