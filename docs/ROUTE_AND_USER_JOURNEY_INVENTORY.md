# Route and user journey inventory

Source: `src/main.jsx` (M) on main `508c13f`, server `server/index.js` (S). Route table is at M:10935-11365. Auth column: **public** = no sign-in; **frame** = `RouteFrame` (signed-in users get `AppShell`, visitors get the public layout, M:10903-10915); **protected** = `Protected` (shows `Auth` with a return path when signed out, M:1656-1671). Verification reads come from the code only; no live run.

Every route is eagerly imported. Only `PathwaysScroll` is lazy (M:100).

## 1. Public routes

| Path (line) | Purpose | Auth | Main component (line) | API calls | Gaps |
|---|---|---|---|---|---|
| `/` (10935) | Landing | public | `Home` (728), `src/landing/*` | `/platform-config` (369) | LCP 4.4-5.0 s mobile; no per-route meta |
| `/communities` (10943) | List the four communities | public | `Communities` (1265) | none; uses static `personaData` (179) | Static list, not editable by admin |
| `/communities/:slug` (10951) | One community, join/leave, community posts | public view, join needs sign-in | `CommunityDetail` (1289) | `GET /communities/:slug`, `GET /posts?community=`, `POST/DELETE /communities/:slug/join` (1296-1313) | Raw error toast on failure (1323); unverified users not guided; unknown slug returns `NotFound` |
| `/explore` (10959) | Overview of programs, rooms, partners | public | `Explore` (10054) | hub content | Not reviewed for sign-in prompt |
| `/programs`, `/rooms`, `/partners` (10967-10983) | Catalogues | public | `ExperienceCatalog` (12634) | hub content from `src/hub-content.js` and `/api/v1/hub-content` | Static data duplicated with server versions |
| `/pricing` (10991) | Plans | public | `PricingPage` (12805) | `GET /plans` (12808) | Payments off; page shows plans only |
| `/resources`, `/resources/:slug` (10999, 11007) | Guides | public | `ResourcesPage` (11978), `ResourceDetail` (12089) | static `resources-data.js` | No per-page title or OG tags |
| `/faq`, `/help`, `/contact` (11015-11031) | Support | public | `FAQPage` (12218), `HelpPage` (10435), `ContactPage` (12403) | `POST /contact` (12420) | Contact has rate limit (S:577); no ticket tracking |
| `/about`, `/how-it-works`, `/guidelines`, `/privacy`, `/terms`, `/refund-policy`, `/accessibility` (11039-11087) | Info pages | public | `InfoPage` (10180) | none | `refund-policy` text says refund windows need legal approval (M:10243); accessibility page claims testing still continues (M:10254) |
| `/perks` (11221) | Perk catalogue | public layout | `PerksPage` (5926) | `GET /perks`, `GET /my-perk-applications`, `POST /perks/:id/apply` (5941-5986) | Application needs sign-in at action time |
| `/403` (11100) | Forbidden | public | `Forbidden` (10597) | none | - |
| `*` (11358) | Not found | public | `NotFound` (10571) | none | Server answers 200 for unknown paths (S:4543-4546) |

## 2. Auth routes

| Path (line) | Purpose | Main component | API calls | Gaps |
|---|---|---|---|---|
| `/login` (11094), `/signup` (11095) | Sign in, create account | `Auth` (1673) | `GET /auth/providers` (1704), `POST /auth/login`, `POST /auth/signup` (1731-1732), MFA code in same form | Neutral "check email" reply; Google button only if server configured; password rules not shown before submit |
| `/forgot-password` (11096) | Reset request | `ForgotPasswordPage` (10623) | `POST /auth/password/forgot` (10632) | - |
| `/reset-password` (11097) | New password | `ResetPasswordPage` (10697) | `POST /auth/password/reset` (10713) | - |
| `/verify-email` (11098) | Token landing | `VerifyEmailPage` (10799) | `GET /auth/verify-email/:token` (10809) | Updates `user.emailVerified` locally (10812); no link back to the action the user tried |

## 3. Signed-in routes (frame, readable by visitors)

