/* eslint-disable react/prop-types -- internal components; props are documented above each one */
// COM-SHC-02: shared accessible Dialog, Menu and Tabs. No package; plain React.
// eslint-disable-next-line no-unused-vars -- the build uses the classic JSX transform, which needs React in scope
import React, { useEffect, useRef, useState } from "react";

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
      const items = [...boxRef.current.querySelectorAll(FOCUSABLE)];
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
  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- the focusable parts are the tabs inside
    <div role="tablist" className={className} aria-label={label} onKeyDown={onKeyDown}>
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

// <Menu label items=[{ key, label, onSelect }] buttonClassName? className?>
// A button that opens a menu. Down or Up opens it; arrows, Home and End move;
// Enter or Space picks; Esc closes and returns focus; a click outside closes.
export function Menu({ label, items, buttonClassName, className, children }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const btn = useRef(null);
  const list = useRef(null);
  const [first, setFirst] = useState("first");
  useEffect(() => {
    if (!open) return undefined;
    const rows = list.current?.querySelectorAll('[role="menuitem"]') || [];
    (first === "last" ? rows[rows.length - 1] : rows[0])?.focus();
    const away = (e) => {
      if (!wrap.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, first]);
  const close = (back) => {
    setOpen(false);
    if (back) btn.current?.focus();
  };
  function onButtonKey(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setFirst(e.key === "ArrowUp" ? "last" : "first");
      setOpen(true);
    }
  }
  function onListKey(e) {
    const rows = [...list.current.querySelectorAll('[role="menuitem"]')];
    const at = rows.indexOf(document.activeElement);
    let to = null;
    if (e.key === "ArrowDown") to = at + 1;
    else if (e.key === "ArrowUp") to = at - 1;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = rows.length - 1;
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    } else if (e.key === "Tab") {
      close(false);
      return;
    } else return;
    e.preventDefault();
    rows[(to + rows.length) % rows.length].focus();
  }
  return (
    <div className={className} ref={wrap} style={{ position: "relative", display: "inline-block" }}>
      <button
        type="button"
        ref={btn}
        className={buttonClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        onKeyDown={onButtonKey}
        onClick={() => {
          setFirst("first");
          setOpen(!open);
        }}
      >
        {children ?? label}
      </button>
      {open && (
        // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- focus sits on the items inside
        <div role="menu" aria-label={label} ref={list} onKeyDown={onListKey}>
          {items.map((item) => (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              key={item.key}
              onClick={() => {
                close(true);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
