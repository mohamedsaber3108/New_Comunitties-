# Moderator queue: bulk actions and saved replies (item 9)

Code: `server/report-bulk.js`, `server/migrations/0017_saved_replies.js`, `SavedReply` in `server/db.js`, `useReportsQueue` in `src/main.jsx`. Tests: `server/report-bulk.test.js`.

## Bulk resolve and dismiss

`POST /api/v1/admin/reports/batch` (moderator and above, rate-limited like the other moderation writes).

Body: `{ ids: [up to 25 report ids], status: "resolved" | "dismissed", reply?: "text up to 240" }`.

- More than 25 ids: 400 `batch_too_large`. Empty, malformed or duplicate ids: 400. Any other status (hide, remove, suspend, open): 400 `invalid_status`.
- Each id is checked on its own, on the server: the report must exist, still be open, and not be a held new-member post (those need the publish decision one by one, `needs_individual_review`).
- Each saved item gets its own `review_report` audit row (details `bulk:<status>`), written in the same transaction as the status change.
- The answer is always 200 with `results` (one entry per id, in request order: `{id, ok}` or `{id, ok:false, error}`), `okCount` and `failedCount`. A failed item never stops the others.
- `reply` is sent to the reporter as a `report_reply` notification after the item is saved. The single route `PATCH /admin/reports/:id` accepts the same optional `reply`.

### Destructive bulk (SEC-04)

Hiding or removing content and suspending a member are NOT offered in bulk. They stay one by one. If a destructive bulk is added later, it must ask for the same step-up code as the export centre (`server/exports.js`) before it runs.

## Saved replies

Table `SavedReplies` (title up to 80, body up to 240, createdById). At most 50 rows.

| Route | Who |
|---|---|
| `GET /api/v1/admin/saved-replies` | moderator and above |
| `POST /api/v1/admin/saved-replies` | moderator and above (audited) |
| `PATCH` / `DELETE /api/v1/admin/saved-replies/:id` | the creator, or an admin and above (audited) |

## Screen (Reports tab, Arabic and English)

Checkbox per report (not on held new-member posts), Select all (first 25), a bulk bar with Resolve selected and Dismiss selected, and a confirmation dialog with a saved-reply picker and an editable message. Single Resolve and Dismiss use the same dialog. After a bulk run, failed items are listed with the reason. Saved replies can be added and deleted under the queue.

## Deploy

Migration `0017_saved_replies` (numbers 0014 to 0016 belong to other branches; the runner applies files in name order). No env switch, no new package.
