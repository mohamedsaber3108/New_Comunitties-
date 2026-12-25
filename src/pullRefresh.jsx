/* eslint-disable react/prop-types -- props documented above each component; the app has no PropTypes dependency. */
// eslint-disable-next-line no-unused-vars -- the build uses the classic JSX transform, which needs React in scope
import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useText } from "./core.jsx";
import "./pull-refresh.css";

const TRIGGER = 72; // px of pull that starts a refresh
const MAX_PULL = 110;

// Pull-to-refresh for touch screens (feed and notifications).
//   const ptr = usePullToRefresh(async () => { ...reload... });
//   <PullIndicator ptr={ptr} />   an overlay, fixed to the top: it never moves the page
//   <RefreshButton ptr={ptr} />   the same action as a real button (keyboard, screen reader, mouse)
// Only touch events start a pull, and only when the page is scrolled to the very
// top, so mouse, keyboard and normal scrolling are unaffected.
export function usePullToRefresh(onRefresh, { enabled = true } = {}) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef(null);
  const pullRef = useRef(0);
  const busyRef = useRef(false);
  const fn = useRef(onRefresh);
  useEffect(() => {
    fn.current = onRefresh;
  });
  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn.current();
      // A short minimum, so the state is seen and announced.
      await new Promise((r) => setTimeout(r, 500));
    } finally {
      busyRef.current = false;
      setBusy(false);
      setPull(0);
      pullRef.current = 0;
    }
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    const top = () => (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
    const set = (v) => {
      pullRef.current = v;
      setPull(v);
    };
    const onStart = (e) => {
      start.current = busyRef.current || e.touches.length !== 1 || !top() ? null : { y: e.touches[0].clientY, x: e.touches[0].clientX };
    };
    const onMove = (e) => {
      const s = start.current;
      if (!s) return;
      const dy = e.touches[0].clientY - s.y;
      const dx = Math.abs(e.touches[0].clientX - s.x);
      if (dy <= 0 || dx > dy || !top()) return set(0);
      set(Math.min(MAX_PULL, dy * 0.6));
    };
    const onEnd = () => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const reached = pullRef.current >= TRIGGER * 0.6;
      if (reached) refresh();
      else set(0);
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled, refresh]);
  return { pull, busy, refresh };
}

export function PullIndicator({ ptr }) {
  const [, L] = useText();
  const shown = ptr.busy || ptr.pull > 8;
  return (
    <div className={`ptr${shown ? " on" : ""}${ptr.busy ? " busy" : ""}`} style={{ "--ptr": `${ptr.busy ? 56 : ptr.pull}px` }} data-testid="ptr">
      <RefreshCw size={18} aria-hidden="true" />
      <span role="status" className="sr-only">
        {ptr.busy ? L("جارٍ التحديث", "Refreshing") : ""}
      </span>
    </div>
  );
}

export function RefreshButton({ ptr, className = "" }) {
  const [, L] = useText();
  return (
    <button type="button" className={`button button-outline ptr-button ${className}`.trim()} onClick={ptr.refresh} disabled={ptr.busy}>
      <RefreshCw size={15} aria-hidden="true" />
      {L("تحديث", "Refresh")}
    </button>
  );
}
