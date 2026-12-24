// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { PREVIEW_MODE } from "../core.jsx";
import { SettingsFrame } from "./settings-frame.jsx";
import { EmailVerificationCard, MyModerationCard, DataPrivacyCard } from "./settings.jsx";

export function SettingsAccount() {
  return (
    <SettingsFrame section="account">
      {!PREVIEW_MODE && <EmailVerificationCard />}
      {!PREVIEW_MODE && <MyModerationCard />}
      {!PREVIEW_MODE && <DataPrivacyCard />}
    </SettingsFrame>
  );
}
