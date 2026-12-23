/* eslint-disable react/prop-types */
// Dialog that asks for the password and the current two-step code (step-up,
// server/mfa.js), and optionally a reason. onSubmit({ password, code, reason })
// throws on failure; the dialog stays open and shows the error.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { Dialog } from "../../ui.jsx";
import { useLang } from "../billing/shared.jsx";
import { opsError } from "./ops.js";

export default function StepUpDialog({ title, intro, submitLabel, askReason, onSubmit, onClose }) {
  const { L } = useLang();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const first = useRef(null);
  const errRef = useRef(null);
  useEffect(() => {
    if (err) errRef.current?.focus();
  }, [err]);
  const errProps = err ? { "aria-invalid": "true", "aria-describedby": "ops-dialog-error" } : {};
  const ok = password.length > 0 && code.trim().length >= 6 && (!askReason || reason.trim().length >= 10);
  return (
    <Dialog className="perk-apply-panel" aria-labelledby="ops-dialog-title" initialFocusRef={first} onClose={onClose}>
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={onClose} />
      <form
        className="ops-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok || busy) return;
          setBusy(true);
          setErr("");
          try {
            await onSubmit({ password, code: code.trim(), reason: reason.trim() });
          } catch (x) {
            setErr(opsError(L, x.message));
            setBusy(false);
          }
        }}
      >
        <h2 id="ops-dialog-title">{title}</h2>
        {intro && <div className="bill-note">{intro}</div>}
        <p className="ops-meta">{L("هذا إجراء حساس: أكّد هويتك بكلمة المرور ورمز التحقق الحالي.", "This is a sensitive action: confirm with your password and a current verification code.")}</p>
        {askReason && (
          <label>
            {L("السبب (10 أحرف على الأقل)", "Reason (at least 10 characters)")}
            <textarea ref={first} rows={3} maxLength={500} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
        <label>
          {L("كلمة المرور", "Password")}
          <input ref={askReason ? undefined : first} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...errProps} />
        </label>
        <label>
          {L("رمز التحقق أو رمز الاسترداد", "Verification or recovery code")}
          <input type="text" inputMode="text" autoComplete="one-time-code" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} {...errProps} />
        </label>
        {err && (
          <p role="alert" className="bill-error" id="ops-dialog-error" ref={errRef} tabIndex={-1}>
            {err}
          </p>
        )}
        <div className="bill-dialog-actions">
          <button type="submit" className="button button-accent" disabled={!ok || busy} aria-busy={busy}>
            {submitLabel}
          </button>
          <button type="button" className="button button-outline" onClick={onClose}>
            {L("إلغاء", "Cancel")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
