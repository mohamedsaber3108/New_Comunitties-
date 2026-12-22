/* eslint-disable react/prop-types -- small internal components */
import React from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { canGoBackInApp } from "./authFlow.js";
import "../styles/auth-flow.css";

// A link to /login that brings the visitor back to the current page.
export function SignInLink({ children, ...rest }) {
  const location = useLocation();
  return (
    <Link to="/login" state={{ from: location.pathname + location.search }} {...rest}>
      {children}
    </Link>
  );
}

// Signed in: go to `to`. Signed out: sign in first, then come back here.
export function GateLink({ user, to, children, ...rest }) {
  return user ? (
    <Link to={to} {...rest}>
      {children}
    </Link>
  ) : (
    <SignInLink {...rest}>{children}</SignInLink>
  );
}

// Back to the previous page of this app (or home when there is none), with
// "Back home" kept as the quieter second link.
export function AuthBackLinks({ L, home = true }) {
  const navigate = useNavigate();
  const inApp = canGoBackInApp(typeof window === "undefined" ? null : window.history.state);
  return (
    <div className="auth-back">
      <button
        type="button"
        className="text-link auth-back-btn"
        data-testid="auth-back"
        onClick={() => (inApp ? navigate(-1) : navigate("/"))}
      >
        {L("رجوع", "Back")}
      </button>
      {home && (
        <Link to="/" className="text-link auth-home-link">
          {L("العودة للرئيسية", "Back home")}
        </Link>
      )}
    </div>
  );
}

// Shown on /login when a session already exists.
export function SignedInPanel({ user, L, onContinue, onSignOut, busy }) {
  return (
    <div className="auth-form" data-testid="signed-in-panel">
      <h1>{L(`أنت مسجّل الدخول باسم ${user.name}`, `You are signed in as ${user.name}`)}</h1>
      <p dir="auto">{user.email}</p>
      <div className="auth-signed-actions">
        <button type="button" className="button button-accent" onClick={onContinue}>
          {L("متابعة", "Continue")}
        </button>
        <button type="button" className="button button-outline" disabled={busy} onClick={onSignOut}>
          {L("تسجيل الخروج", "Sign out")}
        </button>
      </div>
    </div>
  );
}
