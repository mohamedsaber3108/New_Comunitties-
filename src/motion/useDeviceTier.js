import { useEffect, useState } from "react";

// Motion tiers for the landing (and anything else that wants them):
//   full    : more than 4 CPU cores, viewport >= 1024px, no reduced motion,
//             no Save-Data. WebGL hero, pinned pathways scroll, Lenis.
//   lite    : everyone else. CSS and motion reveals, word-by-word headline,
//             floating cards, count-up, marquee, hover tilt. No WebGL, no pin.
//   reduced : prefers-reduced-motion. Fades only; all content shows at once.
// Tests can force a tier with localStorage usam-motion-tier = full | lite |
// reduced ("low" is the old name of lite). Reduced motion set in the
// browser always wins over a forced "full".
export const TIER_MIN_WIDTH = 1024;
const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
const WIDE_QUERY = `(min-width: ${TIER_MIN_WIDTH}px)`;

function readForcedTier() {
  try {
    const forced = localStorage.getItem("usam-motion-tier");
    if (forced === "full" || forced === "lite" || forced === "reduced") return forced;
    if (forced === "low") return "lite";
  } catch {
    /* storage blocked: use the device */
  }
  return null;
}
// True when a test forced the reduced tier (the media query is read apart).
export function forcedReduced() {
  return readForcedTier() === "reduced";
}
function pick({ reduced, wide }) {
  if (reduced) return "reduced";
  const forced = readForcedTier();
  if (forced) return forced;
  if (typeof navigator === "undefined") return "lite";
  const cores = navigator.hardwareConcurrency || 0;
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);
  return cores > 4 && wide && !saveData ? "full" : "lite";
}
const mq = (q) => typeof window !== "undefined" && Boolean(window.matchMedia?.(q).matches);

export function readMotionTier() {
  return pick({ reduced: mq(REDUCE_QUERY), wide: mq(WIDE_QUERY) });
}

// The tier, kept in sync with reduced motion and the viewport width.
export function useMotionTier() {
  const reduced = useMedia(REDUCE_QUERY);
  const wide = useMedia(WIDE_QUERY);
  return pick({ reduced, wide });
}

// Marks <html data-motion-tier> so CSS can follow the same tier as the JS.
export function useTierAttribute() {
  const tier = useMotionTier();
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-motion-tier", tier);
    return () => root.removeAttribute("data-motion-tier");
  }, [tier]);
  return tier;
}

// Older two-step API: "full" or "low" (everything that is not full).
export function readDeviceTier() {
  return readMotionTier() === "full" ? "full" : "low";
}

export function useDeviceTier() {
  return useMotionTier() === "full" ? "full" : "low";
}

// True while the media query matches, kept in sync.
export function useMedia(query) {
  const get = () => typeof window !== "undefined" && Boolean(window.matchMedia?.(query).matches);
  const [on, setOn] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const fn = () => setOn(mq.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [query]);
  return on;
}
