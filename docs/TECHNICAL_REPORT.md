# USAM Communities: Technical Report (full platform)

USAM Communities is the community and moderation platform of the USAM product family. This report covers the whole platform as it exists in the code today. It is built from a full inventory of the repository, not from recent changes. Every number can be counted again from the code. Where something is built but not switched on, the text says so.

## 1. Executive Summary

USAM Communities lets people join topic communities, post, comment, message each other, join events, take part in challenges, apply for perks and book mentors. It gives staff an admin dashboard to moderate content, manage members, plans, coupons and payments, edit public content, and see how healthy each community is.

The platform is one web application. A React front end talks to a Node.js back end. Data lives in PostgreSQL. It runs on a single Linux virtual machine behind a reverse proxy. A deploy script takes a database backup first, applies database migrations, switches to the new release, checks health, and rolls back on failure.

Key facts:

- 65 pull requests merged through review. 231 commits on the main branch.
- About 47,500 lines of code, of which about 11,200 are automated tests.
- 194 documented API endpoints in 40 groups. 52 data models. 13 database migrations.
- 57 screens and pages, of which 21 are admin panels.
- 55 test files holding about 390 automated test cases. Nine automated checks run on every change.
- The current main version is live. Its health check reports the database as connected, and the running version matches the code on main.
- Payments, paid-event checkout, Google sign-in, real email delivery and product analytics events are built and tested but not switched on. They wait for business decisions and outside accounts, not for engineering.

## 2. System Inventory

All counts come from the code on the main branch. "How counted" says where.

| Area | Count | How counted |
|---|---|---|
| Deployable apps | 1 (one process serves web, API, live stream and worker) | One server entry point, one built web bundle |
| Screens and pages (routes) | 57 real routes, plus 2 redirects and 1 not-found route | Route declarations in the front-end router |
| Admin panels | 21 | Admin panel components in the front end |
| Shared UI components | 8 (dialog, tabs, tab panel, toast provider, success mark, loading, empty state, error state) | Exports of the shared UI file |
| API endpoints | 194 under one versioned prefix | Generated API reference, matches the router (CI checks this) |
| API groups | 40 sections in the reference | Section headings of the reference |
| Server modules | 34 (including 2 test helpers) | Files in the server folder, excluding tests and migrations |
| Data models (tables) | 52 | Model definitions in the database module |
| Migrations | 13 | Files in the migrations folder |
| Integrations | 5 (payments, email, Google sign-in, object storage, cloud monitoring) | Server modules and deploy scripts; all optional |
| Background job kinds | 1 (durable email queue with retry) | Registered handlers in the job module |
| Scheduled tasks | 3 (payment maintenance, notification digests, housekeeping) | Registered scheduled tasks at server start |
| Realtime channels | 1 (one-way server-sent event stream) | Stream endpoint |
| Deploy and ops files | 17 in the deploy folder, 6 helper scripts | File lists |
| Automated CI checks | 9 in 3 jobs | Workflow file (see section 8) |
| Test files | 55 (25 server, 30 browser) | File lists |
| Test cases | about 390 (260 server, 130 browser) | Test declarations in those files |
| Languages | 2 (Arabic and English), right-to-left and left-to-right | Dictionaries and layout rules |

## 3. Product Overview

**Problem.** Young professionals, founders and students need a safe place to meet peers, find mentors and use partner offers. Community operators need tools to keep that place safe, fair and measurable, in Arabic and English, on phones as well as desktops.

**Solution.** One platform with public discovery pages, member features, and a staff dashboard that enforces roles. Moderation, audit and approvals are part of the product from the start.

**Target users and roles.**

| User | What they can do |
|---|---|
| Visitor | Browse communities, events, resources, pricing, help and legal pages without an account |
| Member | Join communities, post, comment, react, bookmark, message, follow, register for events, join challenges, claim perks and offers, request mentors, manage own settings, export or delete own data |
| Moderator | Work the reports queue, apply bans, mutes and notices, decide appeals |
| Admin | Run content, events, plans, coupons, perks, groups, rooms, users and analytics, publish home-page content, view audit and system status |
| Super admin | Everything above, plus grant roles, export data with a second step, suspend admins, and approve sensitive money actions |

