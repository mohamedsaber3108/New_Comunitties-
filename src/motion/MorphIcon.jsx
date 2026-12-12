/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";

// Swaps one icon for another with a spring (for example Join -> a check).
// Both icons stay in place; CSS turns one out and the other in with the
// spring curve, so the main chunk needs no animation library. `done` picks
// the icon. Decorative: the button label carries the meaning.
export function MorphIcon({ done, idle, doneIcon }) {
  return (
    <span className={`usam-morph${done ? " is-done" : ""}`} aria-hidden="true">
      <span className="usam-morph-icon usam-morph-idle">{idle}</span>
      <span className="usam-morph-icon usam-morph-done">{doneIcon}</span>
    </span>
  );
}