| Path (line) | Purpose | Component (line) | API calls | Gaps |
|---|---|---|---|---|
| `/feed` (11117) | Posts, composer, filters | `Feed` (2652) | `GET/POST /posts`, `/media/images`, `/posts/:id/{type}`, `DELETE /posts/:id`, `POST /reports` (2058-2743) | Plain text only; no mentions or rich editor; raw error toast (2682) |
| `/posts/:id` (11125) | Post and comments | `PostDetail` (2969) | `/posts/:id`, `/comments` (2978-3078) | - |
| `/events` (11133) | Event list, register | `Directory kind=events` (3130) | `GET /events`, `POST /events/:id/register` (3236) | Gated by `EVENTS_ENABLED` for tracking only (not for the page) |
| `/events/:id` (11141) | Event detail, register, ticket | `EventDetail` (3481) | `/events/:id`, `/coupons/quote` (3504), `/events/:id/register` (3539, 3564) | Paid leg returns `payment_provider_activation_required` text (3524) |
| `/challenges`, `/challenges/:id` (11149, 11157) | Challenges and submissions | `ChallengesPage` (11645), `ChallengeDetail` (11704) | `/challenges`, `/challenges/:id/submissions` (11714) | - |
| `/offers` (11213) | Member offers | `Directory kind=offers` | `POST /offers/:id/claim` (3424) | - |
| `/members` (11229) | Member directory with filters (`q`, `community`, `persona`, `sort` in URL) | `Directory kind=members` | `GET /members?...` (3160) | Search is LIKE only |
| `/members/:username` (11237) | Profile, follow, block, message, mentor request | `MemberProfile` (3700) | `/members/:username`, `/members/:id/follow`, `/block`, `/mentors/:id/request`, `/messages/start` (3706-3823) | Raw toast on 3737, 3810 |
| `/organizations` (11245) | Organization directory | `Directory kind=organizations` | `GET /organizations` | No verified-representative concept |
| `/mentors` (11253) | Mentor directory | `Directory kind=mentors` | `GET /mentors` | No booking (scheduling not built) |
| `/opportunities` (11261) | Link to external jobs site | `Opportunities` (5231) | none | Leaves the product; separate login |
| `/jobs` (11268), `/dashboard` (11115) | Redirects | `Navigate` | none | - |
| `/search` (11270) | Members, posts, events search | `SearchPage` (5093) | `GET /search?q=` (S:2931) | LIKE matching, 10 results per type, no ranking |

## 4. Protected routes

| Path (line) | Purpose | Component (line) | API calls | Gaps |
|---|---|---|---|---|
| `/home` (11108) | Member dashboard | `Dashboard` (2053) | `/posts`, `/events`, `/me/summary` (2058-2060) | - |
| `/me` (11278) | Own profile | `Profile` (3863) | `/me/network`, `/me/groups`, `/me/room-applications` (4113-4116) | - |
| `/settings` (11286) | Account, avatar, password, MFA, sessions, blocks, moderation notices, export, delete | `SettingsPage` (3924, about 1,000 lines) | `/me`, `/users/me/*`, `/auth/mfa/*`, `/me/moderation`, `/me/blocks`, `/users/me/export` | One long page; tabs not all in URL |
| `/notifications` (11318) | Notification list | `Notifications` (4992) | `/notifications`, `/notifications/read-all`, `/:id/read` (4996-5051) | SSE realtime on one process only |
| `/messages`, `/messages/:id` (11189, 11197) | Consent-based direct messages | `MessagesPage` (11380) | `/messages`, `/messages/:id`, `/read` (11380-11435) | Needs verified email (11425) |
| `/mentorship` (11205) | Mentor profile, incoming requests | `MentorshipPage` (11841) | `/mentorship`, `/mentors`, `PATCH /mentorship/:id` (11846-11860) | `decide()` has no error handling (11859); no scheduling |
| `/my-events` (11181) | Registered events and tickets | `MyEventsPage` (12333) | `/my-events` (12336) | - |
| `/my-submissions` (11165) | Challenge submissions | `MySubmissions` (11802) | `/my-submissions` (11804) | - |
| `/activity` (11173) | Activity history | `ActivityPage` (12266) | `/activity` (12268) | - |
| `/saved` (11310) | Bookmarked posts | `Feed savedOnly` | `/posts` | - |
| `/participation` (11334) | Groups, rooms, saved searches, notification prefs, partnerships, org team and analytics | `ParticipationPage` (5267) | `/groups`, `/curated-rooms`, `/saved-searches`, `/notification-preferences`, `/partnerships/mine`, `/organizations/mine`, `/organizations/:id/{analytics,team}` (5292-5840) | Largest member page; heavy in one load (6 requests at mount) |
| `/organization/new` (11326) | Submit an organization | `OrganizationNew` (5169) | `POST /organizations` (5177) | Requires verified email (S:2150); goes to admin review |
| `/billing` (11302) | Subscription and payment history | `BillingPage` (13233) | `/billing`, `/payments/mine`, `/subscriptions/current`, `/payments/checkout/:id` (13237-13287); polling interval at 13250 | Payments OFF |
| `/checkout/:planCode` (11294) | Plan checkout page | `CheckoutPage` (13008) | `/plans`, `/coupons/quote` (13036), `POST /subscriptions` (13053) | Payments OFF; idempotency key per visit (13020) |
| `/admin` (11342) | Admin console (tabs) | `AdminPage` (9481) | about 75 `/admin/*` calls (6454-9744) | Loaded eagerly; tab list differs for moderators (8890) |
| `/admin/content-preview/:type` (11350) | Preview hub content drafts | `HubPreviewPage` (12625) | `/admin/hub-content` (8920-8953) | - |