**Main journeys.**

1. Visit, sign up, verify email, sign in, join a community, post and comment.
2. Find a member in the directory with filters, follow them, send a direct message.
3. Browse events, register, show a ticket, check in at the event.
4. Pick a plan, apply a promo code, check out. (Checkout is built and not switched on.)
5. A member reports a post. A moderator reviews it, mutes or bans, and the member can appeal.
6. An admin edits home-page content as a draft, previews it, publishes it, and can roll it back.

## 4. Feature Catalog

### 4.1 Accounts and identity (screens: sign in, sign up, forgot password, reset password, verify email, settings, access denied)

| Feature | What it does | Value |
|---|---|---|
| Sign-up and sign-in | Password accounts with a neutral sign-up reply that does not reveal whether an email exists | Blocks account enumeration |
| Email verification and password reset | Single-use expiring links through a durable email queue; the web app confirms with a POST so mail scanners cannot use up the link | Verified members, safe recovery |
| Account lockout | Ten failed sign-ins lock the account for a short period | Slows guessing |
| Two-step sign-in (MFA) | Authenticator codes with recovery codes; enforced for staff in production | Protects admin power |
| Google sign-in | Standards-based sign-in, tested against a stub | Faster sign-up once an account is set up (built, not yet enabled) |
| Sessions and settings | Session list, sign-out one or all, change password, profile, avatar, notification preferences, blocked members | Member control |
| Data export and account deletion | Members export their data or delete the account; leftover personal data is purged after a hold period | Privacy duties met |

### 4.2 Community and social (screens: home, communities, community page, explore, feed, post page, members, member profile, search, saved, activity, messages, thread, notifications)

| Feature | What it does | Value |
|---|---|---|
| Communities | Topic communities with join and leave, feed, posts, comments, reactions, bookmarks | The core product |
| Member directory | Opt-in directory with filters (name, community, persona, sort) and cursor paging | Find the right people |
| Follow, block, direct messages | Messaging with block rules, shared-community checks and read marks | Safe one-to-one contact |
| Notifications | In-app notifications, read and read-all, per-member preferences, hourly email digests, live updates over a one-way event stream | Timely and controllable |
| Search and saved searches | Bounded search over posts, members and communities, including Arabic text normalisation; saved searches behind a flag | Findability in two languages |
| Activity feed | Personal activity list | Orientation |
| Media uploads | Image uploads checked by content, not by file name; owner delete | Blocks disguised files |
| Emoji picker | Built-in picker for posts and messages | Expression without outside tools |
| First-run tour | Short guided tour for new members | Faster activation |

### 4.3 Programs: events, challenges, mentors, perks (screens: programs, events, event page, my events, challenges, challenge page, my submissions, mentorship, mentors, offers, perks, opportunities, participation)

| Feature | What it does | Value |
|---|---|---|
| Events | Free and paid events, registration, ticket, check-in, cancellation with refunds | Community activity |
| Challenges | Challenges with member submissions and staff review | Engagement |
| Mentorship | Mentor listing, mentor sign-up, requests and answers | Guidance for members |
| Perks and offers | Partner perks with applications, offers with claims | Member benefit, partner value |
| Participation page | One signed-in page for groups, rooms and related requests | One place to see participation |

### 4.4 Structure: organisations, groups, rooms, partnerships (screens: organizations, new organization, partners, rooms)

| Feature | What it does | Value |
|---|---|---|
| Organisations | Create an organisation, invite a team, change roles, see organisation analytics | Partner and team use |
| Groups and chapters | Join and leave groups, admin-created groups | Local and topic structure |
| Curated rooms | Rooms with applications that staff approve | Quality-controlled spaces |
| Partnership requests | Request form behind a flag, staff review | Business growth |

