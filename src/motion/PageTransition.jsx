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

// Fade plus small rise on a page change. Faster in admin. For use inside
// AnimatePresence in later motion PRs; the app shell fade is CSS (.page-fade).
export function PageTransition({ children }) {
  const { pathname } = useLocation();
  const { rise } = useMotionPrefs();
  const admin = pathname.startsWith("/admin");
  return (
    <m.div
      key={pathname}
      initial={pathname === firstPath ? false : { opacity: 0, y: rise }}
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
