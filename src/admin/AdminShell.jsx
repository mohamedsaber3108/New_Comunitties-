/* eslint-disable react/prop-types */
// The admin console frame: grouped sidebar (a drawer on small screens),
// breadcrumb heading, and the Cmd+K palette. Role filtering uses access.js,
// the same rules as the route guard.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { adminDeps } from "./bridge.js";
import { canAccess, pathFor, sectionByKey } from "./access.js";

// Simple local breadcrumb: Admin > group > section. Not the site-wide PageHeader.
function AdminBreadcrumb({ trail }) {
  const [, L] = adminDeps().useText();
  return (
    <nav className="admin-breadcrumb" aria-label={L("مسار التنقل", "Breadcrumb")}>
      <ol>
        <li>
          <Link to="/admin">{L("الإدارة", "Admin")}</Link>
        </li>
        {trail.map((item, i) => (
          <li key={item} aria-current={i === trail.length - 1 ? "page" : undefined}>
            {item}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function AdminShell({ user, tabKey, extraTrail = [], children }) {
  const { useText, Tabs, AdminPalette, adminNavGroups, visibleAdminGroups } = adminDeps();
  const [t, L] = useText();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  const sideRef = useRef(null);

  const groups = visibleAdminGroups(adminNavGroups(L, t), user);
  const current = groups.find(([, tabs]) => tabs.some(([k]) => k === tabKey));
  const currentLabel = current?.[1].find(([k]) => k === tabKey)?.[1];

  const go = (key) => {
    setOpen(false);
    if (canAccess(user.role, key) && key !== tabKey) navigate(pathFor(key));
  };

  // The drawer closes when a section is chosen, on Esc, and returns focus to its button.
  useEffect(() => {
    if (!open) return undefined;
    sideRef.current?.querySelector('[role="tab"][tabindex="0"]')?.focus();
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      menuRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const sectionName = sectionByKey(tabKey) ? currentLabel : null;
  return (
    <div className="admin-shell">
      <div className="admin-shell-bar">
        <button
          ref={menuRef}
          type="button"
          className="button button-outline admin-menu-btn"
          aria-expanded={open}
          aria-controls="admin-sidebar"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
          <span>{L("أقسام الإدارة", "Admin menu")}</span>
        </button>
        <div className="admin-palette-bar">
          <AdminPalette user={user} setTab={go} />
        </div>
      </div>
      <div className="admin-shell-body">
        {open && <div className="admin-scrim" aria-hidden="true" onClick={() => setOpen(false)} />}
        <aside id="admin-sidebar" ref={sideRef} className={`admin-sidebar${open ? " is-open" : ""}`}>
          <nav className="admin-nav" aria-label={L("أقسام الإدارة", "Admin sections")}>
            {groups.map(([label, tabs]) => (
              <div className="admin-nav-group" role="group" aria-label={label} key={label}>
                <span className="admin-nav-label" aria-hidden="true">
                  {label}
                </span>
                <Tabs id="admin" label={label} className="admin-tabs" tabs={tabs} value={tabKey} onChange={go} />
              </div>
            ))}
          </nav>
        </aside>
        <div className="admin-main">
          <AdminBreadcrumb trail={[current?.[0], sectionName, ...extraTrail].filter(Boolean)} />
          <div className="app-heading">
            <div>
              <span className="eyebrow">
                <span className="eyebrow-line" />
                {L("تشغيل المنصة", "PLATFORM OPERATIONS")}
              </span>
              <h1>{sectionName || t.admin}</h1>
              <p>{L("بيانات فعلية وإجراءات موثقة، بدون أرقام افتراضية.", "Live operational data and audited actions.")}</p>
            </div>
          </div>
          {/* The sidebar tabs point at this panel (aria-controls), so it exists
              from the first paint, before a lazy section has loaded. */}
          <div role="tabpanel" id="admin-panel" aria-labelledby={`admin-tab-${tabKey}`} className="tab-panel">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