### 4.5 Billing and commerce (screens: pricing, checkout, billing; built, not yet enabled)

| Feature | What it does | Value |
|---|---|---|
| Plans and pricing | Plan catalogue edited by admins without a release | Revenue model ready |
| Checkout with promo codes | Idempotent checkout so a retry never charges twice; coupons with a server-side cap and price floor | Safe money handling |
| Payment adapter | Card payments through a provider adapter with signed webhooks, refunds and reconciliation, tested against a stub | Ready for live keys |
| Two-person approval | Refunds and manual activation need a second approver | Fraud and error control |

### 4.6 Public and information pages

Landing page with short intro, about, how it works, FAQ, resources and resource pages, guidelines, contact form with spam trap, help section with links to other USAM products, privacy, terms, refund policy and accessibility statement. A content preview page lets staff see draft hub content before publishing.

### 4.7 Staff and administration (21 panels, 71 admin endpoints)

| Panel group | What it does | Value |
|---|---|---|
| Overview and analytics | Overview, analytics with a written KPI dictionary, community health baseline, system health | Decisions from real data |
| Moderation | Reports queue, bans, mutes, notices, appeals; every action recorded | Safe community |
| People and roles | Users (suspend, reinstate, roles), role catalogue, audit log viewer | Accountability |
| Content | Content, CMS entries, feature flags, hub content with draft, preview, publish and rollback | Staff change content without a release |
| Events and perks | Event management, check-in, perks and offers, workflows for groups, rooms, mentors, organisations, partnerships | Day-to-day operations |
| Money | Plans, payments ledger, refunds, reconcile, coupons, approvals | Controlled finance |
| Operations | System status, in-app admin inbox, background job and outbox view with retry, export centre with a two-step code | Visible health, safe data export |
| Productivity | Command palette, grouped navigation, consistent loading, empty and error states, tabs held in the address | Speed and clarity |

### 4.8 Experience, design and localisation

- **Languages.** Arabic and English. Right-to-left layout is switched by the document direction. User text uses automatic direction so mixed text renders correctly.
- **Design system.** CSS design tokens for colour, spacing, type and motion; light and dark themes (the first visit follows the device setting); official logo and brand marks; self-hosted fonts for Latin and Arabic with their licences kept in the repository.
- **Motion.** A shared motion token file, a short landing intro, success animations, dialog and list motion. All motion honours the reduced-motion setting, and the reduced-transparency setting is handled too.
- **Responsiveness.** 25 media-query blocks in the style sheet, covering narrow phones, tablets and wide screens, plus a touch-pointer rule.
- **State management.** Plain React hooks, with a few small React contexts (for example the toast provider). No external state library.
- **Accessibility.** Page landmarks, focus handling in dialogs, keyboard-operable tabs, contrast checks and an automated accessibility scan in the browser tests.

## 5. Development Journey

| Phase | What it delivered |
|---|---|
| Foundation | Data model, accounts, sessions, communities, posts, comments, messaging, admin shell, API documentation generated from code, deploy scripts for a Linux host |
| Core Product | Email queue, verification and reset, payments adapter, coupons, events, media, realtime stream, versioned database migrations, backups, retention jobs, notification digests |
| Expansion | Second-approver rule, keyset paging for large lists, role catalogue, audit viewer, moderation (server and screens), admin status and inbox, KPI dictionary, export centre, community health, hub content editing, member filters, help section, first-run tour, emoji picker, command palette, shared UI components, event table with consent flag |
| Hardening | Staff MFA and shorter staff sessions, upload content checks, discount caps, insert-only audit trail, secret scanning, lint and accessibility gates, dependency scan gate, health endpoint with version, Arabic and right-to-left fixes, contrast fixes, navigation fixes, framework security update |
| Production | Release deployed with pre-deploy backup, migrations 0011 to 0013 applied, health and version verified, closeout checklist and remaining-work list kept in the repository |

