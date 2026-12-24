// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { PREVIEW_MODE } from "../core.jsx";
import { SettingsFrame } from "./settings-frame.jsx";
import { ChangePasswordCard, MfaCard, SessionsCard } from "./settings.jsx";
import { PasskeysCard } from "./settings-passkeys.jsx";

export function SettingsSecurity() {
  return (
    <SettingsFrame section="security">
      {!PREVIEW_MODE && <ChangePasswordCard />}
      {!PREVIEW_MODE && <MfaCard />}
      {!PREVIEW_MODE && <PasskeysCard />}
      {!PREVIEW_MODE && <SessionsCard />}
    </SettingsFrame>
  );
}
