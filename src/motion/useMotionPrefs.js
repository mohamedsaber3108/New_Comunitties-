import { forcedReduced, useMedia, useMotionTier } from "./useDeviceTier.js";
import { motionTokens } from "./motionTokens.js";

// Returns motion settings for the current user. Under reduced motion the
// distance is 0, so components fade only. Plain matchMedia (no library), so
// the main chunk can use it without pulling in Motion.
export function useMotionPrefs() {
  const reduced = useMedia("(prefers-reduced-motion: reduce)") || forcedReduced();
  const tier = useMotionTier();
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  return {
    reduced,
    // "full" | "lite" | "reduced" (see useDeviceTier.js). Full-only effects
    // (parallax, pointer pull) check `full`; Lite keeps transform/opacity.
    tier,
    full: tier === "full",
    rtl,
    // Mirror horizontal motion in RTL.
    dir: rtl ? -1 : 1,
    rise: reduced ? 0 : motionTokens.distance.rise,
    slide: reduced ? 0 : motionTokens.distance.slide,
  };
}
