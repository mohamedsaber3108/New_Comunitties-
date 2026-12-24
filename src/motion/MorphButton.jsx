/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { MorphIcon } from "./MorphIcon.jsx";
import { Burst } from "./Burst.jsx";

// A button whose icon morphs to a check when the action is done (for example
// Join -> Joined), with an optional confetti burst. It is a real <button>:
// keyboard, focus ring and label stay the same; the morph is decorative and
// the label text (`label` or `doneLabel`) carries the state for screen
// readers. Props: `done`, `label`, `doneLabel` (defaults to `label`), `idle`
// (icon node), `doneIcon` (icon node), `burst` (counter, see Burst; 0 = none),
// `pending` (sets aria-busy and disables), `className`; other props
// (onClick, type...) go to the button. Icon box is fixed, so nothing shifts.
// Reduced tier: no burst, and CSS removes the icon transition.
export function MorphButton({ done = false, label, doneLabel, idle, doneIcon, burst = 0, pending = false, className = "button", children, ...rest }) {
  return (
    <button type="button" className={`usam-morph-button ${className}`} disabled={pending} aria-disabled={pending} aria-busy={pending} data-done={done ? "true" : "false"} {...rest}>
      {children ?? (done ? (doneLabel ?? label) : label)}
      <MorphIcon done={done} idle={idle} doneIcon={doneIcon} />
      <Burst fire={burst} kind="confetti" />
    </button>
  );
}
