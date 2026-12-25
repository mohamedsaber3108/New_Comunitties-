// Sign-in flow rules that need no React: where a visitor lands after signing
// in, and which paths count as a safe return target.

export const STAFF_ROLES = ["moderator", "admin", "super_admin"];
export const isStaff = (user) => STAFF_ROLES.includes(user?.role);

// A same-site path to return to, or null. Refuses "//host", "/\\host" (browsers
// treat a backslash like a slash), control characters, and the auth pages.
export function explicitReturnPath(from) {
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//")) return null;
  for (const c of from) {
    const code = c.charCodeAt(0);
    if (c === "\\" || code < 32 || code === 127) return null;
  }
  if (/^\/(login|signup|forgot-password|reset-password|verify-email)(?![\w-])/.test(from)) return null;
  return from;
}

// Same as before this module existed: a safe path or /home.
export const safeReturnPath = (from) => explicitReturnPath(from) || "/home";

// The page to open after sign-in. A page the visitor asked for wins; with
// none, staff land on /admin, new members on /welcome and other members on
// /home. `user` and `onboarding` are what the login answer returned.
export function landingFor(user, from, onboarding) {
  const asked = explicitReturnPath(from);
  if (asked) return asked;
  if (isStaff(user)) return "/admin";
  // A new member opens the welcome wizard once (onboarding.pending, from the server).
  return onboarding?.pending ? "/welcome" : "/home";
}

// True when the previous history entry is a page of this app (react-router
// keeps an index in history.state), so navigate(-1) cannot leave the site.
export function canGoBackInApp(historyState) {
  return Number(historyState?.idx) > 0;
}
