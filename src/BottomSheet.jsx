/* eslint-disable react/prop-types -- props documented above each component; the app has no PropTypes dependency. */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Dialog } from "./ui.jsx";
import { useText } from "./core.jsx";
import "./bottom-sheet.css";

// Narrow screens (under 800 px) get a bottom sheet in place of popovers.
export const MOBILE_QUERY = "(max-width: 799.98px)";
export function useIsMobile(query = MOBILE_QUERY) {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const fn = () => setOn(mq.matches);
    fn();
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [query]);
  return on;
}

const reduced = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const CLOSE_AT = 90; // px dragged down that closes the sheet
const CLOSE_SPEED = 0.6; // px per ms of a quick flick

// <BottomSheet label onClose initialFocusRef?>children</BottomSheet>
// Built on the shared Dialog: focus is trapped, Esc closes, the page behind is
// inert and focus goes back to the opener. The grip and header can be dragged
// down to close (pointer events: touch, pen or mouse); a Close button does the
// same for keyboards and screen readers. With reduced motion there is no slide.
export function BottomSheet({ label, onClose, initialFocusRef, className = "", children }) {
  const [, L] = useText();
  const boxRef = useRef(null);
  const drag = useRef(null);
  const [dy, setDy] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const close = useCallback(() => {
    if (reduced()) return onClose();
    setLeaving(true);
    setTimeout(onClose, 180);
  }, [onClose]);
  function down(e) {
    if (e.button > 0) return;
    drag.current = { y: e.clientY, t: performance.now(), id: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function move(e) {
    const d = drag.current;
    if (!d) return;
    setDy(Math.max(0, e.clientY - d.y));
  }
  function up(e) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dist = Math.max(0, e.clientY - d.y);
    const speed = dist / Math.max(1, performance.now() - d.t);
    setDy(0);
    if (dist > CLOSE_AT || (dist > 30 && speed > CLOSE_SPEED)) close();
  }
  const style = dy ? { transform: `translateY(${dy}px)`, transition: "none" } : undefined;
  return createPortal(
    <div className={`sheet-root${leaving ? " leaving" : ""}`}>
      <div className="sheet-scrim" data-dialog-keep onClick={close} aria-hidden="true" />
      <Dialog className={`sheet ${className}`.trim()} aria-label={label} boxRef={boxRef} initialFocusRef={initialFocusRef} onClose={close} style={style}>
        <div className="sheet-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <span className="sheet-grip" aria-hidden="true" />
          <strong className="sheet-title">{label}</strong>
          <button type="button" className="icon-btn sheet-close" onClick={close} aria-label={L("إغلاق", "Close")} onPointerDown={(e) => e.stopPropagation()}>
            <X size={18} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </Dialog>
    </div>,
    document.body,
  );
}
