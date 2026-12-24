/* eslint-disable react/prop-types */
// Status page incidents: post an incident, move it through its steps, mark it
// resolved. What is written here appears on the public /status page, so it is
// plain text in both languages and never internal detail (no hostnames, no
// stack traces, no secrets).
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { BillingPage, Loadable, Notice, useLang, useLoad } from "../billing/shared.jsx";
import { billingApi, errorText } from "../billing/api.js";
import { fmtDateTime, post } from "./ops.js";
import "./ops.css";

const STEPS = { investigating: ["قيد الفحص", "Investigating"], identified: ["تم تحديد السبب", "Identified"], monitoring: ["تحت المراقبة", "Monitoring"], resolved: ["تم الحل", "Resolved"] };
const IMPACTS = { minor: ["بسيط", "Minor"], major: ["كبير", "Major"], critical: ["حرج", "Critical"] };
const EMPTY = { titleAr: "", titleEn: "", bodyAr: "", bodyEn: "", impact: "minor", status: "investigating" };

export default function IncidentsPage() {
  const { L, lang } = useLang();
  const state = useLoad("/incidents");
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const items = state.data?.items || [];
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function create(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await post("/incidents", form);
      setForm(EMPTY);
      setNotice(L("نُشر الحادث على صفحة الحالة.", "The incident is posted on the status page."));
      state.reload();
    } catch (x) {
      setError(x.message === "invalid_incident" ? L("راجع العنوان بالعربية والإنجليزية (3 أحرف على الأقل).", "Check the title in Arabic and English (at least 3 characters).") : errorText(L, x.message));
    } finally {
      setBusy(false);
    }
  }
  async function update(item, status) {
    setError("");
    try {
      await billingApi(`/incidents/${item.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setNotice(L("تم تحديث الحادث.", "The incident was updated."));
      state.reload();
    } catch (x) {
      setError(errorText(L, x.message));
    }
  }

  return (
    <BillingPage title={L("حوادث صفحة الحالة", "Status page incidents")}>
      <Notice text={notice} />
      {error && (
        <p role="alert" className="bill-error">
          {error}
        </p>
      )}
      <form className="ops-card ops-form" onSubmit={create} data-testid="incident-form">
        <h2>{L("نشر حادث", "Post an incident")}</h2>
        <p className="ops-meta">{L("يظهر هذا النص للجميع في صفحة /status. لا تكتب تفاصيل داخلية.", "Everyone sees this text on /status. Do not write internal details.")}</p>
        <div className="ops-row">
          <label>
            {L("العنوان بالعربية", "Title (Arabic)")}
            <input value={form.titleAr} onChange={set("titleAr")} required minLength={3} maxLength={160} dir="rtl" />
          </label>
          <label>
            {L("العنوان بالإنجليزية", "Title (English)")}
            <input value={form.titleEn} onChange={set("titleEn")} required minLength={3} maxLength={160} dir="ltr" />
          </label>
        </div>
        <div className="ops-row">
          <label>
            {L("التفاصيل بالعربية", "Details (Arabic)")}
            <textarea rows={3} value={form.bodyAr} onChange={set("bodyAr")} maxLength={2000} dir="rtl" />
          </label>
          <label>
            {L("التفاصيل بالإنجليزية", "Details (English)")}
            <textarea rows={3} value={form.bodyEn} onChange={set("bodyEn")} maxLength={2000} dir="ltr" />
          </label>
        </div>
        <div className="ops-row">
          <label>
            {L("الأثر", "Impact")}
            <select value={form.impact} onChange={set("impact")}>
              {Object.entries(IMPACTS).map(([k, v]) => (
                <option key={k} value={k}>
                  {L(...v)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("الحالة", "Status")}
            <select value={form.status} onChange={set("status")}>
              {Object.entries(STEPS).map(([k, v]) => (
                <option key={k} value={k}>
                  {L(...v)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button className="button button-accent" disabled={busy}>
          {L("نشر الحادث", "Post incident")}
        </button>
      </form>
      <Loadable state={state} isEmpty={!items.length} empty={{ title: L("لا توجد حوادث", "No incidents"), body: L("الصفحة العامة تعرض «كل الخدمات تعمل».", "The public page shows “All systems operational”.") }}>
        <ul className="ops-log" data-testid="incident-list">
          {items.map((i) => (
            <li key={i.id}>
              <strong dir="auto">{lang === "ar" ? i.titleAr : i.titleEn}</strong>
              <span className="ops-meta">
                {L(...IMPACTS[i.impact])} · {fmtDateTime(i.startedAt, lang)}
                {i.resolvedAt ? ` → ${fmtDateTime(i.resolvedAt, lang)}` : ""}
              </span>
              <label>
                {L("الحالة", "Status")}
                <select value={i.status} onChange={(e) => update(i, e.target.value)} aria-label={`${L("حالة الحادث", "Incident status")}: ${lang === "ar" ? i.titleAr : i.titleEn}`}>
                  {Object.entries(STEPS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {L(...v)}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      </Loadable>
    </BillingPage>
  );
}
