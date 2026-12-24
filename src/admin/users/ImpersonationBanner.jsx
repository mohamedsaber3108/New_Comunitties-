// The red bar shown on every page while an admin is viewing the site as a member
// (read-only, 15 minutes). It reads `impersonation` from GET /me (kept by AppState
// as useApp().impersonation), says who is being viewed and how long is left, and
// has an Exit button. It is mounted once, outside the admin routes, so member pages
// show it too. A refused write (403 impersonation_read_only, announced by api() as
// the "usam:impersonation-readonly" event) is explained in a plain sentence.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { adminDeps } from "../bridge.js";
import "./impersonation.css";

const minutesLeft = (expiresAt, now) => Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 60000));

export function ImpersonationBanner() {
  const { useApp, useText, api } = adminDeps();
  const { user, impersonation } = useApp();
  const [, L] = useText();
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const active = !!impersonation?.active;
  const textRef = useRef(L);
  useEffect(() => {
    textRef.current = L;
  });

  useEffect(() => {
    if (!active) return undefined;
    const tick = setInterval(() => setNow(Date.now()), 15000);
    const onRefused = () =>
      setNote(
        textRef.current(
          "أنت تشاهد الموقع بصفة عضو في وضع القراءة فقط، فلم يُحفظ أي تغيير. اضغط «خروج» للعودة إلى حسابك.",
          "You are viewing the site as a member in read-only mode, so nothing was saved. Press Exit to return to your own account.",
        ),
      );
    window.addEventListener("usam:impersonation-readonly", onRefused);
    return () => {
      clearInterval(tick);
      window.removeEventListener("usam:impersonation-readonly", onRefused);
    };
  }, [active]);

  if (!active) return null;
  const left = minutesLeft(impersonation.expiresAt, now);

  async function exit() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api("/admin/impersonation/end", { method: "POST", body: "{}" });
      window.location.assign(r.returnedToAdmin ? "/admin/users" : "/login");
    } catch {
      setBusy(false);
      setNote(L("تعذّر الخروج. حاول مرة أخرى.", "Could not exit. Try again."));
    }
  }

  return (
    <div className="imp-banner" role="region" aria-label={L("وضع المعاينة", "Viewing as a member")} data-testid="impersonation-banner">
      <p className="imp-text">
        <strong>{L("وضع المعاينة (قراءة فقط):", "Viewing as a member (read-only):")}</strong>{" "}
        <bdi data-testid="imp-who">{user?.name || ""}</bdi>
        {impersonation.by?.name ? (
          <>
            {" · "}
            {L("بواسطة ", "by ")}
            <bdi>{impersonation.by.name}</bdi>
          </>
        ) : null}
        {" · "}
        <span data-testid="imp-left">{left > 0 ? L(`المتبقي ${left} دقيقة`, `${left} min left`) : L("انتهى الوقت", "Time is up")}</span>
      </p>
      <span className="sr-only" role="status" data-testid="imp-announce">
        {left === 0 ? L("انتهى الوقت. اضغط خروج للعودة إلى حسابك.", "Time is up. Press Exit to return to your own account.") : left === 1 ? L("المتبقي دقيقة واحدة", "1 minute left") : ""}
      </span>
      <button type="button" className="imp-exit" onClick={exit} disabled={busy} aria-busy={busy} data-testid="imp-exit">
        {L("خروج", "Exit")}
      </button>
      {note && (
        <p className="imp-note" role="alert" data-testid="imp-note">
          {note}
        </p>
      )}
    </div>
  );
}
