import React from "react";
import { PREVIEW_MODE } from "../core.jsx";
import { ProfileEditForm, AvatarCard } from "./common.jsx";
import { SettingsFrame } from "./settings-frame.jsx";

export function SettingsProfile() {
  return (
    <SettingsFrame section="profile">
      <ProfileEditForm part="profile" />
      {!PREVIEW_MODE && <AvatarCard />}
    </SettingsFrame>
  );
}
