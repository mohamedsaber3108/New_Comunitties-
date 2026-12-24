// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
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
