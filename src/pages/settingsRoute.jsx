// Routing for /settings and /settings/:section. Plain module (not lazy): it only
// picks which lazy section page to draw. The six pages are separate files.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { NotFound } from "../core.jsx";
import { sectionForTab } from "./settingsSections.js";
import { SettingsProfile, SettingsAccount, SettingsSecurity, SettingsNotifications, SettingsPrivacy, SettingsBilling } from "./lazyPages.jsx";

const PAGES = {
  profile: SettingsProfile,
  account: SettingsAccount,
  security: SettingsSecurity,
  notifications: SettingsNotifications,
  privacy: SettingsPrivacy,
  billing: SettingsBilling,
};

// /settings -> /settings/profile (or the section the old ?tab= names). The
// query string stays, so /settings?tab=moderation still opens the appeal card.
export function SettingsRedirect() {
  const { search, hash } = useLocation();
  const section = sectionForTab(new URLSearchParams(search).get("tab"));
  return <Navigate to={`/settings/${section}${search}${hash}`} replace />;
}

export function SettingsSection() {
  const { section } = useParams();
  const Page = PAGES[section];
  if (!Page) return <NotFound />;
  return <Page />;
}