## 5. The six journeys

### J1. Visitor, sign up, verify, join, post

1. `/` landing (M:728) -> CTA `Link to="/signup"` (M:566) -> `Auth mode=signup` (M:1673).
2. `POST /auth/signup` (M:1731; S:778). Server answers `next: "check_email"` for new and existing addresses (M:1745). UI shows the "check your email" state.
3. Email link -> `/verify-email?token` -> `GET /auth/verify-email/:token` (M:10809); local `user.emailVerified` set (M:10812). Banner for unverified users with resend (M:1426, M:4319).
4. `/communities/:slug` -> Join -> `POST /communities/:slug/join` (S:1521, `requireVerified`). Confetti on success (M:1313-1340).
5. `/feed` -> composer -> up to 4 images (M:2711) -> `POST /posts` (S:1618, `requireVerified`).

Gaps: step 3 does not return the user to the page they started from; step 4 and 5 show a raw code when email is unverified (M:1323, M:2682); no onboarding checklist after first sign-in (tour exists, `AutoTour` M:10417); no email delivery live (NF-13 in `REMAINING.md`), so verification mail depends on the outbox admin tab (M:8173).

### J2. Event registration

1. `/events` list or `/events/:id` (M:3481).
2. Visitor clicking Register gets `askSignIn()` (M:3225-3230).
3. Free event: `POST /events/:id/register` -> `registered` (celebrate) or `waitlisted` toast (M:3236-3245; S:1976 `requireVerified`).
4. Paid event: coupon quote (M:3504); server returns `payment_provider_activation_required` and the page shows "Online payment is not active right now. Nothing was charged." (M:3524). Payments remain off.
5. `/my-events` (M:12333) shows tickets. Cancelling a paid ticket says "contact us" (M:3520).

Gaps: no add-to-calendar link seen in `EventDetail` code read; no reminder notification path read; no capacity bar in the list card.

### J3. Checkout (payments OFF)

1. `/pricing` (M:12805) -> `/checkout/:planCode?cycle=` (M:13008, protected).
2. Plan loaded from `GET /plans`; coupon quote `POST /coupons/quote`; terms checkbox (`accepted` state, M:13012).
3. `POST /subscriptions` with an `Idempotency-Key` (M:13053; S:986, `requireVerified`).
4. With the payment provider inactive, the member sees a plain message and no charge is made. Admin-side manual activation needs two admins (`/admin/approvals`, M:7764-7772).
5. `/billing` lists payments and subscription (M:13233).

Gaps: the checkout page has no visible "payments not active" state before the member fills the form (only after submit); the `email_verification_required` message is mapped here (M:13103). Do not enable payments from this audit.

### J4. Organization

1. `/organization/new` (M:5169) -> `POST /organizations` (M:5177; S:2150, verified email required).
2. Admin reviews at `/admin` -> organizations (`/admin/organizations`, M:9501).
3. On approval the owner manages the team and analytics in `/participation` (M:5737-5840).
4. Public listing at `/organizations` (M:3130 Directory).

Gaps: no verified-representative flag; no organization profile page (only a directory card); tenancy not built (`docs/GAP_REGISTER.md`); applicant status is only visible in `/participation`.

### J5. Mentorship

1. Mentor submits expertise and availability at `/mentorship` -> `POST /mentors` (M:11850; S:2213). Toast: "submitted for review".
2. Admin approves at `/admin` (`/admin/mentors/:id`, M:9744).
3. Mentee opens a mentor in `/mentors` or `/members/:username` and sends a request -> `POST /mentors/:id/request` (M:3769; S:2183).
4. Mentor accepts or declines on `/mentorship` -> `PATCH /mentorship/:id` (M:11860).

Gaps: no scheduling or calendar, no message thread tied to the request, no outcome follow-up; `decide()` can fail silently (M:11859).

### J6. Admin moderation

1. Member reports a post or comment -> `POST /reports` (M:2420; S:3643).
2. Moderator opens `/admin` -> reports (`GET /admin/reports`, M:9500; S:4331) and decides (`PATCH /admin/reports/:id`, S:4340).
3. Mute or community ban -> `POST /admin/moderation` (M:8386; `server/moderation.js:107`); lift via `/:id/lift` (moderation.js:209).
4. The restricted member sees the reason and appeal route in a toast (`usam:restricted`, M:359) and in settings (`/me/moderation`, M:4678); appeal `POST /me/moderation/:id/appeal` (M:4695). Admin handles `/admin/appeals` (M:8364).
5. Two-person approvals for manual activation and refunds (M:7752-7772). Audit log at `/admin/audit` (M:8223).

Gaps: group-scoped moderators and under-18 rules not built (ADM-06b); no bulk actions; no moderator queue SLA or saved replies; moderator sees a reduced tab set (M:8890).
