# USAM Communities: Technical Report

USAM Communities is the community and moderation platform of the USAM product family. This report describes what is built, what is running in production, and what is still ahead. Every number comes from the repository and can be counted again. Where something is built but not switched on, the text says so.

## 1. Executive Summary

USAM Communities lets people join topic communities, post, comment, message each other, join events, apply for perks and book mentors. It gives staff a full admin dashboard to moderate content, manage members, plans, coupons and payments, and see how healthy each community is.

The platform is one web application with a React front end and a Node.js back end on a PostgreSQL database. It runs on a single Linux virtual machine behind a reverse proxy. It is deployed from a script that takes a database backup first, applies database migrations, switches to the new release, checks health, and rolls back on failure.

Key facts:

- 64 pull requests merged through review, 229 commits on the main branch.
- About 47,500 lines of code, of which about 11,200 are automated tests.
- 194 documented API endpoints, 52 data models, 13 database migrations, 21 admin panels.
- 55 test files holding about 390 automated test cases, run on every change.
- The current main version is live. Its health check reports the database as connected and the running version matches the code on main.
- Payments, paid-event checkout, Google sign-in and product analytics events are built and tested but not switched on. They wait for business decisions and outside accounts, not for engineering.

## 2. Product Overview

**Problem.** Young professionals, founders and students need a safe place to meet peers, find mentors and use partner offers. Community operators need tools to keep that place safe, fair and measurable, in Arabic and English, on phones as well as desktops.

**Solution.** One platform with public discovery pages, member features, and a staff dashboard that enforces roles. Moderation, audit and approvals are part of the product, not an afterthought.

**Target users.**

| User | What they do |
|---|---|
| Visitor | Browses communities, events, resources, pricing and help without an account |
| Member | Joins communities, posts, messages, registers for events, claims perks, books mentors |
| Moderator | Works the reports queue and applies moderation actions |
| Admin | Runs content, events, plans, coupons, users and analytics |
| Super admin | Grants roles, exports data, approves sensitive money actions |

**Main journeys.**

1. Visit, sign up, verify email, sign in, join a community, post and comment.
2. Find a member in the directory with filters, follow them, send a direct message.
3. Browse events, register, check in at the event.
4. Pick a plan, apply a promo code, check out. (Checkout is built and not switched on.)
5. A member reports a post. A moderator reviews it, mutes or bans, and the member can appeal.
6. An admin edits home-page content as a draft, previews it, publishes it, and can roll it back.

## 3. Feature Catalog

### Accounts and identity

| Feature | What it does | Value |
|---|---|---|
| Sign-up and sign-in | Password accounts with a neutral sign-up reply that does not reveal whether an email exists | Blocks account enumeration |
| Email verification and password reset | Single-use expiring links through a durable email queue | Verified members, safe recovery |
| Two-step sign-in (MFA) | Authenticator codes for staff, enforced by configuration in production | Protects admin power |
| Google sign-in | Standards-based sign-in built and tested against a stub | Faster sign-up once an account is set up (not switched on) |
| Sessions and settings | Session list, sign-out, profile, avatar, blocked members | Member control |
| Data export and account deletion | Members can export their data or delete the account; leftover personal data is purged after a hold period | Privacy duties met |

### Community and social

| Feature | What it does | Value |
|---|---|---|
| Communities | Topic communities with membership, feed, posts, comments, reactions, bookmarks | The core product |
| Member directory | Opt-in directory with filters (name, community, persona, sort) and cursor paging | Find the right people |
| Follow, block, direct messages | Live messaging with block rules and shared-community checks | Safe one-to-one contact |
| Notifications and preferences | In-app notifications, per-member preferences, live updates over a one-way event stream | Timely, controllable |
| Search | Bounded search over posts, members and communities, including Arabic text normalisation | Findability in two languages |
| Media uploads | Image uploads checked by content, not just file name | Blocks disguised files |
| Emoji picker | Built-in picker for posts and messages | Expression without outside tools |
| First-run tour | Short guided tour for new members | Faster activation |

