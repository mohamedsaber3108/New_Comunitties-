/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { LazyMotion } from "motion/react";

// Animation features load in a separate chunk after first paint.
const loadFeatures = () => import("./features.js").then((mod) => mod.default);

export function MotionProvider({ children }) {
  return <LazyMotion features={loadFeatures}>{children}</LazyMotion>;
}
