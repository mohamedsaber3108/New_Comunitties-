/* eslint-disable react/prop-types -- internal components; props are documented above each one */
// COM-SHC-02: shared accessible Dialog and Tabs. COM-SHC-03: Toast, Loading,
// Empty and ErrorState. No package; plain React. (The Menu was removed: no
// screen uses it. Bring it back with its first screen.)
// eslint-disable-next-line no-unused-vars -- the build uses the classic JSX transform, which needs React in scope
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Layers, RefreshCcw, X } from "lucide-react";
import { LottieStage } from "./motion/LottieStage.jsx";

const FOCUSABLE =
  "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex=\"-1\"])";

const isRtl = (el) => !!el && getComputedStyle(el).direction === "rtl";

// Modal rules: focus goes to `firstRef` (or the box), Tab and Shift+Tab stay
// inside, Esc calls setClosed(null), focus returns to the opener on close, the
// page behind is inert and does not scroll. `setClosed` may change each render.
export function useDialogFocus(isOpen, boxRef, firstRef, setClosed) {
  const closeRef = useRef(setClosed);
  useEffect(() => {
    closeRef.current = setClosed;
  });
  // Declared first so it is undone first on close and focus can return to the
  // opener. It is applied a tick later so the opener is read before it loses focus.
  useEffect(() => {
    const box = boxRef.current;
    if (!isOpen || !box) return undefined;
    const others = [];
    for (let n = box; n && n.parentElement; n = n.parentElement) {
      for (const el of n.parentElement.children) {
        if (el !== n && !el.inert && !el.hasAttribute("data-dialog-keep")) others.push(el);
      }
    }
    const body = document.body;
    const before = { overflow: body.style.overflow, padding: body.style.paddingRight };
    const gap = window.innerWidth - document.documentElement.clientWidth;
    let live = true;
    queueMicrotask(() => live && others.forEach((el) => (el.inert = true)));
    body.style.overflow = "hidden";
    if (gap > 0) body.style.paddingRight = `${gap}px`;
    return () => {
      live = false;
      others.forEach((el) => (el.inert = false));
      body.style.overflow = before.overflow;
      body.style.paddingRight = before.padding;
    };
  }, [isOpen, boxRef]);
  useEffect(() => {
    if (!isOpen) return undefined;
    const opener = document.activeElement;
    (firstRef.current || boxRef.current)?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") {
        closeRef.current(null);
        return;
      }
      if (e.key !== "Tab" || !boxRef.current) return;
      const items = [...boxRef.current.querySelectorAll(FOCUSABLE)].filter((el) => el.tabIndex >= 0);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      } else if (!boxRef.current.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus();
    };
  }, [isOpen, boxRef, firstRef]);
}

// <Dialog onClose initialFocusRef? boxRef? role? className aria-labelledby ...>
// Mount it only while it is open. Extra props (aria-*, data-*) go on the box.
// A sibling that must stay clickable (a scrim) carries data-dialog-keep.
export function Dialog({ onClose, initialFocusRef, boxRef, role = "dialog", children, ...rest }) {
  const own = useRef(null);
  const none = useRef(null);
  const ref = boxRef || own;
  useDialogFocus(true, ref, initialFocusRef || none, onClose);
  return (
    <div role={role} aria-modal="true" ref={ref} tabIndex={-1} {...rest}>
      {children}
    </div>
  );
}

// COM-FE-02b list stagger. Call once in the page component (above Loadable, so
// a loading state does not reset it). stagger(items) remembers the ids of the
// first 8 items of the first non-empty load; stagger.props(id, index) then gives
// the className and --i for those cards only. Load more and filter changes bring
// other ids, so they never stagger.
export function useStagger(items, scope = "") {
  const [mem, setMem] = useState({ scope, ids: null });
  let ids = mem.scope === scope ? mem.ids : null;
  if (!ids && items?.length) {
    // State set while rendering is applied before paint: the first cards get
    // their class in the same frame they appear.
    ids = new Set(items.slice(0, 8).map((x) => x.id));
    setMem({ scope, ids });
  }
  return (id, index) => (ids?.has(id) && index < 8 ? { className: " usam-stagger", style: { "--i": index } } : { className: "" });
}