### Events, challenges, mentors, perks

| Feature | What it does | Value |
|---|---|---|
| Events | Free and paid events, registration, check-in, cancellation with refunds | Community activity |
| Challenges | Challenges with submissions | Engagement |
| Mentorship | Mentor listing and mentor requests | Guidance for members |
| Perks and offers | Partner perks with applications and claims | Member benefit, partner value |
| Rooms, groups, partnerships | Curated rooms, groups, saved searches, partnership requests, organisation teams | Structured participation |

### Billing and commerce (built, not switched on)

| Feature | What it does | Value |
|---|---|---|
| Plans and pricing | Plan catalogue, pricing page, billing page | Revenue model ready |
| Checkout with promo codes | Idempotent checkout so a retry never charges twice; coupons with a server-side cap and price floor | Safe money handling |
| Payment adapter | Card payments through a payment provider adapter with signed webhooks, refunds and reconciliation, tested against a stub | Ready for live keys |
| Two-person approval | Refunds and manual activation need a second approver | Fraud and error control |

### Staff and administration (21 panels)

| Panel group | What it does | Value |
|---|---|---|
| Overview and analytics | Overview, analytics with a written KPI dictionary, community health baseline | Decisions from real data |
| Moderation | Reports queue, bans, mutes, notices, appeals; every action recorded | Safe community |
| People and roles | Users (suspend, reinstate, roles), role catalogue, audit log viewer | Accountability |
| Content | Content, CMS entries, feature flags, hub content with draft, preview, publish and rollback | Staff change content without a release |
| Events and perks | Event management, check-in, perks and offers, workflows for groups, rooms and partnerships | Day-to-day operations |
| Money | Plans, payments ledger, refunds, reconcile, coupons, approvals | Controlled finance |
| Operations | System status, in-app admin inbox, background jobs, export centre with a two-step code | Visible health, safe data export |
| Productivity | Command palette for fast navigation, grouped navigation, consistent loading, empty and error states | Speed and clarity |

### Experience and quality

Arabic and English with right-to-left layout, light and dark themes, self-hosted fonts, brand tokens and the official logo, a short landing intro, success animations, motion that respects the reduced-motion setting, shared dialog, tabs, toast and state components, a help section with links to other USAM products, and accessibility landmarks checked by an automated accessibility tool.

## 4. Development Journey

| Phase | What it delivered |
|---|---|
| Foundation | Data model, accounts, sessions, communities, posts, comments, messaging, admin shell, API documentation generated from code, deploy scripts for a Linux host |
| Core Product | Email queue, verification and reset, payments adapter, coupons, events, media, realtime stream, versioned database migrations, backups, retention jobs |
| Expansion | Second-approver rule, keyset paging for large lists, role catalogue, audit viewer, moderation (server and screens), admin status and inbox, KPI dictionary, export centre, community health, hub content editing, member filters, help section, first-run tour, emoji picker, command palette, shared UI components, event table with consent flag |
| Hardening | Staff MFA and shorter staff sessions, upload content checks, discount caps, insert-only audit trail, secret scanning, lint and accessibility gates, dependency scan gate, health endpoint with version, Arabic and right-to-left fixes, contrast fixes, navigation fixes, framework security update |
| Production | Release deployed with pre-deploy backup, migrations 0011 to 0013 applied, health and version verified, closeout checklist and remaining-work list kept in the repository |

The work moved in small pull requests. Of the 64 merged, many are follow-ups that fix points found in review, which shows the review loop working.

## 5. Enhancements & Changes

**UX.** Back button and admin tabs now live in the address bar. A "session ended" notice replaces silent failures. Official logo, brand tokens, glass header, landing intro, success animations and a second motion pass (dialog scale-in, list stagger, chart draw). A shared toast, loading, empty and error pattern. Rate-limit messages are readable.