The work moved in small pull requests. Many of the 65 merged are follow-ups that fix points found in review, which shows the review loop working.

## 6. Enhancements & Changes

**UX.** Back button and admin tabs live in the address bar. A "session ended" notice replaces silent failures. Official logo, brand tokens, glass header, landing intro, success animations and a second motion pass (dialog scale-in, list stagger, chart draw). A shared toast, loading, empty and error pattern. Readable rate-limit messages.

**Performance.** Keyset paging replaced page-number paging on large queues and lists. Extra database indexes. Self-hosted fonts remove third-party font requests.

**Security.** Staff MFA, session revocation on role change, shorter staff sessions, neutral sign-up reply, upload content checks, two-person approval, discount cap, insert-only audit trail, only super admin can suspend an admin, step-up code for exports, secret scan over full history, dependency advisory gate, stricter font and content policy, router security update.

**Data.** Thirteen versioned migrations. Moderation tables, hub content versions, admin inbox acknowledgements, product events with a consent flag and a retention window.

**Integrations.** Payment adapter, Google sign-in, SES or SMTP email, S3 storage, all optional and switched by configuration.

**Ops.** Health endpoint that reports database state and the running version. Dependency scan in CI. Pull request template with a definition of done. Closeout checklist, remaining-work list and verification commands kept in the repository.

## 7. Architecture

The system is a single deployable application (a modular monolith). One Node.js process serves the API, the realtime stream, the background worker and the built web application. This keeps operation simple at the current scale.

```mermaid
flowchart LR
  B[Browser: React app, Arabic and English] -->|HTTPS| P[Reverse proxy: TLS, rate limits, body caps]
  P --> A[Node.js application: Express API]
  A --> DB[(PostgreSQL)]
  A --> FS[Media storage: local disk or object storage]
  A --> W[In-process worker: email queue, 3 scheduled tasks]
  A --> S[Server-sent events: live updates]
  W --> E[Email provider: optional]
  A --> PAY[Payment provider: optional, off]
  A --> G[Google sign-in: optional, off]
  CI[CI: secret scan, lint, builds, tests, advisories, browser tests] --> R[Release]
  R --> A
```

How the parts are wired:

- **Web application.** A single-page React app. The browser calls the API with JSON over HTTPS using a session cookie. No bearer tokens are used.
- **API.** Express routes under one versioned prefix, JSON only, one error format, a request id on every response.
- **Database layer.** Sequelize models and versioned migrations. Production uses PostgreSQL. SQLite is for development and tests only, and the app refuses to start in production on SQLite.
- **Worker.** A durable queue stored in the database. Failed jobs retry with growing delay and end as "dead" rows that admins can inspect and retry.
- **Scheduled tasks.** Payment maintenance (every 15 minutes), notification digests (hourly) and housekeeping (daily). Housekeeping removes expired sessions, tokens, old queue rows and old events, and purges deleted accounts after a hold period. The audit log is never deleted.
- **Live updates.** One server-sent event stream for signed-in members.

## 8. Technology Stack

| Technology | Why it fits |
|---|---|
| React 19 and Vite | Fast single-page front end with a quick build |
| React Router | Page routing with tabs held in the address |
| Lucide icons | Small consistent icon set |
| Node.js and Express 5 | One language across front and back, mature HTTP stack |
| PostgreSQL | Reliable transactions, indexes and dump-based backups |
| Sequelize | Models and queries with parameter binding |
| SQLite (dev and test only) | Fast local tests without a server |
| bcryptjs | Slow hashing for stored passwords |
| Cookie parser | Session cookie handling |
| AWS SDK for S3 and SES, Nodemailer (optional) | Object storage and email delivery |
| Server-sent events | Simple one-way live updates, no extra service |
| Playwright and axe-core | Real browser tests and automated accessibility checks |
| Node built-in test runner | Fast server tests with no extra framework |
| ESLint with React, hooks and accessibility rules | Style and accessibility gate in CI |
| systemd and Nginx | Plain, well-understood process and proxy management |
| GitHub Actions | Automated checks on every change |

