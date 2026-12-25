# Parking list

Ideas and gaps found while building. Nothing here is started.

| Idea | Why | Where |
|---|---|---|
| Hide the first-run tour while an admin views the site as a member | The tour covers the page the admin wants to check | `src/` tour, "view as member" |
| Count every unread conversation in the inbox total | The total counts only the loaded page (50) | `GET /api/v1/messages` |
| Give the monthly use back when a new member's post is refused in review | Only posts held by a content rule give it back today; a refused review post stays `hidden`, like an author's delete | `server/routes/admin-communities.js` |
