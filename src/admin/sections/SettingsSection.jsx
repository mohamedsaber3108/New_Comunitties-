// Settings (super_admin): a placeholder until the site-settings task lands.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { adminDeps } from "../bridge.js";

export default function SettingsSection() {
  const { useText, Empty } = adminDeps();
  const [, L] = useText();
  return (
    <Empty
      title={L("إعدادات الموقع قريبًا", "Site settings are coming soon")}
      body={L("ستظهر هنا إعدادات الموقع والشعار والألوان والروابط.", "Site name, logo, colours and links will be managed here.")}
    />
  );
}
