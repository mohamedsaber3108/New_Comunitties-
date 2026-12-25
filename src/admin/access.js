// Admin console map: every section, its URL, its group and the lowest role
// that may open it. One source for the route guard, the sidebar, the Cmd+K
// palette and the old ?tab= redirects. Plain data and functions, no React.
// The server enforces the same rules on every API call regardless.

export const ROLE_RANK = { member: 0, moderator: 1, admin: 2, super_admin: 3 };

// Group ids in sidebar order. Labels are in main.jsx (adminNavGroups).
export const ADMIN_GROUPS = ["overview", "people", "communities", "content", "billing", "growth", "security", "settings"];

// [key, path, group, lowest role]. `key` is the old ?tab= value.
export const ADMIN_SECTIONS = [
  { key: "overview", path: "/admin", group: "overview", min: "admin" },
  { key: "analytics", path: "/admin/analytics", group: "overview", min: "admin" },
  { key: "health", path: "/admin/health", group: "overview", min: "admin" },
  { key: "users", path: "/admin/users", group: "people", min: "admin" },
  { key: "mentors", path: "/admin/people/mentors", group: "people", min: "admin" },
  { key: "organizations", path: "/admin/people/organizations", group: "people", min: "admin" },
  { key: "contact", path: "/admin/people/contact", group: "people", min: "admin" },
  { key: "communities", path: "/admin/communities", group: "communities", min: "admin" },
  { key: "content", path: "/admin/communities/groups", group: "communities", min: "admin" },
  { key: "challenges", path: "/admin/communities/challenges", group: "communities", min: "admin" },
  { key: "events", path: "/admin/communities/events", group: "communities", min: "admin" },
  { key: "checkin", path: "/admin/communities/checkin", group: "communities", min: "admin" },
  { key: "workflows", path: "/admin/communities/workflows", group: "communities", min: "admin" },
  { key: "contentqueue", path: "/admin/content", group: "content", min: "moderator" },
  { key: "contentrules", path: "/admin/content/rules", group: "content", min: "admin" },
  { key: "hubcontent", path: "/admin/content/pages", group: "content", min: "admin" },
  { key: "reports", path: "/admin/content/reports", group: "content", min: "moderator" },
  { key: "moderation", path: "/admin/content/moderation", group: "content", min: "moderator" },
  { key: "subscriptions", path: "/admin/billing", group: "billing", min: "admin" },
  { key: "payments", path: "/admin/billing/payments", group: "billing", min: "admin" },
  { key: "approvals", path: "/admin/billing/approvals", group: "billing", min: "admin" },
  { key: "plans", path: "/admin/billing/plans", group: "billing", min: "admin" },
  { key: "coupons", path: "/admin/billing/coupons", group: "billing", min: "admin" },
  { key: "revenue", path: "/admin/billing/revenue", group: "billing", min: "admin" },
  { key: "gateway", path: "/admin/billing/gateway", group: "billing", min: "super_admin" },
  { key: "offers", path: "/admin/growth/offers", group: "growth", min: "admin" },
  { key: "perks", path: "/admin/growth/perks", group: "growth", min: "admin" },
  { key: "cms", path: "/admin/growth/cms", group: "growth", min: "admin" },
  { key: "entities", path: "/admin/growth/content", group: "growth", min: "admin" },
  { key: "referrals", path: "/admin/growth/referrals", group: "growth", min: "admin" },
  { key: "digest", path: "/admin/growth/digest", group: "growth", min: "admin" },
  { key: "flags", path: "/admin/growth/flags", group: "growth", min: "admin" },
  { key: "broadcasts", path: "/admin/growth/broadcasts", group: "growth", min: "admin" },
  { key: "jobs", path: "/admin/ops/jobs", group: "security", min: "admin" },
  { key: "status", path: "/admin/ops/status", group: "security", min: "admin" },
  { key: "roles", path: "/admin/ops/roles", group: "security", min: "admin" },
  { key: "audit", path: "/admin/ops/audit", group: "security", min: "admin" },
  { key: "exports", path: "/admin/ops/exports", group: "security", min: "super_admin" },
  { key: "backups", path: "/admin/ops/backups", group: "security", min: "super_admin" },
  { key: "logs", path: "/admin/ops/logs", group: "security", min: "super_admin" },
  { key: "eventsummary", path: "/admin/ops/events", group: "security", min: "admin" },
  { key: "incidents", path: "/admin/ops/incidents", group: "security", min: "admin" },
  { key: "settings", path: "/admin/settings", group: "settings", min: "super_admin" },
];

// Page routes that are not tabs (the user detail page).
export const ADMIN_EXTRA_PATHS = ["/admin/users/:id", "/admin/communities/new", "/admin/communities/:id", "/admin/growth/content/:type/new", "/admin/growth/content/:type/:id", "/admin/growth/broadcasts/new", "/admin/growth/broadcasts/templates", "/admin/growth/broadcasts/:id"];

// Every admin URL pattern (src/routePaths.js reads this for the server).
export const ADMIN_PATHS = [...ADMIN_SECTIONS.map((s) => s.path), ...ADMIN_EXTRA_PATHS];

const BY_KEY = new Map(ADMIN_SECTIONS.map((s) => [s.key, s]));
const BY_PATH = new Map(ADMIN_SECTIONS.map((s) => [s.path, s]));

export const isStaffRole = (role) => (ROLE_RANK[role] || 0) >= ROLE_RANK.moderator;

export function canAccess(role, key) {
  const s = BY_KEY.get(key);
  return !!s && (ROLE_RANK[role] || 0) >= ROLE_RANK[s.min];
}

export const sectionByKey = (key) => BY_KEY.get(key) || null;
export const pathFor = (key) => BY_KEY.get(key)?.path || "/admin";

// The section a pathname belongs to (a trailing slash is fine).
export function sectionForPath(pathname) {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return BY_PATH.get(p) || null;
}

// Where a role lands on /admin: moderators work the reports queue.
export const defaultKey = (role) => ((ROLE_RANK[role] || 0) >= ROLE_RANK.admin ? "overview" : "reports");

// Old /admin?tab=x link -> new path. An unknown or forbidden tab falls back to
// the role's default section, as the single-page tab bar did.
export function legacyTabPath(role, tab) {
  return pathFor(canAccess(role, tab) ? tab : defaultKey(role));
}
