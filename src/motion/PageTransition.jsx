/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { m } from "motion/react";
import { useLocation } from "react-router-dom";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";

// The path the app first loaded on. That page is not animated, so content
// paints at once (LCP).
const firstPath = typeof window === "undefined" ? "" : window.location.pathname;

// Fade plus small rise on a page change (250 ms site, 150 ms admin). Reduced
// tier: no animation. The app shell uses the CSS twin (.page-fade on <main>,
// see usePageFade in core.jsx), which needs no animation library in the main
// chunk; this component is the Motion version for lazy chunks.
export function PageTransition({ children }) {
  const { pathname } = useLocation();
  const { rise, reduced } = useMotionPrefs();
  const admin = pathname.startsWith("/admin");
  return (
    <m.div
      key={pathname}
      initial={reduced || pathname === firstPath ? false : { opacity: 0, y: rise }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{
        duration: admin
          ? motionTokens.duration.pageAdmin
          : motionTokens.duration.page,
        ease: motionTokens.ease.standard,
      }}
    >
      {children}
    </m.div>
  );
}
