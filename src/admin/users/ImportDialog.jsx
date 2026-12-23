/* eslint-disable react/prop-types */
// CSV import in two steps. Step 1 sends the file as a practice check
// (?dryRun=true) and shows one line per row. Step 2 runs the real import with
// the dryRunId from step 1; the server refuses it if the file changed.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { Dialog } from "../../ui.jsx";
import { adminDeps } from "../bridge.js";
import { errMsg, rowErrLabel } from "./text.js";

const MAX_BYTES = 1024 * 1024;
const COLUMNS = "name, email, username, phone, persona, language, communities, plan";

export function ImportDialog({ onDone, onClose }) {
  const { useApp, useText, api } = adminDeps();
  const { lang } = useApp();
  const [, L] = useText();
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [report, setReport] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notUtf8, setNotUtf8] = useState(false);
  const fileRef = useRef(null);
  const summaryRef = useRef(null);
  const resultRef = useRef(null);
  // The file input and the buttons that held focus disappear as the steps change:
  // move focus to the message that replaces them so it stays inside the dialog.
  useEffect(() => {
    if (report) summaryRef.current?.focus();
  }, [report]);
  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  async function choose(e) {
    const f = e.target.files?.[0];
    setReport(null);
    setResult(null);
    setError("");
    setNotUtf8(false);
    if (!f) {
      setText("");
      setFileName("");
      return;
    }
    if (f.size > MAX_BYTES) {
      setText("");
      setFileName("");
      setError(errMsg("file_too_large", L, lang));
      return;
    }
    setFileName(f.name);
    const t = await f.text();
    setText(t);
    // Excel on Arabic Windows often saves windows-1256; reading that as UTF-8 leaves U+FFFD.
    setNotUtf8(t.includes("\uFFFD"));
  }
  const send = (qs) => api(`/admin/users/import?${qs}`, { method: "POST", headers: { "Content-Type": "text/csv" }, body: text });

  async function check() {
    if (!text || busy) return;
    setBusy(true);
    setError("");
    try {
      setReport(await send("dryRun=true"));
    } catch (e) {
      setReport(null);
      const fields = e.body?.fields?.length ? ` (${e.body.fields.join(", ")})` : "";
      setError(errMsg(e.message, L, lang) + fields);
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    if (!report || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await send(`dryRunId=${encodeURIComponent(report.dryRunId)}`);
      setResult(r);
      setReport(null);
      onDone();
    } catch (e) {
      setError(errMsg(e.message, L, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog className="perk-apply-panel" aria-labelledby="imp-title" initialFocusRef={fileRef} onClose={onClose}>
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={onClose} />
      <form className="au-dialog" data-testid="import-dialog" onSubmit={(e) => e.preventDefault()}>
        <h2 id="imp-title">{L("استيراد مستخدمين من ملف CSV", "Import users from a CSV file")}</h2>
        <p className="au-help" dir="auto">
          {L(
            `الأعمدة المسموحة: ${COLUMNS}. العمودان name و email مطلوبان، وبقية الأعمدة اختيارية (communities مفصولة بـ ;). حتى 500 صف و1 ميغابايت. سيصل كل مستخدم جديد رابط لتعيين كلمة المرور.`,
            `Allowed columns: ${COLUMNS}. name and email are required, the rest are optional (communities separated by ;). Up to 500 rows and 1 MB. Each new user gets a link to set a password.`,
          )}
        </p>
        {!result && (
          <label>
            {L("ملف CSV", "CSV file")}
            <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={choose} data-testid="import-file" />
          </label>
        )}
        {notUtf8 && !result && (
          <p className="au-notice" role="alert" data-testid="import-encoding" dir="auto">
            {L(
              "هذا الملف ليس بترميز UTF-8، فبعض الحروف (مثل الأسماء العربية) ستظهر كعلامة �. في Excel اختر «حفظ باسم» ثم «CSV UTF-8 (محدد بفاصلة)» واختر الملف من جديد.",
              "This file does not look like UTF-8, so some characters (such as Arabic names) will show as �. In Excel choose Save As, then “CSV UTF-8 (Comma delimited)”, and pick the file again.",
            )}
          </p>
        )}
        {error && (
          <p className="au-notice" role="alert" data-testid="import-error" dir="auto">
            {error}
          </p>
        )}
        {report && (
          <div data-testid="import-report">
            <p role="status" tabIndex={-1} ref={summaryRef} data-testid="import-summary">
              {L(
                `فحص تجريبي: ${report.total} صف، ${report.valid} صالح، ${report.invalid} فيه مشكلة. لم يُنشأ شيء بعد.`,
                `Practice check: ${report.total} rows, ${report.valid} valid, ${report.invalid} with a problem. Nothing has been created yet.`,
              )}
            </p>
            {/* A scrollable region must be reachable by keyboard (WCAG 2.1.1). */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <div className="au-scroll" tabIndex={0} role="region" aria-label={L("نتيجة الفحص لكل صف (قابلة للتمرير)", "Check result for each row (scrollable)")}>
              <table className="au-table au-report">
                <caption className="sr-only">{L("نتيجة الفحص لكل صف", "Check result for each row")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{L("الصف", "Row")}</th>
                    <th scope="col">{L("البريد", "Email")}</th>
                    <th scope="col">{L("النتيجة", "Result")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.row} data-testid="import-row" data-ok={r.ok ? "true" : "false"}>
                      <td>{r.row}</td>
                      <td dir="ltr" style={{ textAlign: "start" }}>
                        {r.email}
                      </td>
                      <td>{r.ok ? L("صالح", "OK") : r.errors.map((c) => rowErrLabel(c, L)).join("، ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {result && (
          <p className="au-notice au-notice-ok" role="status" tabIndex={-1} ref={resultRef} data-testid="import-result">
            {L(
              `اكتمل الاستيراد: أُنشئ ${result.created} وتعذّر ${result.failed}.`,
              `Import finished: ${result.created} created, ${result.failed} failed.`,
            )}
          </p>
        )}
        <div className="au-actions">
          {!result && !report && (
            <button type="button" className="button button-accent" disabled={!text || busy} aria-busy={busy} onClick={check} data-testid="import-check">
              {L("فحص تجريبي", "Run practice check")}
            </button>
          )}
          {report && (
            <button type="button" className="button button-accent" disabled={busy || report.valid === 0} aria-busy={busy} onClick={run} data-testid="import-run">
              {L(`استيراد ${report.valid} صف صالح`, `Import ${report.valid} valid rows`)}
            </button>
          )}
          <button type="button" className="button button-outline" onClick={onClose}>
            {result ? L("إغلاق", "Close") : L("إلغاء", "Cancel")}
          </button>
          {fileName && !result && <small dir="ltr">{fileName}</small>}
        </div>
      </form>
    </Dialog>
  );
}
