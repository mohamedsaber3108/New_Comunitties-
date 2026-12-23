/* eslint-disable react/prop-types -- internal components; props are documented above each one */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { canGoBackInApp } from "../auth/authFlow.js";
import { ancestorsOf, matchRoute, parentOf } from "../nav/routes.js";
import "./page-header.css";

// Pathname seen at each history position (react-router keeps the position in
// history.state.idx). It lets Back know whether the entry before this one is a
// different page of this app, so navigate(-1) is used only then.
const seen = new Map();
const here = () => Number(window.history.state?.idx) || 0;

// Call once in the router tree: records every page visited.
export function useHistoryTrail() {
  const { pathname } = useLocation();
  useEffect(() => {
    seen.set(here(), pathname);
  }, [pathname]);
}

const pick = (x, lang) => (lang === "en" ? x.en : x.ar);

// Back link plus (on detail pages) breadcrumbs. Back goes to the parent in
// src/nav/routes.js; when the previous history entry is another page of this
// app it steps back in history instead, so the browser's own Back and this
// one agree.
//   back: undefined (parent from the table) | false (none) | {to, ar, en}
//   crumbs: undefined (on for detail pages) | false | [{to, label}] (labels before the current page)
//   crumbTitle: name of the open item for the last crumb (a title string works too)
export function PageNav({ lang = "ar", signedIn = false, back, crumbs, crumbTitle, title }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const hit = matchRoute(pathname);
  const parent = back === false ? null : back || parentOf(pathname, signedIn);
  const showCrumbs = crumbs === false ? false : !!crumbs || !!hit?.route.detail;
  if (!parent && !showCrumbs) return null;
  const backLabel = lang === "en" ? "Back" : "رجوع";
  const parentName = parent ? pick(parent, lang) : "";
  const ancestors = Array.isArray(crumbs)
    ? crumbs.map((c) => ({ to: c.to, label: c.label }))
    : ancestorsOf(pathname, signedIn).map((a) => ({ to: a.to, label: pick(a, lang) }));
  const current = crumbTitle || (typeof title === "string" ? title : "") || (hit ? pick(hit.route, lang) : "");
  function onBack(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const prev = seen.get(here() - 1);
    if (canGoBackInApp(window.history.state) && prev && prev !== pathname) {
      e.preventDefault();
      navigate(-1);
    }
  }
  return (
    <div className="page-nav">
      {parent && (
        <Link
          to={parent.to}
          className="page-back"
          onClick={onBack}
          aria-label={lang === "en" ? `Back to ${parentName}` : `رجوع إلى ${parentName}`}
          data-testid="page-back"
        >
          <ArrowLeft size={17} aria-hidden="true" className="page-back-icon" />
          <span>{backLabel}</span>
        </Link>
      )}
      {showCrumbs && (
        <nav className="page-crumbs" aria-label={lang === "en" ? "Breadcrumb" : "مسار التنقل"}>
          <ol>
            {ancestors.map((c) => (
              <li key={c.to}>
                <Link to={c.to}>{c.label}</Link>
              </li>
            ))}
            <li aria-current="page">
              <span dir="auto">{current}</span>
            </li>
          </ol>
        </nav>
      )}
    </div>
  );
}

// The heading block of a page: Back and breadcrumbs, then eyebrow, h1,
// description and actions. `variant="hero"` is the wider public layout.
export function PageHeader({ title, eyebrow, description, actions, icon: Icon, headingRef, variant = "app", ...nav }) {
  const heading = headingRef ? (
    <h1 ref={headingRef} tabIndex={-1} style={{ outline: "none" }}>
      {title}
    </h1>
  ) : (
    <h1>{title}</h1>
  );
  if (variant === "hero") {
    return (
      <>
        <div className="wrap page-nav-wrap">
          <PageNav {...nav} title={title} />
        </div>
        <div className="page-hero wrap">
          <div>
            {eyebrow && (
              <span className="eyebrow">
                <span className="eyebrow-line" />
                {eyebrow}
              </span>
            )}
            {heading}
            {description && <p>{description}</p>}
          </div>
          {Icon && (
            <div className="page-hero-icon">
              <Icon size={70} strokeWidth={1} />
            </div>
          )}
        </div>
      </>
    );
  }
  return (
    <>
      <PageNav {...nav} title={title} />
      <div className="app-heading">
        <div>
          {eyebrow && (
            <span className="eyebrow">
              <span className="eyebrow-line" />
              {eyebrow}
            </span>
          )}
          {heading}
          {description && <p>{description}</p>}
        </div>
        {actions}
      </div>
    </>
  );
}