## 9. Infrastructure & Deployment

- **Hosting model.** A Linux virtual machine on a major cloud provider. A reverse proxy terminates HTTPS and applies rate limits and body-size caps. Scripts exist for first setup, enabling HTTPS and installing next to other sites on the same machine. The application runs as a sandboxed system service and restarts on failure. A process-manager configuration is also kept.
- **Containers.** Not used in production. A compose file exists for local development only (a database service).
- **CI/CD.** Nine checks in three jobs on every pull request and every push to main:
  - Job "secrets": secret scan over the full history (1 check).
  - Job "verify": lint with accessibility rules and a warning cap; production and preview builds; API documentation matches the router; server tests on SQLite; server tests on PostgreSQL; shell script syntax; dependency advisories at high severity or above (7 checks).
  - Job "e2e": browser end-to-end tests on a production build with an accessibility scan (1 check, runs after the other two pass).
- **Deploy flow.** A script builds the release, takes a database backup, applies migrations, switches a symbolic link to the new release, restarts, checks health, and rolls back automatically if the check fails. A validation script checks the deploy setup.
- **Environments.** Local development, CI, and production. A staging host is not built yet (see Roadmap).
- **Backups.** A nightly logical database dump (14 days kept) and a dump before every deploy. Dumps are verified and kept with restricted permissions. Optional copy to private object storage. A restore script exists.
- **Rollback.** Code rolls back instantly by switching the release link. Database changes are forward-only, so migrations are written to be additive.
- **Monitoring and logging.** A per-minute health probe that restarts the service once after repeated failure, structured logs with request ids, a cloud agent configuration, and scripts for log-based and instance alarms. The alarms and agent are set up by the owner on the host.
- **Security scanning.** Secret scan on history, dependency advisory gate, lint with accessibility rules. A dependency scan test also runs with the server tests.

## 10. Data Model Overview

52 models and 13 migrations. Main groups and links:

| Group | Entities | Relationships |
|---|---|---|
| Identity | User, Session, VerificationToken, NotificationPreference | A user has many sessions and tokens |
| Community | Community, Membership, Post, Comment, Reaction, Bookmark, MediaAsset | A member joins many communities; posts belong to a community and author |
| Social | Follow, Block, Conversation, Message, Notification, SavedSearch | One conversation per pair of users |
| Programs | Event, Registration, Challenge, Submission, Mentor, MentorRequest, Offer, Claim, Perk, PerkApplication | One registration per user and event; one claim per user and offer |
| Structure | Group, GroupMembership, Room, RoomApplication, Organization, OrganizationMember, Partnership | Organisations own members and partnerships |
| Money | Plan, Subscription, PaymentAttempt, Coupon, CouponRedemption, WebhookEvent, ApprovalRequest | A subscription has payment attempts; refunds need an approval |
| Moderation | Report, ModerationAction, ModerationAppeal, AuditLog | Reports lead to actions; actions can be appealed; audit is insert-only |
| Admin and content | FeatureFlag, CmsEntry, HubContentVersion, AdminInboxAck, ContactRequest, ProductEvent, OutboxMessage | Content versions allow rollback; the outbox holds queued jobs |

- **Keys.** All primary keys are random unique ids. Uniqueness rules prevent duplicates, such as one follow per ordered pair.
- **Migrations.** Baseline, performance indexes, staff MFA, paid events, media assets, coupons, approval requests, insert-only audit, admin inbox acknowledgements, moderation, hub content versions, product events, and a product-event day key.
- **Caching.** No cache layer. Reads go to the database, helped by indexes and capped, keyset-paged lists.
- **Storage.** Media on local disk by default, with an optional object-storage driver.

## 11. Integrations & Third-party Services

