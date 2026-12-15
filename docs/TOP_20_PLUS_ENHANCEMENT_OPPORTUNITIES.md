# Top 20+ enhancement opportunities

Method: each item starts from a gap in this repo (main `508c13f`, files cited as `M` = `src/main.jsx`, `S` = `server/index.js`) and is compared with what the named platforms publish. Platform facts below come only from the pages linked in "Sources". Vendor pages describe features, not outcomes, so no result numbers are claimed and none are invented. Payments stay OFF. Items blocked by an owner decision in `docs/closeout/REMAINING.md` say so.

Complexity: S = under 3 days, M = 1-2 weeks, L = more than 2 weeks, one developer.
Classes: HIGH (do first), MEDIUM (plan), EXPERIMENTAL (test small, needs a decision), NOT SUITABLE (do not build now).

## Sources

- Discourse feature list: https://www.discourse.org/features (trust system, badges, flag queue, bulk moderation, polls, pinned topics, reply by email, AI translations, summaries, post approval, admin dashboard, API, WCAG color scheme, SEO).
- Circle home: https://circle.so/ (community, chat, events, live, courses, CRM, AI agents, email marketing, payments, website builder).
- Circle member tags: https://help.circle.so/p/audience/member-management/set-up-member-tags and https://help.circle.so/p/audience/member-management/apply-and-manage-member-tags (tags can add or remove members from spaces).
- Circle space access: https://help.circle.so/p/basics/spaces/managing-space-access-and-visibility (access groups, manual grants; open and private spaces).
- Circle events: https://help.circle.so/p/live-and-events/events/customize-event-space-settings (RSVP, auto-RSVP of space members).
- Skool points and levels: https://help.skool.com/article/183-how-do-points-and-level-work (likes give points; levels unlock content) and https://www.skool.com/about.
- Mighty Networks: https://www.onmighty.com/features (spaces, courses, member directory, AI Cohost, workflows, integrations).
- LinkedIn Groups moderation: https://www.linkedin.com/blog/member/archive/linkedin-group-management (submissions queue, trial period for new members), https://www.linkedin.com/help/linkedin/answer/a545537/ (manager and owner roles).

## Summary

| # | Feature | Class | Size |
|---|---|---|---|
| 1 | Per-route SEO, sitemap, real 404, social previews | HIGH | M |
| 2 | One server-error-code to message map (AR/EN) | HIGH | S |
| 3 | Verified-email guidance and first-run checklist | HIGH | S |
| 4 | Route-level code splitting and landing prerender | HIGH | L |
| 5 | Event reminders and add-to-calendar | HIGH | M |
| 6 | New-member trial period and post approval queue | HIGH | M |
| 7 | Mixed-direction text and image alt text | HIGH | S |
| 8 | Full-text search with Arabic normalization | MEDIUM | M |
| 9 | Moderator queue with bulk actions and saved replies | MEDIUM | M |
| 10 | Group-scoped moderators | MEDIUM | L |
| 11 | Member tags and segments | MEDIUM | M |
| 12 | Access groups for private rooms | MEDIUM | L |
| 13 | Polls in posts | MEDIUM | M |
| 14 | Pinned posts and announcements | MEDIUM | S |
| 15 | Email digest and reply-by-email | MEDIUM | L |
| 16 | Mentor scheduling | MEDIUM | L |
| 17 | Rich text, drafts, edit history | MEDIUM | L |
| 18 | Installable web app (PWA) | MEDIUM | S |
| 19 | Product funnel dashboard (events already built) | MEDIUM | M |
| 20 | @mentions | MEDIUM | M |
| 21 | Trust levels and badges | EXPERIMENTAL | M |
| 22 | Points, levels, leaderboard | EXPERIMENTAL | L |
| 23 | Welcome workflows (automation) | EXPERIMENTAL | M |
| 24 | AI translation and summaries | EXPERIMENTAL | L |
| 25 | Public API and webhooks | EXPERIMENTAL | L |
| 26 | Link previews | EXPERIMENTAL | M |
| 27 | Paid memberships and course selling | NOT SUITABLE | L |
| 28 | Live streaming and live rooms | NOT SUITABLE | L |
| 29 | Native iOS and Android apps | NOT SUITABLE | L |
| 30 | Course and learning-path builder | NOT SUITABLE | L |

---

## HIGH