**Performance.** Keyset paging replaced page-number paging on large queues and lists. Additional database indexes. Self-hosted fonts remove third-party font requests.

**Security.** Staff MFA, session revocation on role change, shorter staff sessions, neutral sign-up reply, upload content checks, two-person approval, discount cap, insert-only audit trail, only super admin can suspend an admin, step-up code for exports, secret scan over full history, dependency advisory gate, stricter font and content policy, react-router security update.

**Data.** Thirteen versioned migrations. Moderation tables, hub content versions, admin inbox acknowledgements, product events with a consent flag and retention window.

**Integrations.** Payment adapter, Google sign-in, SES or SMTP email, S3 storage, all optional and switched by configuration.

**Ops.** Health endpoint that reports database state and the running version. Dependency scan in CI. Pull request template with a definition of done. Closeout checklist, remaining-work list and verification commands kept in the repository.

## 6. Architecture

The system is a single deployable application ("modular monolith"). One Node.js process serves the API, the realtime stream, the background worker and the built web application. This keeps operation simple for the current scale.

```mermaid
flowchart LR
  B[Browser: React app, Arabic and English] -->|HTTPS| P[Reverse proxy: rate limits, body caps]
  P --> A[Node.js application: Express API]
  A --> DB[(PostgreSQL)]
  A --> FS[Media storage: local disk or object storage]
  A --> W[In-process worker: email queue, housekeeping]
  A --> S[Server-sent events: live updates]
  W --> E[Email provider: optional]
  A --> PAY[Payment provider: optional, off]
  A --> G[Google sign-in: optional, off]
  CI[CI: lint, build, tests, scans] --> R[Release]
  R --> A
```

Components:

- **Web application.** A single-page React app with pages for visitors, members and staff.
- **API.** Express routes under one versioned prefix, JSON only, one error format, request ids on every response.
- **Database layer.** Sequelize models and versioned migrations. Production uses PostgreSQL. SQLite is for development and tests only, and the app refuses to start in production on SQLite.
- **Worker.** A durable queue stored in the database. Failed jobs retry with growing delay and end as "dead" rows for inspection.
- **Housekeeping.** A daily job that removes expired sessions, tokens, old queue rows and old events, and purges deleted accounts after a hold period. The audit log is never deleted.

## 7. Technology Stack

| Technology | Why it fits |
|---|---|
| React 19 and Vite | Fast single-page front end with a quick build |
| React Router | Page routing with tabs held in the address |
| Node.js and Express 5 | One language across front and back, mature HTTP stack |
| PostgreSQL | Reliable transactions, indexes and dump-based backups |
| Sequelize | Models and queries with parameter binding |
| SQLite (dev and test only) | Fast local tests without a server |
| bcrypt-style password hashing | Slow hashing for stored passwords |
| Server-sent events | Simple one-way live updates, no extra service |
| Playwright and axe-core | Real browser tests and automated accessibility checks |
| Node built-in test runner | Fast server tests with no extra framework |
| ESLint with accessibility rules | Style and accessibility gate in CI |
| systemd and Nginx | Plain, well-understood process and proxy management |
| GitHub Actions | Automated checks on every change |

## 8. Infrastructure & Deployment

- **Hosting model.** A Linux virtual machine on a major cloud provider. A reverse proxy terminates HTTPS and applies rate limits and body-size caps. The application runs as a sandboxed system service and restarts on failure.
- **Containers.** Not used in production. A container file exists for local development only (a database service).
- **CI/CD.** Every pull request and every push to main runs: secret scan over full history, lint, production and preview builds, a check that the API documentation matches the router, server tests on SQLite and on PostgreSQL, shell script syntax checks, a dependency advisory gate, and then browser end-to-end tests.
- **Deploy flow.** A script builds the release, takes a database backup, applies migrations, switches a symbolic link to the new release, restarts, checks health, and rolls back automatically if the check fails.
- **Environments.** Local development, CI, and production. A separate staging host is not built yet (see Roadmap).
- **Backups.** A nightly logical database dump (14 days kept) and a dump before every deploy. Dumps are verified for corruption and kept with restricted permissions. Optional copy to private object storage.
- **Rollback.** Code rolls back instantly by switching the release link. Database changes are forward-only, so migrations are written to be additive. A restore script exists for the database.
- **Monitoring.** A per-minute health probe that restarts the service once after repeated failure, structured logs with request ids, and scripts for log-based alarms and instance alarms.