| Service | Role | State |
|---|---|---|
| Payment provider (cards, signed webhooks, refunds, reconciliation) | Take payments | Built and tested against a stub. Built, not yet enabled. Needs live merchant keys |
| Email (SES or SMTP) | Verification, reset, notices, digests | Built with a durable queue. Real delivery needs a verified sender and branded domain |
| Google sign-in | Sign-in option | Built and tested against a stub. Built, not yet enabled. Needs an OAuth client |
| Object storage | Media and backup copies | Optional driver built. Local disk by default |
| Cloud monitoring | Alarms from logs and instance metrics | Scripts built. Set up by the owner |
| Other USAM products | Links from the help section and pages | Links only. Single sign-on and data sharing are not built |
| SMS and mobile push | None | Not built |
| AI assistant | None | Not built. Owner decision pending |

**Wiring.** The browser calls the API. The API talks to the database, the storage driver, the email queue and, when switched on, the payment provider. The provider calls back through a signed webhook. Everything outside the database is optional and chosen by configuration.

## 12. Security & Data Protection

- **Authentication.** Passwords are hashed. Sessions are random opaque values; only their hash is stored. Cookies are HttpOnly, SameSite and Secure in production. There are no bearer tokens.
- **Roles.** Four levels: member, moderator, admin, super admin. The server checks the role on every route, so hiding a button is never the only guard. Tests cover the permission matrix.
- **Staff protection.** Production refuses to start without staff MFA enforcement (or an explicit recovery switch that logs a warning). Staff sessions end after a short idle time and a short total time. A role change revokes the target's sessions.
- **Request safety.** Same-origin check on every write, JSON-only bodies, length limits, per-IP and per-user rate limits, honeypot on the contact form, database errors never shown to users.
- **Money.** Idempotency keys on checkout, webhook signature checks, two-person approval for refunds and manual activation, discount cap and price floor. Prices always come from the plan record, never from the client.
- **Data handling.** Opt-in member directory, member data export, account deletion with a hold period then purge, retention windows on events, tokens and queue rows. Product events carry a consent flag and are off.
- **Audit.** Admin actions are written to an insert-only audit log that housekeeping never deletes.
- **Scanning.** A secret scanner runs over the full history on every change. A dependency advisory gate fails the build on high-severity issues in production dependencies. Lint includes accessibility rules.
- **Secrets.** Kept in environment configuration outside the code. The app validates required settings at start and refuses to run with unsafe combinations.

## 13. Performance & Scalability

- Lists use cursor ("keyset") paging, so cost does not grow with page depth. Other lists are capped (feed 30 items, search 10 per type).
- Extra indexes were added in a dedicated migration.
- Static assets and fonts are served from the same origin, with no third-party font calls.
- Live updates use one-way streams, which are light on the server.
- A load-test script and a data seeding script are in the repository. Results are not recorded in this report.
- **Limits.** Rate limiting and live-update fan-out run inside one process. This is correct for one instance. More instances need a shared store. There is no search engine; search is a bounded database query.

## 14. Quality & Engineering Practices

- **Tests.** 25 server test files (about 260 cases) and 30 browser specs (about 130 cases). Server tests run on both SQLite and PostgreSQL in CI. Areas covered include permissions, security, payments, coupons, moderation, events, exports, media, MFA, Google sign-in, realtime, hub content, member filters, configuration and dependency scanning. Browser specs cover the member journey, admin screens, moderation, messaging, motion, brand, fonts, contrast, accessibility and the command palette.
- **Automated checks on every change.** The nine checks listed in section 9.
- **Code review.** Every change goes through a pull request with a template that holds a definition of done. A reviewer approves before it moves on.
- **The gate.** CI green plus review. For anything that touches users, admin, money or data, three independent judges (security, engineering, product) also give a verdict, and the branch stays frozen while they review.
- **Documentation.** The API reference is generated from the router, and CI fails if it drifts. A closeout checklist, a remaining-work list and verification commands are kept next to the code.

## 15. Scale of the Work

