/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { m } from "motion/react";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";

// Fades and rises once when scrolled into view.
export function Reveal({ children, delay = 0, as = "div", ...rest }) {
  const { slide } = useMotionPrefs();
  const Tag = m[as] || m.div;
  return (
    <Tag
      initial={{ opacity: 0, y: slide }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: motionTokens.duration.page, delay, ease: motionTokens.ease.standard }}
      {...rest}
    >
      {children}
    </Tag>
  );
}
