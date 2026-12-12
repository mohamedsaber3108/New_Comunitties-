import { useReducedMotion } from "motion/react";
import { motionTokens } from "./motionTokens.js";

// Returns motion settings for the current user. Under reduced motion the
// distance is 0, so components fade only.
export function useMotionPrefs() {
  const reduced = Boolean(useReducedMotion());
  const rtl =
    typeof document !== "undefined" && document.documentElement.dir === "rtl";
  return {
    reduced,
    rtl,
    // Mirror horizontal motion in RTL.
    dir: rtl ? -1 : 1,
    rise: reduced ? 0 : motionTokens.distance.rise,
    slide: reduced ? 0 : motionTokens.distance.slide,
  };
}