## 9. Data Model Overview

52 models. Main groups and links:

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

All primary keys are random unique ids. Uniqueness rules prevent duplicates, such as one follow per ordered pair.

## 10. Integrations & Third-party Services

| Service | Role | State |
|---|---|---|
| Payment provider (cards, signed webhooks, refunds, reconciliation) | Take payments | Built and tested against a stub. Not switched on. Needs live merchant keys |
| Email (SES or SMTP) | Verification, reset, notices | Built with a durable queue. Real delivery needs a verified sender and branded domain |
| Google sign-in | Sign-in option | Built and tested against a stub. Not switched on. Needs an OAuth client |
| Object storage | Media and backup copies | Optional driver built. Local disk by default |
| Cloud monitoring | Alarms from logs and instance metrics | Scripts built. Deployed by the owner |
| Other USAM products | Links from the help section and pages | Links only. Single sign-on and data sharing are not built |
| AI assistant | None | Not built. Owner decision pending |

## 11. Security & Data Protection

- **Authentication.** Passwords are hashed. Sessions are random opaque values; only their hash is stored. Cookies are HttpOnly, SameSite and Secure in production. There are no bearer tokens.
- **Roles.** Four levels: member, moderator, admin, super admin. The server checks the role on every route, so hiding a button is never the only guard. Tests cover the permission matrix.
- **Staff protection.** Production refuses to start without staff MFA enforcement (or an explicit recovery switch that logs a warning). Staff sessions end after a short idle time and a short total time. A role change revokes the target's sessions.
- **Request safety.** Same-origin check on every write, JSON-only bodies, length limits, per-IP and per-user rate limits, honeypot on the contact form, database errors never shown to users.
- **Money.** Idempotency keys on checkout, webhook signature checks, two-person approval for refunds and manual activation, discount cap and price floor.
- **Data handling.** Opt-in member directory, member data export, account deletion with a hold period then purge, retention windows on events, tokens and queue rows. Product events carry a consent flag and are off.
- **Audit.** Admin actions are written to an insert-only audit log that housekeeping never deletes.
- **Scanning.** A secret scanner runs over the full history on every change. A dependency advisory gate fails the build on high-severity issues in production dependencies. Lint includes accessibility rules.
- **Secrets.** Kept in environment configuration outside the code. The app validates required settings at start and refuses to run with unsafe combinations.

## 12. Performance & Scalability

- Lists use cursor ("keyset") paging, so cost does not grow with page depth. Other lists are capped.
- Extra indexes were added in a dedicated migration.
- Static assets and fonts are served from the same origin, with no third-party font calls.
- Live updates use one-way streams, which are light on the server.
- A load-test script and a data seeding script are in the repository. Results are not recorded as part of this report.
- **Limits, stated honestly.** Rate limiting and live-update fan-out run inside one process. This is correct for one instance. More instances need a shared store. There is no search engine; search is a bounded database query.

## 13. Quality & Engineering Practices

- **Tests.** 25 server test files and 30 browser test specs: 55 files, about 390 test cases counted from the source. Server tests run on both SQLite and PostgreSQL in CI.
- **Automated checks on every change.** Secret scan, lint with accessibility rules, builds, API documentation freshness, shell syntax, dependency advisories, browser tests with an accessibility scan.
- **Code review.** Every change goes through a pull request with a template that holds a definition of done. A reviewer approves before it moves on.
- **The gate.** CI green plus review. For anything that touches users, admin, money or data, three independent judges (security, engineering, product) also give a verdict, and the branch stays frozen while they review.
- **Documentation.** The API reference is generated from the router, and CI fails if it drifts. A closeout checklist and a remaining-work list are kept next to the code.

