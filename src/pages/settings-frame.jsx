/* eslint-disable react/prop-types -- internal components, props documented above each one */
// The shell shared by every /settings/:section page: PageHeader, the section
// links (a nav, not tabs, because each section is its own address) and the
// section content. Each section is a separate lazy page file.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { Link } from "react-router-dom";
import { useApp, useText } from "../core.jsx";
import { AppHeading } from "./common.jsx";
import "../styles/settings-sections.css";

export const SETTINGS_SECTIONS = [
  ["profile", "الملف الشخصي", "Profile"],
  ["account", "الحساب", "Account"],
  ["security", "الأمان", "Security"],
  ["notifications", "الإشعارات", "Notifications"],
  ["privacy", "الخصوصية", "Privacy"],
  ["billing", "الفوترة", "Billing"],
];

const BLURB = {
  profile: ["اسمك وعنوانك المهني وصورتك ولغتك.", "Your name, headline, photo and language."],
  account: ["البريد الإلكتروني وحالة حسابك.", "Your email and the standing of your account."],
  security: ["كلمة المرور والتحقق بخطوتين وأجهزتك.", "Your password, two-step sign-in and devices."],
  notifications: ["كيف تصلك التحديثات.", "How updates reach you."],
  privacy: ["من يراك ومن يراسلك، وبياناتك.", "Who can see and message you, and your data."],
  billing: ["خطتك الحالية وفواتيرك.", "Your current plan and invoices."],
};

export function SettingsFrame({ section, children }) {
  const { lang } = useApp();
  const [t, L] = useText();
  const [ar, en] = BLURB[section];
  const [, secAr, secEn] = SETTINGS_SECTIONS.find((s) => s[0] === section);
  return (
    <>
      <AppHeading eyebrow={L("حسابك", "YOUR ACCOUNT")} title={`${t.settings} · ${lang === "ar" ? secAr : secEn}`} description={L(ar, en)} />
      <nav className="settings-nav" aria-label={L("أقسام الإعدادات", "Settings sections")}>
        <ul>
          {SETTINGS_SECTIONS.map(([key, a, e]) => (
            <li key={key}>
              <Link to={`/settings/${key}`} aria-current={key === section ? "page" : undefined} className={key === section ? "active" : ""}>
                {L(a, e)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="settings-section" data-section={section}>
        {children}
      </div>
    </>
  );
}
