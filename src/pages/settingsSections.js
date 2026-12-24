// The sections of /settings/:section and the old ?tab= values, as plain data
// (no React), so a server test can check the mapping.
export const SETTINGS_SECTION_KEYS = ["profile", "account", "security", "notifications", "privacy", "billing"];
// Old deep links: /settings?tab=<old value> lands on the section that holds it.
export const LEGACY_TAB = {
  moderation: "account",
  email: "account",
  verify: "account",
  data: "account",
  mfa: "security",
  security: "security",
  password: "security",
  sessions: "security",
  notifications: "notifications",
  preferences: "notifications",
  privacy: "privacy",
  blocked: "privacy",
  billing: "billing",
  profile: "profile",
};

export function sectionForTab(tab) {
  return LEGACY_TAB[String(tab || "").toLowerCase()] || "profile";
}

