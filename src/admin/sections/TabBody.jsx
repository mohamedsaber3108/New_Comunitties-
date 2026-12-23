/* eslint-disable react/prop-types */
// Re-export module: the section screens still live in src/main.jsx (they share
// dozens of helpers with the rest of the app), so each lazy section renders
// them through the bridge. Moving a screen out later only changes this file.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { adminDeps } from "../bridge.js";

export default function TabBody({ tab, setTab }) {
  const { AdminTabContent } = adminDeps();
  return <AdminTabContent tab={tab} setTab={setTab} />;
}
