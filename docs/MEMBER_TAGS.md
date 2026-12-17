# Member tags and segments (item 11)

Staff-only labels for members. Migration `0018_member_tags` adds two tables:

- `Tags`: `name`, `nameKey` (lower-cased name, unique, so names are unique ignoring case), `color` (one of gray, red, orange, yellow, green, teal, blue, purple), `createdById`.
- `UserTags`: `UserId`, `TagId`, unique together. Both foreign keys cascade, so deleting a user or a tag removes the links.

No env switch. Tags exist only when an admin creates them.

## Endpoints (admin or super admin; an audit row per change)

| Method and path | What it does |
| --- | --- |
| `GET /api/v1/admin/tags` | List tags with member counts and the colour set |
| `POST /api/v1/admin/tags` | Create `{name, color}`; 409 `tag_exists` on a name clash |
| `PATCH /api/v1/admin/tags/:id` | Rename and/or recolour |
| `DELETE /api/v1/admin/tags/:id` | 409 `tag_in_use` (with `members`) unless unused or `?confirm=true` |
| `POST /api/v1/admin/tags/:id/bulk` | Add to `userIds` (at most 100; more is 400 `bulk_limit`) |
| `POST /api/v1/admin/users/:id/tags` | Add a tag `{tagId}` to a member |
| `DELETE /api/v1/admin/users/:id/tags/:tagId` | Remove a tag from a member |
| `GET /api/v1/admin/users?tag=<id>` | Existing admin member list, filtered by tag; each item carries `tags` |

## Privacy

Tags are returned only by `GET /admin/users` and `GET /admin/tags`. No member-facing route (profile, directory, data export) reads them. `server/tags.test.js` checks this.

## UI

Admin, Users tab: a tag filter next to search, tag chips on each member with a remove button and an add menu, and a "Manage tags" panel (create, rename, delete). Arabic and English.