| Measure | Count |
|---|---|
| Merged pull requests | 65 |
| Commits on main | 231 |
| Lines of code (scripts, server, front end, styles, tests) | about 47,500 |
| Lines of test code | about 11,200 |
| Front-end source (main app, shared UI, style sheet) | about 13,400, 350 and 6,100 lines |
| Server source (API entry, database, payments) | about 4,700, 1,400 and 800 lines |
| Test files | 55 (25 server, 30 browser) |
| Test cases | about 390 |
| Database migrations | 13 |
| Data models | 52 |
| API endpoints | 194 |
| Screens and pages | 57 routes, 21 admin panels |
| Server modules (excluding tests and migrations) | 34 |
| Documentation files | 24 in docs and 20 in documentation, plus a planning blueprint folder |

This is a substantial build, not a prototype with a few screens. It has a full permission model, a money path with approvals and idempotency, a moderation system with appeals, a versioned database, a durable job queue, scheduled maintenance, automated deploy with backup and rollback, and a CI pipeline that scans for secrets and vulnerable dependencies. The infrastructure is sized for one instance and is simple to run.

## 16. Key Facts at a Glance

| Fact | Value |
|---|---|
| Merged pull requests | 65 |
| Commits on main | 231 |
| API endpoints | 194 (123 member and public, 71 admin) |
| Data models | 52 |
| Migrations | 13 |
| Screens | 57 routes, 21 admin panels |
| Scheduled tasks | 3 |
| CI checks | 9 |
| Test files / cases | 55 / about 390 |
| Lines of code | about 47,500 |
| Languages | Arabic and English, right-to-left and left-to-right |
| Roles | 4 |
| Payments | Built, not yet enabled |
| Product events | Built, not yet enabled |
| Production health | Reports ok, database connected, version matches main |

## 17. Current Status

**Production, with some features not switched on.** The community, messaging, events, perks, moderation and admin features are deployed. The health check and database migrations were verified on the live system. Most screens have not had a recorded manual walk-through in a browser on the live system, so that check is still open. Payments, paid checkout, Google sign-in and product events are built but not switched on, and real email delivery has not been verified. No pull request is open and no branch holds unmerged feature work.

## 18. Roadmap

Next steps, from the remaining-work list.

1. Owner browser walk-through of live screens, including signed-in admin screens and motion with reduced motion on and off.
2. Screen reader test with real assistive technology.
3. Motion follow-ups: no-replay test, feed and palette motion, performance measurement before and after.
4. Moderation for group admins and under-18 rules, once group content and an age field exist.
5. Further security steps: violation reports for the content policy, extra step-up checks for bulk actions once those exist, incident response note and key rotation rehearsal.
6. Test depth: real-count and Arabic screenshot tests, load and performance runs, realtime tests.
7. AI tools directory and rule-based moderation assist.
8. Owner decisions that unlock features: turning on product events, plan prices, live payments, wallet and points, organisation model, branded email domain and real email delivery, Google sign-in, off-host backups, a staging environment and an alert channel.

## 19. Technical Risks & Debt

- **Single instance.** Rate limits, live updates and the worker run in one process. Growth beyond one instance needs a shared store.
- **Large files.** The front end is mostly one very large file and the API mostly one very large file. This slows reviews and raises the cost of change. Splitting them is open work.
- **Forward-only migrations.** A code rollback does not undo schema changes. Migrations must stay additive.
- **No staging environment.** Releases go from CI to production, with a backup first.
- **Unverified live behaviour.** Many screens have passed automated tests only; live browser checks are pending.
- **Payments untested with a real provider.** Tested against a stub only.
- **Backups on the same host by default.** Off-host copies need owner setup.
- **No cache layer.** Reads go to the database. Fine at present scale.
- **Warning budget.** Lint allows a fixed number of existing warnings and fails on new ones.
- **Some older documents lag the code.** The generated API reference and closeout files are current. Some earlier narrative documents describe an earlier state.
