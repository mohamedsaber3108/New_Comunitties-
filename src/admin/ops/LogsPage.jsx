// Error log viewer (super_admin, read only): the last 500 warn and error
// entries kept in the server's memory. Emails and tokens are removed on the server.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { BillingPage, Loadable, useLang, useLoad } from "../billing/shared.jsx";
import { fmtDateTime, fmtNum, query } from "./ops.js";
import "./ops.css";

export default function LogsPage() {
  const { L, lang } = useLang();
  const [level, setLevel] = useState("");
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState({ level: "", q: "" });
  const state = useLoad(`/ops/logs${query({ level: applied.level, q: applied.q, limit: 200 })}`);
  const items = state.data?.items || [];
  return (
    <BillingPage title={L("سجل الأخطاء", "Error log")}>
      <p className="ops-meta">
        {L(
          "للقراءة فقط. آخر 500 تحذير وخطأ منذ تشغيل الخادم، وتُمسح عند إعادة التشغيل. تُحذف البريدات والرموز السرية من النص. السجل الكامل في سجلات الخادم.",
          "Read only. The last 500 warnings and errors since the server started; cleared on restart. Emails and tokens are removed from the text. The full log is in the server journal.",
        )}
      </p>
      <form
        className="ops-row"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied({ level, q: q.trim() });
        }}
      >
        <label>
          {L("المستوى", "Level")}
          <select value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">{L("الكل", "All")}</option>
            <option value="error">{L("خطأ", "Error")}</option>
            <option value="warn">{L("تحذير", "Warning")}</option>
          </select>
        </label>
        <label>
          {L("بحث في النص", "Search text")}
          <input type="search" value={q} maxLength={100} dir="auto" onChange={(e) => setQ(e.target.value)} />
        </label>
        <button type="submit" className="button button-outline">
          {L("تصفية", "Filter")}
        </button>
        <button type="button" className="button button-outline" onClick={state.reload}>
          {L("تحديث", "Refresh")}
        </button>
      </form>
      <p className="sr-only" role="status" aria-live="polite">
        {state.data ? L(`${fmtNum(items.length, lang)} إدخال`, `${fmtNum(items.length, lang)} entries`) : ""}
      </p>
      <Loadable state={state} isEmpty={!items.length} empty={{ title: L("لا توجد إدخالات", "No entries"), body: L("لا تحذيرات أو أخطاء مطابقة.", "No matching warnings or errors.") }}>
        <ul className="ops-log" data-testid="log-list">
          {items.map((e) => (
            <li key={e.id} className={`ops-level-${e.level}`}>
              <div>
                <span className={`bill-chip ${e.level === "error" ? "ops-chip-failed" : ""}`}>{e.level === "error" ? L("خطأ", "Error") : L("تحذير", "Warning")}</span>{" "}
                <span className="ops-meta">{fmtDateTime(e.ts, lang)}</span>
              </div>
              <strong className="ops-ltr">{e.msg}</strong>
              {e.meta && <pre>{e.meta}</pre>}
            </li>
          ))}
        </ul>
      </Loadable>
    </BillingPage>
  );
}
