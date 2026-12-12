/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { AnimatePresence, m } from "motion/react";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";

// Swaps one icon for another with a spring (for example Join -> a check).
// `done` picks the icon. Decorative: the button label carries the meaning.
export function MorphIcon({ done, idle, doneIcon }) {
  const { reduced } = useMotionPrefs();
  const from = reduced ? { opacity: 0 } : { opacity: 0, scale: 0.4, rotate: -45 };
  return (
    <span className="usam-morph" aria-hidden="true">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={done ? "done" : "idle"}
          className="usam-morph-icon"
          initial={from}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          exit={from}
          transition={motionTokens.spring.snappy}
        >
          {done ? doneIcon : idle}
        </m.span>
      </AnimatePresence>
    </span>
  );
}
