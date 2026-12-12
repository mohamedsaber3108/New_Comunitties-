import { useEffect, useState } from "react";

// "low" on devices that should get the static fallback: 4 or fewer CPU
// cores, or Save-Data on. "full" otherwise. Read once on mount.
export function readDeviceTier() {
  if (typeof navigator === "undefined") return "low";
  const cores = navigator.hardwareConcurrency || 0;
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);
  // Tests can force a tier: localStorage usam-motion-tier = low | full.
  try {
    const forced = localStorage.getItem("usam-motion-tier");
    if (forced === "low" || forced === "full") return forced;
  } catch {
    /* storage blocked: use the device */
  }
  return saveData || (cores > 0 && cores <= 4) ? "low" : "full";
}

export function useDeviceTier() {
  const [tier] = useState(readDeviceTier);
  return tier;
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
