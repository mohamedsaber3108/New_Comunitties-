import React from "react";
import { LazyMotion } from "motion/react";

// Animation features load in a separate chunk after first paint.
const loadFeatures = () => import("./features.js").then((mod) => mod.default);

export function MotionProvider({ children }) {
  return <LazyMotion features={loadFeatures}>{children}</LazyMotion>;
}
