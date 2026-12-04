# Product events (COM-SHC-05, matrix SHC-11)

One first-party table, `ProductEvents`. No third-party service, no tracking script in the browser, no IP, no user agent, no email, no name and no free text.

## Off switch

`EVENTS_ENABLED` (default `false`). While it is off, nothing is written and `GET /api/v1/admin/events/summary` answers `{ "enabled": false, "message": "Event logging is off" }`. The deploy sheet does not turn it on. The owner does, later.

## Schema version

`schemaVersion` is `1` on every row. Change the allow-list in `server/events.js` and this file together, and raise the number when a name or a prop changes meaning.

## Consent

Settings has a "Help improve the hub" switch (Arabic and English), off by default (`Users.analyticsConsent`).

- Off: the row is a count only. `UserId` is empty.
- On: `UserId` is kept.
- The value at write time is stored on the row (`consent`).
- `tour_done` is written only when consent is on. It is limited to `RATE_LIMIT_EVENTS_PER_HOUR` calls per member per hour (default `10`, then 429 and no row) and one row per member per UTC day. The day limit is a unique key on `(UserId, dayKey)` (migration 0013), so parallel calls cannot write two rows.
- Withdrawal: when consent goes from on to off, in the same transaction the member's past rows get `UserId` empty and `consent` false, and one audit row `analytics_consent_withdrawn` is written (who and when, no counts). Account deletion unlinks the same way. An export after that holds no events.
- The privacy page (`/privacy#event-logging`, Arabic and English) explains all of this and is linked from the Settings switch.
- For `event_checkin` the attendee's consent counts, not the admin's.

Which purposes the consent covers (SHC-09) stays the owner's decision. Default taken, owner may change.

## The 17 events

Props are ids, slugs, enum words, numbers or true/false. A text value with a space or an `@` is dropped. A prop not in the list is dropped. An unknown event name writes nothing.

| Event | Where it is written | Props |
|---|---|---|
| `signup` | `POST /auth/signup` (new account) | `persona` |
| `email_verified` | email verification | none |
| `login` | `POST /auth/login` | `method` (`password`) |
| `community_join` | `POST /communities/:slug/join` | `community` (slug) |
| `community_leave` | `DELETE /communities/:slug/join` | `community` (slug) |
| `post_create` | `POST /posts` | `community` (slug) |
| `comment_create` | `POST /posts/:id/comments` | `postId` |
| `reaction_add` | `PUT /posts/:id/reaction` (first time) | none |
| `message_send` | `POST /messages/:id` | none |
| `event_register` | `POST /events/:id/register` (free events, new registration) | `eventId`, `status` |
| `event_checkin` | `POST /admin/events/check-in` | `eventId` |
| `report_create` | `POST /reports` | `targetType` (`post`) |
| `member_search` | `GET /members` with a filter, first page | `results` (a count; never the search text) |
| `tour_done` | `POST /me/analytics/tour-done` (consent only) | none |
| `export_create` | `POST /admin/exports` | `dataset` |
| `hub_content_publish` | `POST /admin/hub-content/publish` | `version` |
| `appeal_create` | `POST /me/moderation/:id/appeal` | none |

Paid event registrations are not counted yet. The sign-in with Google is not counted as `login` yet. The browser does not call `tour-done` yet: the route is ready, the call is a later small change. When added, a 429 must be ignored by the tour.

A failed write never changes the answer to the member. It is logged with the fixed code `event_write_failed` and nothing else.

## Retention

Housekeeping (daily) deletes rows older than `EVENT_RETENTION_DAYS` (default `180`), also while logging is off. When a deleted account is purged, its rows go too.

## Reading

- Admin: `GET /api/v1/admin/events/summary?days=7|30` (admin and super_admin). Counts per event per day. No raw rows, no user ids.
- Member: `GET /api/v1/users/me/export` includes the member's own rows (`events`) and `analyticsConsent`.

## Migration

COM-SHC-05b needed no new migration: `ProductEvents.UserId` already has an index from 0012.

## Migration 0012

Additive: creates `ProductEvents` and the column `Users.analyticsConsent` (default false). Down drops the table and the column.
