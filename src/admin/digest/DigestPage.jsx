// Admin: weekly digest. Shows the two switches (feature flag digest.weekly and
// BROADCAST_EMAIL_ENABLED), how many members opted out, and a preview of the
// digest one member would get. The preview never sends anything.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { BillingPage, Loadable, useLang, useLoad } from "../billing/shared.jsx";
import { billingApi, fmtNum } from "../billing/api.js";
import "../ops/ops.css";
import "../../styles/p1-features.css";

export default function DigestPage() {
  const { L, lang } = useLang();
  const state = useLoad("/digest");
  const [userId, setUserId] = useState("");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const data = state.data;

  async function load(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setPreview(await billingApi(`/digest/preview${userId.trim() ? `?userId=${encodeURIComponent(userId.trim())}` : ""}`));
    } catch {
      setPreview(null);
      setError(L("تعذّر إنشاء المعاينة. تحقق من معرّف العضو.", "Could not build the preview. Check the member id."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <BillingPage title={L("الملخص الأسبوعي", "Weekly digest")}>
      <Loadable state={state} isEmpty={false} empty={{ title: "", body: "" }}>
        {data && (
          <>
            <div className="ops-card" data-testid="digest-status">
              <h2>{data.willSend ? L("الإرسال مفعّل", "Sending is on") : L("الإرسال متوقف", "Sending is off")}</h2>
              <ul>
                <li>
                  {L("مفتاح الميزة digest.weekly: ", "Feature flag digest.weekly: ")}
                  <strong>{data.flagOn ? L("مفعّل", "On") : L("متوقف", "Off")}</strong> (<Link to="/admin/growth/flags">{L("الميزات", "Feature flags")}</Link>)
                </li>
                <li>
                  {L("البريد الجماعي BROADCAST_EMAIL_ENABLED: ", "Broadcast email BROADCAST_EMAIL_ENABLED: ")}
                  <strong>{data.emailEnabled ? L("مفعّل", "On") : L("متوقف", "Off")}</strong>
                </li>
                <li>
                  {L("أعضاء أوقفوا الملخص: ", "Members who opted out: ")}
                  {fmtNum(data.optedOut, lang)}
                </li>
              </ul>
              <p>{L("لا يُرسل شيء إلا إذا كان الإعدادان مفعّلين.", "Nothing is sent unless both switches are on.")}</p>
            </div>
            <form className="ops-card" onSubmit={load}>
              <h2>{L("معاينة", "Preview")}</h2>
              <label htmlFor="digest-user">{L("معرّف العضو (اختياري، الافتراضي أنت)", "Member id (optional, default is you)")}</label>
              <input id="digest-user" value={userId} onChange={(e) => setUserId(e.target.value)} dir="ltr" autoComplete="off" />
              <button className="button button-outline" type="submit" disabled={busy}>
                {L("اعرض الملخص", "Show digest")}
              </button>
              {error && <p role="alert">{error}</p>}
              {preview && (
                <div className="digest-preview" data-testid="digest-preview" aria-live="polite">
                  {preview.empty ? (
                    <p>{L("لا يوجد محتوى لهذا العضو هذا الأسبوع، فلن يُرسل له شيء.", "No content for this member this week, so nothing would be sent.")}</p>
                  ) : (
                    <ul>
                      {preview.items.map((i, n) => (
                        <li key={n}>{i.line}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </form>
          </>
        )}
      </Loadable>
    </BillingPage>
  );
}
