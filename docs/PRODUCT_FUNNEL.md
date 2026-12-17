# Product funnel dashboard (item 19)

Admin-only, aggregate-only: `GET /api/v1/admin/analytics/funnel?days=30`.

- `days`: whole number 1 to 180, default 30. Anything else returns 400 `invalid_period`.
- Cohort: accounts created in the period and not deleted. Each step counts cohort
  members who have reached it by now: signed up, email verified, joined a community,
  first post (published), first comment.
- Built from Users, Memberships, Posts and Comments. It works with `EVENTS_ENABLED`
  off (the default, unchanged by this feature). The response has `eventsEnabled`
  so the page can show a note when product events are off.
- Output: `steps` (count, `pctOfSignups`, `pctOfPrevious`) and `byDay` (cohort grouped by
  sign-up day). No ids, names, emails or per-user rows.
- Minimum cell size 5: any count under 5 is returned as the string `"<5"`, and a
  percentage that involves such a count is `null`.
- No migration and no new env variable.
- UI: "Product funnel (aggregate)" card in the admin Analytics tab (Arabic and English),
  with bars and a daily table. The privacy page says aggregate usage statistics are used.
- Code: `server/analytics.js` (`buildFunnel`, `parseFunnelDays`), tests in `server/funnel.test.js`.
