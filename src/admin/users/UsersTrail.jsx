/* eslint-disable react/prop-types */
// Back control and breadcrumb to /admin/users, shared by the Users pages.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { adminDeps } from "../bridge.js";
import "./users.css";

export function UsersTrail({ current }) {
  const { useApp, useText } = adminDeps();
  const { lang } = useApp();
  const [, L] = useText();
  const Arrow = lang === "ar" ? ArrowRight : ArrowLeft;
  return (
    <div className="au-bar">
      <Link className="button button-outline au-back" to="/admin/users" data-testid="users-back">
        <Arrow size={16} aria-hidden="true" /> {L("العودة إلى المستخدمين", "Back to users")}
      </Link>
      <nav className="au-trail" aria-label={L("مسار المستخدمين", "Users trail")}>
        <ol>
          <li>
            <Link to="/admin/users">{L("المستخدمون", "Users")}</Link>
          </li>
          <li aria-current="page">{current}</li>
        </ol>
      </nav>
    </div>
  );
}
