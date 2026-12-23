/* eslint-disable react/prop-types */
// Confirm dialog for a user action, with an optional reason box.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useRef, useState } from "react";
import { Dialog } from "../../ui.jsx";
import { adminDeps } from "../bridge.js";

export function ActionDialog({ title, body, askReason, confirmLabel, onConfirm, onClose }) {
  const [, L] = adminDeps().useText();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef(null);
  const reasonRef = useRef(null);
  return (
    <Dialog
      className="perk-apply-panel"
      role="alertdialog"
      aria-labelledby="ud-dialog-title"
      aria-describedby="ud-dialog-body"
      initialFocusRef={askReason ? reasonRef : cancelRef}
      onClose={onClose}
    >
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={onClose} />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          await onConfirm({ reason: reason.trim() });
          setBusy(false);
        }}
      >
        <h2 id="ud-dialog-title">{title}</h2>
        <p id="ud-dialog-body" dir="auto">
          {body}
        </p>
        {askReason && (
          <label>
            {L("السبب (اختياري)", "Reason (optional)")}
            <textarea ref={reasonRef} value={reason} maxLength={400} rows={3} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
        <div>
          <button type="submit" disabled={busy} aria-busy={busy} data-testid="dialog-confirm">
            {confirmLabel}
          </button>{" "}
          <button type="button" ref={cancelRef} onClick={onClose}>
            {L("إلغاء", "Cancel")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
