/* eslint-disable react/prop-types -- internal components */
// Header menus built from navConfig.js: the "More" dropdown, the member
// avatar menu and the mobile menu. Kept out of src/main.jsx on purpose.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { ChevronDown, LogOut } from "lucide-react";
import {
  GUEST_PRIMARY,
  GUEST_MORE,
  MORE_LABEL,
  AUTH_LABELS,
  MEMBER_MENU,
  SIGN_OUT_LABEL,
  STAFF_ROLES,
  SEARCH_LABEL,
  NOTIFICATIONS_LABEL,
} from "./navConfig.js";

// Opens and closes a popup: closes on Escape (focus returns to the button),
// on a click outside and on every route change.
function usePopup() {
  // Open for one page only: a route change closes it without an effect.
  const location = useLocation();
  const [openAt, setOpenAt] = useState(null);
  const open = openAt === location.pathname;
  const path = location.pathname;
  const setOpen = useCallback((v) => setOpenAt(v ? path : null), [path]);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      ref.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);
  return { open, setOpen, ref };
}

// Primary links + "More" dropdown (desktop, 1150px and wider).
export function GuestNav({ lang, label }) {
  const { open, setOpen, ref } = usePopup();
  const location = useLocation();
  const moreActive = GUEST_MORE.some((i) => location.pathname === i.to || location.pathname.startsWith(i.to + "/"));
  return (
    <nav className="desktop-nav" aria-label={label}>
      {GUEST_PRIMARY.map((i) => (
        <NavLink key={i.to} to={i.to}>
          {i[lang]}
        </NavLink>
      ))}
      <div className="nav-more" ref={ref}>
        <button
          type="button"
          className={`nav-more-btn${moreActive ? " active" : ""}`}
          aria-expanded={open}
          aria-controls="nav-more-list"
          onClick={() => setOpen(!open)}
        >
          {MORE_LABEL[lang]}
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        {open && (
          <ul className="nav-more-list" id="nav-more-list">
            {GUEST_MORE.map((i) => (
              <li key={i.to}>
                <NavLink to={i.to}>{i[lang]}</NavLink>
              </li>
            ))}
          </ul>
        )}
      </div>
    </nav>
  );
}

// Sign in (text button) + Join (primary). Guests only.
export function GuestActions({ lang, signInState, arrow }) {
  return (
    <>
      <Link className="header-signin" to="/login" state={signInState}>
        {AUTH_LABELS.signin[lang]}
      </Link>
      <Link className="button button-dark header-cta" to="/signup">
        {AUTH_LABELS.join[lang]}
        {arrow}
      </Link>
    </>
  );
}

// Member avatar menu: Profile, Settings, Plan & billing, Admin (staff), Sign out.
export function AvatarMenu({ lang, user, avatar, onSignOut, label }) {
  const { open, setOpen, ref } = usePopup();
  const staff = STAFF_ROLES.includes(user?.role);
  return (
    <div className="avatar-menu" ref={ref}>
      <button
        type="button"
        className="topbar-avatar avatar-menu-btn"
        aria-expanded={open}
        aria-controls="avatar-menu-list"
        aria-label={label}
        title={user?.name}
        onClick={() => setOpen(!open)}
      >
        {avatar}
      </button>
      {open && (
        <ul className="avatar-menu-list" id="avatar-menu-list">
          {MEMBER_MENU.filter((i) => !i.staff || staff).map((i) => (
            <li key={i.to}>
              <Link to={i.to}>{i[lang]}</Link>
            </li>
          ))}
          <li>
            <button type="button" className="avatar-menu-out" onClick={onSignOut}>
              <LogOut size={16} aria-hidden="true" />
              {SIGN_OUT_LABEL[lang]}
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

// Mobile menu: same structure as the desktop header (primary links, then the
// More group), with Sign in and Join pinned at the bottom for guests.
export function MobileNav({ lang, user, signInState, onSignOut, label }) {
  const staff = STAFF_ROLES.includes(user?.role);
  return (
    <nav className="mobile-nav" aria-label={label}>
      <div className="mobile-nav-links">
        {GUEST_PRIMARY.map((i) => (
          <Link key={i.to} to={i.to}>
            {i[lang]}
          </Link>
        ))}
        <div className="mobile-nav-group" role="group" aria-label={MORE_LABEL[lang]}>
          <span className="mobile-nav-group-title">{MORE_LABEL[lang]}</span>
          {GUEST_MORE.map((i) => (
            <Link key={i.to} to={i.to}>
              {i[lang]}
            </Link>
          ))}
        </div>
        {user && (
          <div className="mobile-nav-group" role="group">
            <Link to="/search">{SEARCH_LABEL[lang]}</Link>
            <Link to="/notifications">{NOTIFICATIONS_LABEL[lang]}</Link>
            {MEMBER_MENU.filter((i) => !i.staff || staff).map((i) => (
              <Link key={i.to} to={i.to}>
                {i[lang]}
              </Link>
            ))}
          </div>
        )}
      </div>
      <div className="mobile-nav-pinned">
        {user ? (
          <button type="button" className="button button-outline" onClick={onSignOut}>
            {SIGN_OUT_LABEL[lang]}
          </button>
        ) : (
          <>
            <Link className="button button-outline" to="/login" state={signInState}>
              {AUTH_LABELS.signin[lang]}
            </Link>
            <Link className="button button-dark" to="/signup">
              {AUTH_LABELS.join[lang]}
            </Link>
          </>
        )}
      </div>
    </nav>
  );
}