## 14. Scale of the Work

| Measure | Count |
|---|---|
| Merged pull requests | 64 |
| Commits on main | 229 |
| Lines of code (scripts, server, front end, styles, tests) | about 47,500 |
| Lines of test code | about 11,200 |
| Test files | 55 (25 server, 30 browser) |
| Test cases | about 390 |
| Database migrations | 13 |
| Data models | 52 |
| API endpoints | 194 |
| Admin panels | 21 |
| Page components (plus inline sign-in, sign-up, dashboard and jobs routes) | 22 |
| Server modules (excluding tests and migrations) | 34 |
| Browser spec files | 30 |
| Documentation files | 24 in docs, 20 in documentation |

This is a substantial build. It is not a prototype with a few screens. It has a full permission model, a money path with approvals and idempotency, a moderation system with appeals, a versioned database, a durable job queue, automated deploy with backup and rollback, and a CI pipeline that scans for secrets and vulnerable dependencies. The infrastructure is sized for one instance and is simple to run.

## 15. Key Facts at a Glance

| Fact | Value |
|---|---|
| Merged pull requests | 64 |
| Commits on main | 229 |
| API endpoints | 194 |
| Data models | 52 |
| Migrations | 13 |
| Admin panels | 21 |
| Test files / cases | 55 / about 390 |
| Lines of code | about 47,500 |
| Languages | Arabic and English, right-to-left and left-to-right |
| Roles | 4 |
| Payments | Built, not switched on |
| Product events | Built, not switched on |
| Production health | Reports ok, database connected, version matches main |

## 16. Current Status

**Production, with some features not switched on.** The community, messaging, events, perks, moderation and admin features are deployed. The health check and database migrations were verified on the live system. Most screens have not had a recorded manual walk-through in a browser on the live system, so that check is still open. Payments, paid checkout, Google sign-in and product events are built but not switched on, and real email delivery has not been verified.

## 17. Roadmap

Next steps, from the remaining-work list.

1. Owner browser walk-through of live screens, including signed-in admin screens and motion with reduced motion on and off.
2. Screen reader test with real assistive technology.
3. Motion follow-ups: no-replay test, feed and palette motion, performance measurement before and after.
4. Moderation for group admins and under-18 rules, once group content and an age field exist.
5. Further security steps: violation reports for the content policy, extra step-up checks for bulk actions once those exist, incident response note and key rotation rehearsal.
6. Test depth: real-count and Arabic screenshot tests, load and performance runs, realtime tests.
7. AI tools directory and rule-based moderation assist.
8. Owner decisions that unlock features: turning on product events, plan prices, live payments, wallet and points, organisation model, branded email domain and real email delivery, Google sign-in, off-host backups, a staging environment and an alert channel.

## 18. Technical Risks & Debt

- **Single instance.** Rate limits, live updates and the worker run in one process. Growth beyond one instance needs a shared store.
- **Large files.** The front end is mostly one very large file and the API mostly one very large file. This slows reviews and raises the cost of change. Splitting them is open work.
- **Forward-only migrations.** A code rollback does not undo schema changes. Migrations must stay additive.
- **No staging environment.** Releases go from CI to production, with a backup first.
- **Unverified live behaviour.** Many screens have passed automated tests only; live browser checks are pending.
- **Payments untested with a real provider.** Tested against a stub only.
- **Backups on the same host by default.** Off-host copies need owner setup.
- **Warning budget.** Lint allows a fixed number of existing warnings and fails on new ones.
- **Some older documents lag the code.** The generated API reference and closeout files are current. Some earlier narrative documents describe an earlier state.
