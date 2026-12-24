import React from "react";
import { PREVIEW_MODE } from "../core.jsx";
import { ProfileEditForm } from "./common.jsx";
import { SettingsFrame } from "./settings-frame.jsx";
import { BlockedMembersCard } from "./settings.jsx";

export function SettingsPrivacy() {
  return (
    <SettingsFrame section="privacy">
      <ProfileEditForm part="privacy" />
      {!PREVIEW_MODE && <BlockedMembersCard />}
    </SettingsFrame>
  );
}
