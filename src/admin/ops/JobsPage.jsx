/* eslint-disable react/prop-types */
// Job scheduler: the scheduled jobs with last run, last result, next run and
// "running", plus "Run now" for the allow-listed housekeeping job (super_admin).
// The existing outbox list (retry failed emails) stays below.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useState } from "react";
import { adminDeps } from "../bridge.js";
import { BillingPage, Loadable, Notice, useLang, useLoad } from "../billing/shared.jsx";
import { everyText, fmtDateTime, opsError, post, ARIA } from "./ops.js";
import "./ops.css";

const NAMES = {
  payment_maintenance: ["صيانة المدفوعات", "Payment maintenance"],
  notification_digests: ["ملخصات الإشعارات", "Notification digests"],
  event_reminders: ["تذكيرات الفعاليات", "Event reminders"],
  housekeeping: ["التنظيف الدوري للبيانات", "Data housekeeping"],
};

export default function JobsPage({ tab, setTab }) {
  const { L, lang } = useLang();
  const { useApp, AdminTabContent } = adminDeps();
  const { user } = useApp();
  const state = useLoad("/ops/jobs");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const items = state.data?.items || [];
  const anyRunning = items.some((j) => j.running);
  const reload = state.reload;
  useEffect(() => {
    if (!anyRunning) return undefined;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [anyRunning, reload]);

  async function runNow(name) {
    setBusy(name);
    setError("");
    const job = items.find((j) => j.name === name);
    const title = job ? label(job) : name;
    setNotice(L(`بدأ تشغيل: ${title}`, `Started: ${title}`));
    try {
      await post(`/ops/jobs/${name}/run`, {});
      setNotice(L("اكتملت المهمة.", "The job finished.") + " " + title);
    } catch (e) {
      setError(opsError(L, e.message));
    } finally {
      setBusy("");
      reload();
    }
  }
  const label = (j) => (NAMES[j.name] ? L(...NAMES[j.name]) : j.name);
  const status = (j) =>
    j.running ? L("قيد التشغيل", "Running") : j.lastStatus === "ok" ? L("نجحت", "Succeeded") : j.lastStatus === "failed" ? L("فشلت", "Failed") : L("لم تعمل بعد", "Not run yet");

  return (
    <BillingPage title={L("المهام الخلفية", "Background jobs")}>
      <div className="ops-card">
        <h2>{L("المهام المجدولة", "Scheduled jobs")}</h2>
        <p className="ops-meta">
          {L("الأوقات تُحسب من آخر تشغيل للخادم. «تشغيل الآن» متاح للتنظيف الدوري فقط.", "Times count from the last server start. “Run now” is available for housekeeping only.")}
        </p>
        <Notice text={notice} />
        {error && (
          <p role="alert" className="bill-error">
            {error}
          </p>
        )}
        <Loadable state={state} isEmpty={!items.length} empty={{ title: L("لا مهام مجدولة", "No scheduled jobs"), body: L("المهام تُسجَّل عند تشغيل الخادم.", "Jobs register when the server starts.") }}>
          <table className="bill-table" {...ARIA.table} data-testid="jobs-table">
            <caption className="sr-only">{L("المهام المجدولة", "Scheduled jobs")}</caption>
            <thead {...ARIA.rowgroup}>
              <tr {...ARIA.row}>
                <th scope="col" {...ARIA.head}>{L("المهمة", "Job")}</th>
                <th scope="col" {...ARIA.head}>{L("الجدول", "Schedule")}</th>
                <th scope="col" {...ARIA.head}>{L("آخر تشغيل", "Last run")}</th>
                <th scope="col" {...ARIA.head}>{L("آخر نتيجة", "Last result")}</th>
                <th scope="col" {...ARIA.head}>{L("التشغيل القادم", "Next run")}</th>
                <th scope="col" {...ARIA.head}>{L("إجراء", "Action")}</th>
              </tr>
            </thead>
            <tbody {...ARIA.rowgroup}>
              {items.map((j) => (
                <tr key={j.name} {...ARIA.row}>
                  <td {...ARIA.cell} data-label={L("المهمة", "Job")}>
                    <strong>{label(j)}</strong>
                    <div className="ops-meta ops-ltr">{j.name}</div>
                  </td>
                  <td {...ARIA.cell} data-label={L("الجدول", "Schedule")}>{everyText(L, lang, j.intervalMs)}</td>
                  <td {...ARIA.cell} data-label={L("آخر تشغيل", "Last run")}>{fmtDateTime(j.lastFinishedAt || j.lastStartedAt, lang)}</td>
                  <td {...ARIA.cell} data-label={L("آخر نتيجة", "Last result")}>
                    <span className={`bill-chip ops-chip-${j.running ? "running" : j.lastStatus || "none"}`}>{status(j)}</span>
                    {j.lastError && <div className="ops-meta ops-ltr">{j.lastError}</div>}
                    {j.lastResult && <div className="ops-meta ops-ltr">{j.lastResult}</div>}
                  </td>
                  <td {...ARIA.cell} data-label={L("التشغيل القادم", "Next run")}>{fmtDateTime(j.nextRunAt, lang)}</td>
                  <td {...ARIA.cell} data-label={L("إجراء", "Action")}>
                    {j.canRunNow && user.role === "super_admin" ? (
                      <button type="button" className="button button-outline" aria-label={`${L("تشغيل الآن", "Run now")}: ${label(j)}`} disabled={j.running || busy === j.name} onClick={() => runNow(j.name)} data-testid={`run-now-${j.name}`}>
                        {L("تشغيل الآن", "Run now")}
                      </button>
                    ) : (
                      <span className="ops-meta">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Loadable>
      </div>
      <AdminTabContent tab={tab} setTab={setTab} />
    </BillingPage>
  );
}
