/* eslint-disable react/prop-types */
// Confirm dialog for a user action. Optional parts: a reason box (optional or
// required, at least 10 characters), the step-up fields (password and the
// current two-step code), a note and a count to type.
// onConfirm({ reason, password, code, typed }) may return an error sentence;
// the dialog then stays open and shows it.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useRef, useState } from "react";
import { Dialog } from "../../ui.jsx";
import { adminDeps } from "../bridge.js";

export const MIN_REASON = 10;

export function ActionDialog({
  title,
  body,
  askReason,
  reasonRequired,
  stepUp,
  note,
  countLabel,
  danger,
  confirmLabel,
  onConfirm,
  onClose,
  children,
}) {
  const [, L] = adminDeps().useText();
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shortReason, setShortReason] = useState(false);
  const cancelRef = useRef(null);
  const firstRef = useRef(null);
  const needsReason = askReason || reasonRequired;
  const focusFirst = needsReason || stepUp || !!countLabel || !!children;
  const reasonTooShort = reasonRequired && reason.trim().length < MIN_REASON;
  const missingStep = stepUp && (!password || !code.trim());
  const missingCount = !!countLabel && typed.trim() === "";
  return (
    <Dialog
      className="perk-apply-panel"
      role="alertdialog"
      aria-labelledby="ud-dialog-title"
      aria-describedby="ud-dialog-body"
      initialFocusRef={focusFirst ? firstRef : cancelRef}
      onClose={onClose}
    >
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={onClose} />
      <form
        className="au-dialog"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          if (reasonTooShort) {
            setShortReason(true);
            return;
          }
          if (missingStep || missingCount) return;
          setBusy(true);
          setError("");
          const msg = await onConfirm({ reason: reason.trim(), password, code: code.trim(), typed: typed.trim() });
          setBusy(false);
          if (typeof msg === "string" && msg) {
            setError(msg);
            setPassword("");
            setCode("");
          }
        }}
      >
        <h2 id="ud-dialog-title">{title}</h2>
        <p id="ud-dialog-body" dir="auto">
          {body}
        </p>
        {note && (
          <p className="au-notice" data-testid="dialog-note" dir="auto">
            {note}
          </p>
        )}
        {children}
        {needsReason && (
          <label>
            {reasonRequired ? L("السبب (10 أحرف على الأقل)", "Reason (at least 10 characters)") : L("السبب (اختياري)", "Reason (optional)")}
            <textarea
              ref={firstRef}
              value={reason}
              maxLength={400}
              rows={3}
              aria-invalid={shortReason && reasonTooShort ? "true" : undefined}
              onChange={(e) => setReason(e.target.value)}
              data-testid="dialog-reason"
            />
            {shortReason && reasonTooShort && (
              <span className="au-fielderr" role="alert">
                {L("اكتب سببًا من 10 أحرف على الأقل.", "Write a reason of at least 10 characters.")}
              </span>
            )}
          </label>
        )}
        {stepUp && (
          <fieldset className="au-stepup">
            <legend>{L("تأكيد هويتك", "Confirm it is you")}</legend>
            <label>
              {L("كلمة مرورك", "Your password")}
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="dialog-password" />
            </label>
            <label>
              {L("رمز التحقق بخطوتين (6 أرقام أو رمز استرجاع)", "Two-step code (6 digits or a recovery code)")}
              <input
                value={code}
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={20}
                onChange={(e) => setCode(e.target.value)}
                data-testid="dialog-code"
              />
            </label>
          </fieldset>
        )}
        {countLabel && (
          <label>
            {countLabel}
            <input ref={!needsReason ? firstRef : undefined} value={typed} dir="ltr" inputMode="numeric" maxLength={6} onChange={(e) => setTyped(e.target.value)} data-testid="dialog-count" />
          </label>
        )}
        {error && (
          <p className="au-notice" role="alert" data-testid="dialog-error" dir="auto">
            {error}
          </p>
        )}
        <div className="au-actions">
          <button
            type="submit"
            className={danger ? "button au-danger" : "button button-accent"}
            disabled={busy || missingStep || missingCount}
            aria-busy={busy}
            data-testid="dialog-confirm"
          >
            {confirmLabel}
          </button>
          <button type="button" className="button button-outline" ref={cancelRef} onClick={onClose}>
            {L("إلغاء", "Cancel")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
