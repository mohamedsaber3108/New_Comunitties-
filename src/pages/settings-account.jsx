// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { PREVIEW_MODE } from "../core.jsx";
import { SettingsFrame } from "./settings-frame.jsx";
import { InstallCard } from "./settings-device.jsx";
import { InviteLinkCard } from "./invite.jsx";
import { EmailVerificationCard, MyModerationCard, DataPrivacyCard } from "./settings.jsx";

export function SettingsAccount() {
  return (
    <SettingsFrame section="account">
      {!PREVIEW_MODE && <EmailVerificationCard />}
      {!PREVIEW_MODE && <MyModerationCard />}
      {!PREVIEW_MODE && <InviteLinkCard />}
      {!PREVIEW_MODE && <InstallCard />}
      {!PREVIEW_MODE && <DataPrivacyCard />}
    </SettingsFrame>
  );
}