// <Tabs id label tabs=[[key, label]] value onChange className> renders the tab list.
// <TabPanel id value> wraps the open panel. Arrows move focus (mirrored in RTL),
// Home and End jump; Enter or Space opens the focused tab. Only the open tab is
// in the Tab order; a list that does not hold it offers its first tab instead.
export function Tabs({ id, label, tabs, value, onChange, className }) {
  const has = tabs.some(([key]) => key === value);
  function onKeyDown(e) {
    const list = [...e.currentTarget.querySelectorAll('[role="tab"]')];
    const at = list.indexOf(document.activeElement);
    if (at < 0) return;
    const step = isRtl(e.currentTarget) ? -1 : 1;
    let to = null;
    if (e.key === "ArrowRight") to = at + step;
    else if (e.key === "ArrowLeft") to = at - step;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = list.length - 1;
    else return;
    e.preventDefault();
    list[(to + list.length) % list.length].focus();
  }
  // Motion PR 6a: a sliding underline under the open tab (transform only).
  // It re-places when the open tab or any label changes (a language switch).
  const tabsKey = tabs.map(([k, text]) => `${k}:${typeof text === "string" ? text : ""}`).join("|");
  const listRef = useRef(null);
  const inkRef = useRef(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const ink = inkRef.current;
    if (!list || !ink) return undefined;
    const place = () => {
      const on = list.querySelector('[role="tab"][aria-selected="true"]');
      if (!on) {
        ink.style.opacity = "0";
        return;
      }
      ink.style.opacity = "1";
      ink.style.transform = `translateX(${on.offsetLeft}px) scaleX(${on.offsetWidth / 100})`;
      ink.style.top = `${on.offsetTop + on.offsetHeight - 2}px`;
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    ro?.observe(list);
    return () => ro?.disconnect();
  }, [value, tabsKey]);
  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- the focusable parts are the tabs inside
    <div role="tablist" ref={listRef} className={`usam-tabs${className ? ` ${className}` : ""}`} aria-label={label} onKeyDown={onKeyDown}>
      <span className="usam-tab-ink" ref={inkRef} aria-hidden="true" />
      {tabs.map(([key, text], i) => {
        const on = key === value;
        return (
          <button
            type="button"
            role="tab"
            key={key}
            id={`${id}-tab-${key}`}
            aria-selected={on}
            aria-controls={`${id}-panel`}
            tabIndex={on || (!has && i === 0) ? 0 : -1}
            className={on ? "active" : ""}
            onClick={() => onChange(key)}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ id, value, children }) {
  return (
    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${value}`} className="tab-panel">
      {children}
    </div>
  );
}

// ---- Toast (SHC-03) -------------------------------------------------------
// <ToastProvider lang> once near the root; useToast() gives { show, dismiss }.
// show("text") or show({ text, kind, node?, className?, sticky? }); kind is
// "success", "error" or "info" (the default). success and info are role=status
// (polite); error is role=alert and stays until closed. Others close after 5 s;
// hover or focus pauses that timer. pinned: true (a notice the member must act
// on) never closes by itself and is the last to be pushed out. show() returns
// the toast id. At most 3 show at once (the oldest unpinned one goes).
// Esc or the close button closes a toast that has focus; focus then goes back to
// where it was. The region carries data-dialog-keep, so an open Dialog does not
// make it inert and a toast fired over a Dialog is still read out.
// shortcut: a resumed timer restarts the full 5 s, not the time that was left.
const MAX_TOASTS = 3;
const TOAST_MS = 5000;
const ToastContext = createContext(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast needs a ToastProvider");
  return ctx;
}

// The success mark: a ring and a tick draw themselves and six dots burst out
// once (PR 28). Decorative; the toast text is the message. CSS hides the dots
// and shows the finished tick under reduced motion.
function SuccessMark() {
  return (
    <span className="success-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22">
        <circle className="success-ring" cx="12" cy="12" r="10" pathLength="1" />
        <path className="success-tick" d="M7 12.5l3.2 3.2L17 9" pathLength="1" />
      </svg>
      <span className="success-burst">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

function ToastItem({ item, lang, dismiss }) {
  const { id, kind, text, node, className } = item;
  const [paused, setPaused] = useState(false);
  const box = useRef(null);
  const back = useRef(null);
  const sticky = kind === "error" || !!item.sticky || !!item.pinned;
  useEffect(() => {
    if (sticky || paused) return undefined;
    const timer = setTimeout(() => dismiss(id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [sticky, paused, dismiss, id]);
  function close() {
    const el = back.current;
    if (box.current?.contains(document.activeElement) && el?.isConnected) el.focus();
    dismiss(id);
  }
  const tone = kind === "success" || kind === "error" ? ` toast-${kind}` : "";
  const alert = kind === "error";
  return (
    <div
      ref={box}
      className={`toast${tone}${className ? ` ${className}` : ""}`}
      role={alert ? "alert" : "status"}
      aria-live={alert ? "assertive" : "polite"}
      aria-atomic="true"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={(e) => {
        setPaused(true);
        if (e.relatedTarget && !box.current.contains(e.relatedTarget)) back.current = e.relatedTarget;
      }}
      onBlur={(e) => {
        if (!box.current.contains(e.relatedTarget)) setPaused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      {kind === "success" ? (
        <SuccessMark />
      ) : alert ? (
        <AlertCircle size={18} aria-hidden="true" />
      ) : (
        <CheckCircle2 size={18} aria-hidden="true" />
      )}
      {node || text}
      <button type="button" className="toast-close" aria-label={lang === "ar" ? "إغلاق" : "Close"} onClick={close}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastProvider({ lang = "en", children }) {
  const [items, setItems] = useState([]);
  const seq = useRef(0);
  const dismiss = useCallback((id) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const show = useCallback((t) => {
    const item = typeof t === "string" ? { text: t } : t;
    if (!item || (!item.text && !item.node)) return;
    seq.current += 1;
    const next = { kind: "info", ...item, id: seq.current };
    setItems((xs) => {
      const all = [...xs, next];
      // Over the limit: the oldest unpinned toast goes first; a pinned one
      // goes only when every toast is pinned.
      while (all.length > MAX_TOASTS) {
        const i = all.findIndex((x) => !x.pinned);
        all.splice(i === -1 ? 0 : i, 1);
      }
      return all;
    });
    return seq.current;
  }, []);
  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" data-dialog-keep>
        {items.map((item) => (
          <ToastItem key={item.id} item={item} lang={lang} dismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---- Loading, Empty, ErrorState (SHC-04) -----------------------------------
// <Loading label>: a visible label, also read out (role=status), over grey blocks.
export function Loading({ label }) {
  return (
    <div className="skeleton-grid" role="status">
      <span className="loading-label">{label}</span>
      {[0, 1, 2].map((i) => (
        <div className="skeleton" key={i} aria-hidden="true" />
      ))}
    </div>
  );
}

// <Empty icon title body action>: a title, one line and one action (a node,
// such as a link or button).
export function Empty({ icon: Icon = Layers, title, body, action }) {
  return (
    <div className="empty">
      {/* Motion PR 5: a small looping Lottie orbit behind the icon. */}
      <span className="empty-art">
        <LottieStage name="empty" loop size={96} className="empty-lottie" />
        <span className="empty-icon">
          <Icon size={30} strokeWidth={1.4} />
        </span>
      </span>
      <h3 aria-level="2">{title}</h3>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

// <ErrorState title retryLabel onRetry stale?>: plain words and a Retry button.
// With `stale`, it is a note above data that is still shown (role=status);
// otherwise it replaces the data (role=alert).
export function ErrorState({ title, body, retryLabel, onRetry, stale }) {
  if (stale)
    return (
      <div className="stale-banner" role="status">
        <AlertCircle size={16} aria-hidden="true" />
        <span>{title}</span>
        <button type="button" className="button button-outline" onClick={onRetry}>
          <RefreshCcw size={14} aria-hidden="true" /> {retryLabel}
        </button>
      </div>
    );
  return (
    <div className="load-error" role="alert">
      <Empty icon={AlertCircle} title={title} body={body} />
      <button type="button" onClick={onRetry}>
        <RefreshCcw size={16} aria-hidden="true" /> {retryLabel}
      </button>
    </div>
  );
}

