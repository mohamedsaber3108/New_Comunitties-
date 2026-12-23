/* eslint-disable react/prop-types */
// Audit log: the CSV export card (reason and identity check required, up to 90
// days) above the existing read-only viewer.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useRef, useState } from "react";
import { adminDeps } from "../bridge.js";
import { BillingPage, Notice, useLang } from "../billing/shared.jsx";
import { downloadPost, opsError } from "./ops.js";
import "./ops.css";

const iso = (d) => d.toISOString().slice(0, 10);
// Which field an error belongs to, so it can be linked to that field and focused.
const FIELD_OF = { reason_required: "reason", invalid_credentials: "password", invalid_mfa_code: "code" };

export default function AuditPage({ tab, setTab }) {
  const { L } = useLang();
  const { AdminTabContent, useApp } = adminDeps();
  const { user } = useApp();
  const hasMfa = !!user?.mfaEnabled;
  const [form, setForm] = useState(() => ({ from: iso(new Date(Date.now() - 29 * 86400_000)), to: iso(new Date()), reason: "", password: "", code: "" }));
  const [error, setError] = useState({ field: "", text: "" });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const reasonRef = useRef(null);
  const passwordRef = useRef(null);
  const codeRef = useRef(null);
  const fail = (code) => {
    const field = FIELD_OF[code] || "";
    setError({ field, text: opsError(L, code) });
    // Move focus to the field the message is about (after the message is rendered).
    setTimeout(() => (field === "reason" ? reasonRef : field === "password" ? passwordRef : field === "code" ? codeRef : null)?.current?.focus(), 0);
  };
  const invalid = (field) => (error.field === field ? { "aria-invalid": true, "aria-describedby": "audit-export-error" } : {});
  async function submit(e) {
    e.preventDefault();
    setNotice("");
    if (form.reason.trim().length < 10) return fail("reason_required");
    if (!form.password) return fail("invalid_credentials");
    if (hasMfa && !form.code.trim()) return fail("invalid_mfa_code");
    setBusy(true);
    setError({ field: "", text: "" });
    try {
      const payload = { reason: form.reason.trim(), from: form.from, to: form.to, password: form.password };
      if (hasMfa) payload.code = form.code.trim();
      await downloadPost("/audit/export", payload, `audit-${form.from}_to_${form.to}.csv`);
      setNotice(L("بدأ تنزيل الملف. تم تسجيل التصدير في سجل التدقيق.", "The file download started. The export was recorded in the audit log."));
      setForm({ ...form, reason: "", password: "", code: "" });
    } catch (x) {
      fail(x.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <BillingPage title={L("سجل التدقيق", "Audit log")}>
      <form className="ops-card ops-form" onSubmit={submit} noValidate aria-labelledby="audit-export-title" data-testid="audit-export">
        <h2 id="audit-export-title">{L("تصدير CSV", "Export CSV")}</h2>
        <p className="ops-meta">
          {L(
            "المدة القصوى 90 يومًا. السبب مطلوب ويُسجَّل مع التصدير. أكّد هويتك بكلمة المرور" + (hasMfa ? " ورمز التحقق الحالي." : "."),
            "Up to 90 days. A reason is required and is recorded with the export. Confirm it is you with your password" + (hasMfa ? " and a current verification code." : "."),
          )}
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
          <textarea ref={reasonRef} rows={2} maxLength={400} dir="auto" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} {...invalid("reason")} />
        </label>
        <label>
          {L("كلمة المرور", "Password")}
          <input ref={passwordRef} type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} {...invalid("password")} />
        </label>
        {hasMfa && (
          <label>
            {L("رمز التحقق أو رمز الاسترداد", "Verification or recovery code")}
            <input ref={codeRef} type="text" inputMode="text" autoComplete="one-time-code" dir="ltr" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} {...invalid("code")} />
          </label>
        )}
        {error.text && (
          <p id="audit-export-error" role="alert" className="bill-error">
            {error.text}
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