### 1. Per-route SEO, sitemap, real 404, social previews
- Problem: one static title and description for every URL (`index.html:1`); no `document.title` set; no `sitemap.xml`/`robots.txt` (`public/`); unknown URLs return 200 (S:4543-4546).
- User benefit: findable pages, readable shared links, correct browser tab names.
- Business value: public pages (`/communities/:slug`, `/resources/:slug`, `/programs`) can bring organic visits. Discourse lists SEO for indexing as a core setting ([features](https://www.discourse.org/features)).
- Approach: `useDocumentMeta()` hook; build-time sitemap from `resources-data.js`, `personaData` (M:179), hub content; 404 status from the server for paths outside an allowlist; `og:image` using the official wordmark unchanged.
- Frontend: hook plus per-page calls. Backend: sitemap route or build script, 404 status logic in S:4543.
- Complexity: M. Perf/security: tiny; sitemap must list only public routes.
- Fit: direct; `FE-18` in `REMAINING.md` is parked pending the permanent domain, so canonical URLs wait for it. Class: HIGH.

### 2. One server-error-code to message map (AR/EN)
- Problem: 44 sites pass `e.message` to the toast (M:1323, 2682, 2989, 3241). Codes such as `email_verification_required` show raw.
- Benefit: members understand what to do, in their language.
- Business value: fewer failed first actions and support contacts.
- Approach: `errorText(code, L)` in `src/ui.jsx`; replace local maps (M:3517, 11425, 13103).
- Frontend only. Complexity: S. Perf/security: also stops leaking internal codes. Fit: direct. Class: HIGH.

### 3. Verified-email guidance and first-run checklist
- Problem: join, post, mentor request, org creation require verified email (S:1521, 1618, 2183, 2150); the UI only has a banner (M:1426).
- Benefit: new members know the next step and can resend the email (M:4319).
- Value: activation of new signups. Circle exposes onboarding invitations tied to access ([invite docs](https://help.circle.so/p/audience/onboarding/send-an-invitation-to-add-a-member-to-your-community)).
- Approach: disable gated buttons with an inline "Verify email" action; checklist card on `/home` (verify, complete profile, join a community, first post). State from existing `/me/summary` (M:2060).
- Frontend plus a small `/me/summary` field. Complexity: S. Fit: direct; tour code exists (M:10417). Class: HIGH.

### 4. Route-level code splitting and landing prerender
- Problem: landing LCP 4.4-5.0 s mobile against a 2.5 s target; 90% is render delay; only one lazy import (`docs/motion/LIGHTHOUSE.md`, M:100).
- Benefit: faster first paint, especially on mobile data.
- Value: lower bounce on the main public page.
- Approach: `React.lazy` for admin, checkout, settings, messages; prerender `/` at build; split `src/main.jsx` by feature. The performance doc names both steps.
- Frontend heavy; backend none. Complexity: L. Perf: main goal; risk is regressions in a 13k-line file, so do one route group per PR. Fit: owner decision AUD-03 (split main.jsx). Class: HIGH.

### 5. Event reminders and add-to-calendar
- Problem: registration works (S:1976) but reminders and calendar links were not found in `EventDetail` (M:3481).
- Benefit: members show up. Circle ties RSVP to events inside spaces ([events](https://help.circle.so/p/live-and-events/events/customize-event-space-settings)).
- Value: attendance for programs. `EVENTS_ENABLED` is the product-analytics flag, not the events feature, so it does not block this.
- Approach: `.ics` endpoint per event, in-app notification 24 h and 1 h before using `server/jobs.js`; email later.
- Frontend: button. Backend: ics route, job. Complexity: M. Fit: notifications and jobs exist. Email waits on NF-13. Class: HIGH.

### 6. New-member trial period and post approval queue
- Problem: any verified member can post at once; reports are reactive (M:2420).
- Benefit: less spam and abuse in a small community.
- Value: protects brand trust. LinkedIn lets managers screen submissions and set trial days for new members ([LinkedIn](https://www.linkedin.com/blog/member/archive/linkedin-group-management)); Discourse lists post approval ([features](https://www.discourse.org/features)).
- Approach: per-community setting `newMemberDays` and `requireApproval`; held posts appear in the existing moderation tab.
- Frontend: moderation queue tab. Backend: column, check in `POST /posts` (S:1618), queue endpoint. Complexity: M. Security: moderator-only access via `moderator` middleware. Fit: moderation module exists (`server/moderation.js`). Class: HIGH.

### 7. Mixed-direction text and image alt text
- Problem: posts use page direction (`docs/GAP_REGISTER.md`); uploads have no alt field (M:2715-2745).
- Benefit: Arabic and English text read correctly; screen-reader users get image meaning. Discourse lists WCAG color scheme support ([features](https://www.discourse.org/features)).
- Value: meets the claims on the accessibility page (M:10254).
- Approach: `dir="auto"` on post bodies, comments, inputs; optional alt text stored with the image.
- Frontend plus one column on the media table. Complexity: S. Class: HIGH.

## MEDIUM

### 8. Full-text search with Arabic normalization
- Problem: search is `LIKE %q%` (S:271, 2931) on three tables, 10 results each.
- Benefit: relevant results, typo and diacritic tolerance. Value: retention. Approach: PostgreSQL `tsvector` + existing `normalizeAr.js` idea on the server; SQLite stays on LIKE for tests. Frontend: ranking labels. Complexity: M. Perf: index required (AUD-01 production index measure is parked). Fit: good. Class: MEDIUM.

### 9. Moderator queue with bulk actions and saved replies
- Problem: reports are handled one by one (S:4331-4340); bulk actions do not exist (`REMAINING.md` SEC-04).
- Benefit/Value: faster response. Discourse lists a flag queue and inline and bulk moderation ([features](https://www.discourse.org/features)).
- Approach: multi-select in the reports tab, one audited batch endpoint. Complexity: M. Security: batch limit and audit row per item; step-up for destructive bulk (SEC-04). Class: MEDIUM.

### 10. Group-scoped moderators
- Problem: moderators are site-wide (ADM-06b not built).
- Value: lets community leads help. LinkedIn has manager and owner roles per group ([roles](https://www.linkedin.com/help/linkedin/answer/a545537/)).
- Approach: `CommunityRole` table; scope checks in moderation routes. Complexity: L. Needs group content first. Class: MEDIUM.

### 11. Member tags and segments
- Problem: filters exist for members (`q`, `community`, `persona`, M:3130-3160) but admins cannot tag.
- Benefit/Value: targeted announcements and perks. Circle tags can drive space membership ([tags](https://help.circle.so/p/audience/member-management/set-up-member-tags)).
- Approach: `Tag` and `UserTag` tables, admin UI in users tab (M:7917). Complexity: M. Privacy: tags visible to admins only unless stated. Class: MEDIUM.

### 12. Access groups for private rooms
- Problem: rooms and groups use application flow (`/participation`, M:5292-5655).
- Value: clear rules for who sees what. Circle supports open, private and access-group spaces ([access](https://help.circle.so/p/basics/spaces/managing-space-access-and-visibility)).
- Approach: reuse tags (item 11) as the rule; server enforces on every read. Complexity: L. Security: server-side enforcement on each endpoint, not hidden UI. Class: MEDIUM.

### 13. Polls in posts
- Problem: no poll type (single mention in `M`). Value: cheap engagement and feedback. Discourse lists embeddable polls ([features](https://www.discourse.org/features)).
- Approach: `Poll`, `PollVote` tables; one vote per user; composer option. Complexity: M. Security: rate limit votes. Class: MEDIUM.

### 14. Pinned posts and announcements
- Problem: admins have an announcement banner (`AnnouncementBanner`, M:10889 area) but no pinned post per community. Discourse lists pinned topics and sitewide alerts ([features](https://www.discourse.org/features)).
- Approach: `pinnedAt` on post; moderator action; feed shows pinned first. Complexity: S. Class: MEDIUM.

### 15. Email digest and reply-by-email
- Problem: real email delivery is not live (NF-13); an outbox exists (M:8173).
- Value: brings inactive members back. Discourse emails notifications and allows reply by email ([features](https://www.discourse.org/features)).
- Approach: weekly digest job using `notification-preferences` (M:5295); skip reply-by-email. Complexity: L (provider, domain, unsubscribe, bounce handling). Blocked by owner decision NF-13. Class: MEDIUM.

### 16. Mentor scheduling
- Problem: requests only (M:11860); NF-05 is an owner decision.
- Value: completes the mentorship journey. Approach: availability slots, accept = pick a slot, `.ics` (item 5), no payments. Complexity: L. Class: MEDIUM.

### 17. Rich text, drafts, edit history
- Problem: composer is plain text with images (M:2652-2760); gap register lists "rich editor".
- Discourse lists markdown, auto-saved drafts and revision history ([features](https://www.discourse.org/features)).
- Approach: restricted Markdown rendered server-validated and sanitized; no raw HTML. Complexity: L. Security: XSS is the main risk; keep CSP; never use `dangerouslySetInnerHTML` (none now). Class: MEDIUM.

### 18. Installable web app (PWA)
- Problem: no manifest; CSP is strict. Value: home-screen use without a native app. Approach: manifest, icons from the official logo (unchanged), no offline cache of API data (API is `no-store`, S:241). Complexity: S. Class: MEDIUM.

### 19. Product funnel dashboard
- Problem: product events exist but are off live (`EVENTS_ENABLED`, `server/config.js:129`); admin has analytics (M:6604).
- Value: decide what to build from data. Discourse ships an admin dashboard of health metrics ([features](https://www.discourse.org/features)).
- Approach: owner turns the flag on after browser checks; add a signup to first-post funnel view. Complexity: M. Privacy: aggregate only; document in privacy page. Class: MEDIUM.

### 20. @mentions
- Problem: none in code (AUD-02 owner decision). Value: pulls people into threads. Approach: parse `@username` on save, create notification (M:4992). Complexity: M. Security: cap mentions per post; respect blocks. Class: MEDIUM.

## EXPERIMENTAL

### 21. Trust levels and badges
- Discourse describes trust levels that unlock moderation help and a badge set ([features](https://www.discourse.org/features)). Fit: moderation roles exist; rules need an owner decision (NF-04 reputation). Approach: start with 2 levels (new, regular) driving item 6. Complexity: M. Risk: gaming. Class: EXPERIMENTAL.

### 22. Points, levels, leaderboard
- Skool gives points for likes and unlocks content at levels ([help](https://help.skool.com/article/183-how-do-points-and-level-work)). Fit: O19-10b is an owner decision; rewards must not involve money. Approach: server-side ledger, no client-supplied points. Complexity: L. Risk: low-quality likes farming; could suit builders, may not suit professional tone. Class: EXPERIMENTAL.

### 23. Welcome workflows
- Mighty lists workflows that welcome and guide members ([features](https://www.onmighty.com/features)). Approach: a fixed 3-step in-app sequence first (welcome, suggest a community, suggest an event), not a rule builder. Complexity: M. Class: EXPERIMENTAL.

### 24. AI translation and summaries
- Discourse lists AI translations (up to 49 languages) and topic summaries ([features](https://www.discourse.org/features)). Fit: AR/EN site could show a translate button. Needs provider, privacy and spend decisions (AI-02 to AI-04). Complexity: L. Security: do not send private messages; label machine output. Class: EXPERIMENTAL.

### 25. Public API and webhooks
- Discourse offers an API for what the UI does ([features](https://www.discourse.org/features)). Fit: only after a partner need exists; docs script exists (`npm run docs:api`). Complexity: L. Security: scoped keys, rate limits. Class: EXPERIMENTAL.

### 26. Link previews
- Discourse expands pasted links ([features](https://www.discourse.org/features)). Risk: server-side fetch invites SSRF; CSP `connect-src 'self'`. Approach: allowlist of domains, no redirects. Complexity: M. Class: EXPERIMENTAL.

## NOT SUITABLE (now)

### 27. Paid memberships and course selling
Circle, Skool and Mighty center on payments ([Circle](https://circle.so/), [Skool](https://www.skool.com/about), [Mighty](https://www.onmighty.com/features)). Payments are off by owner decision (`PAYMENTS_ENABLED`, NF-10). Not built from this document.

### 28. Live streaming and live rooms
Circle bundles live rooms and streams ([help](https://help.circle.so/)). Cost, moderation and bandwidth are large; an external meeting link on an event is enough today. Not suitable.

### 29. Native iOS and Android apps
Mighty and Discourse ship apps ([Mighty](https://www.onmighty.com/features), [Discourse](https://www.discourse.org/features)). Review cycles and a second codebase; do item 18 first. Not suitable.

### 30. Course and learning-path builder
Mighty and Circle offer courses ([Mighty](https://www.onmighty.com/features)). `/programs` already catalogues programs from hub content; a course engine is a new product area with no owner request in `REMAINING.md`. Not suitable now.

## Suggested order

1. Items 2, 3, 7 (S each, no backend risk).
2. Item 1, then item 4 in slices.
3. Items 5, 6, 14.
4. Item 19 after the owner turns events on, to choose among MEDIUM items by data.
