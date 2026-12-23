/* eslint-disable react/prop-types */
// Audit log: the CSV export card (reason required, up to 90 days) above the
// existing read-only viewer.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { adminDeps } from "../bridge.js";
import { BillingPage, Notice, useLang } from "../billing/shared.jsx";
import { downloadPost, opsError } from "./ops.js";
import "./ops.css";

const iso = (d) => d.toISOString().slice(0, 10);

export default function AuditPage({ tab, setTab }) {
  const { L } = useLang();
  const { AdminTabContent } = adminDeps();
  const [form, setForm] = useState(() => ({ from: iso(new Date(Date.now() - 29 * 86400_000)), to: iso(new Date()), reason: "" }));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setNotice("");
    if (form.reason.trim().length < 10) return setError(opsError(L, "reason_required"));
    setBusy(true);
    setError("");
    try {
      await downloadPost("/audit/export", { reason: form.reason.trim(), from: form.from, to: form.to }, `audit-${form.from}_to_${form.to}.csv`);
      setNotice(L("بدأ تنزيل الملف. تم تسجيل التصدير في سجل التدقيق.", "The file download started. The export was recorded in the audit log."));
      setForm({ ...form, reason: "" });
    } catch (x) {
      setError(opsError(L, x.message));
    } finally {
      setBusy(false);
    }
  }
  return (
    <BillingPage title={L("سجل التدقيق", "Audit log")}>
      <form className="ops-card ops-form" onSubmit={submit} aria-labelledby="audit-export-title" data-testid="audit-export">
        <h2 id="audit-export-title">{L("تصدير CSV", "Export CSV")}</h2>
        <p className="ops-meta">
          {L("المدة القصوى 90 يومًا. السبب مطلوب ويُسجَّل مع التصدير.", "Up to 90 days. A reason is required and is recorded with the export.")}
        </p>
        <div className="ops-row">
          <label>
            {L("من", "From")}
            <input type="date" value={form.from} max={form.to} onChange={(e) => setForm({ ...form, from: e.target.value })} />
          </label>
          <label>
            {L("إلى", "To")}
            <input type="date" value={form.to} min={form.from} onChange={(e) => setForm({ ...form, to: e.target.value })} />
          </label>
        </div>
        <label>
          {L("السبب (10 أحرف على الأقل)", "Reason (at least 10 characters)")}
          <textarea rows={2} maxLength={400} dir="auto" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
        </label>
        {error && (
          <p role="alert" className="bill-error">
            {error}
          </p>
        )}
        <Notice text={notice} />
        <div>
          <button type="submit" className="button button-accent" disabled={busy} aria-busy={busy}>
            {L("تصدير CSV", "Export CSV")}
          </button>
        </div>
      </form>
      <AdminTabContent tab={tab} setTab={setTab} />
    </BillingPage>
  );
}
