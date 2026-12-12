// App-wide motion (usePageFade in src/main.jsx). Card grids and list rows
// across the site reveal as they load or scroll in, and public card grids
// tilt on hover. Items that already stagger (.usam-stagger) are left out.
const lists = [
  "directory-grid",
  "resource-grid",
  "perks-grid",
  "pricing-grid",
  "stat-grid",
  "explore-grid",
  "notifications-list",
  "activity-list",
  "sessions-list",
  "faq-list",
  "dashboard-grid",
  "admin-content-grid",
  "moderation-list",
  "audit-list",
  "inbox-list",
  "flag-list",
  "skill-list",
  "perk-applications-list",
  "admin-challenge-list",
];
export const APP_REVEAL = [
  ...lists.map((c) => `.${c} > :not(.usam-stagger)`),
  ".page-hero > *",
  ".section-head",
  // Admin tables: rows rise in fast (admin timing), first 12 staggered.
  ".page-fade-admin tbody > tr",
].join(", ");

export const APP_TILT = ["directory-grid", "resource-grid", "perks-grid", "explore-grid", "persona-grid"]
  .map((c) => `.${c} > *`)
  .join(", ");
