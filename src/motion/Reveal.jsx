/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { m } from "motion/react";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";

// Fades and rises once when scrolled into view. Props: `delay` (s), `as`
// (tag name), `axis` ("y" rise, default, or "x" slide along the inline axis,
// mirrored in RTL). Reduced tier: rendered at rest at once (no hidden start,
// no animation). Everything else is passed to the element.
export function Reveal({ children, delay = 0, as = "div", axis = "y", ...rest }) {
  const { slide, reduced, dir } = useMotionPrefs();
  const Tag = m[as] || m.div;
  const from = axis === "x" ? { opacity: 0, x: slide * dir } : { opacity: 0, y: slide };
  const to = axis === "x" ? { opacity: 1, x: 0 } : { opacity: 1, y: 0 };
  return (
    <Tag
      initial={reduced ? false : from}
      whileInView={reduced ? undefined : to}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: motionTokens.duration.page, delay, ease: motionTokens.ease.standard }}
      {...rest}
    >
      {children}
    </Tag>
  );
}
