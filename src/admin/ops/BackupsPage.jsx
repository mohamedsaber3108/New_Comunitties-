// Backups (super_admin). Lists backup files, starts "Back up now", downloads a
// backup (step-up) and asks for a restore. The app NEVER restores: a restore
// request is a two-person approval, and the owner runs the command on the server.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { BillingPage, Loadable, Notice, useLang, useLoad } from "../billing/shared.jsx";
import StepUpDialog from "./StepUpDialog.jsx";
import { downloadPost, fmtDateTime, fmtSize, opsError, post, ARIA } from "./ops.js";
import "./ops.css";

const RUN_LABEL = { running: ["قيد التنفيذ", "Running"], ok: ["نجحت", "Succeeded"], failed: ["فشلت", "Failed"], timeout: ["انتهت المهلة", "Timed out"] };

export default function BackupsPage() {
  const { L, lang } = useLang();
  const state = useLoad("/ops/backups");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null); // { kind: "download" | "restore", item }
  const [restore, setRestore] = useState(null); // { item } after a request was created
  const data = state.data;
  const running = !!data?.running;
  const reload = state.reload;
  const wasRunning = useRef(false);

  // While a backup runs, check again every 4 seconds.
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [running, reload]);

  // When a running backup ends, say how it ended (screen readers hear the status line).
  const latest = data?.runs?.[0];
  const loading = state.loading;
  const text = useRef(L);
  useEffect(() => {
    text.current = L;
  });
  useEffect(() => {
    if (loading) return;
    if (running) {
      wasRunning.current = true;
      return;
    }
    if (!wasRunning.current || !data) return;
    wasRunning.current = false;
    const t = text.current;
    setNotice(
      latest?.status === "ok"
        ? t("انتهت النسخة الاحتياطية بنجاح.", "The backup finished successfully.")
        : t("انتهت النسخة الاحتياطية دون نجاح. راجع الحالة في الجدول وسجل الأخطاء.", "The backup ended without success. See the status in the table and the error log."),
    );
  }, [loading, running, data, latest]);

  async function backUpNow() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await post("/ops/backups/run", {});
      wasRunning.current = true; // the next reload may already show a finished run
      setNotice(L("بدأت النسخة الاحتياطية. قد تستغرق بضع دقائق.", "The backup started. It can take a few minutes."));
      reload();
    } catch (e) {
      setError(opsError(L, e.message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <BillingPage
      title={L("النسخ الاحتياطية", "Backups")}
      actions={
        <button type="button" className="button button-accent" disabled={busy || running} aria-busy={running} onClick={backUpNow} data-testid="backup-now">
          {running ? L("جارٍ النسخ…", "Backing up…") : L("نسخ احتياطي الآن", "Back up now")}
        </button>
      }
    >
      <p className="ops-warn" role="note">
        {L(
          "استعادة قاعدة البيانات لا تتم من هذه الصفحة أبدًا. تتم على الخادم بواسطة مالك النظام فقط، وبعد موافقة مدير عام ثانٍ.",
          "Restoring the database is never done from this page. The owner does it on the server, after a second super admin approves.",
        )}
      </p>
      <Notice text={notice} />
      {error && (
        <p role="alert" className="bill-error">
          {error}
        </p>
      )}
      <Loadable state={state} isEmpty={false} empty={{ title: "", body: "" }}>
        {data && !data.dirOk && (
          <p className="ops-warn" role="status">
            {L("مجلد النسخ الاحتياطية غير موجود أو لا يمكن قراءته على الخادم.", "The backup folder does not exist or cannot be read on the server.")}
          </p>
        )}
        <div className="ops-card">
          <h2>{L("الملفات", "Files")}</h2>
          <p className="ops-meta ops-ltr">{data?.dir}</p>
          {data?.items?.length ? (
            <table className="bill-table" {...ARIA.table}>
              <caption className="sr-only">{L("ملفات النسخ الاحتياطي", "Backup files")}</caption>
              <thead {...ARIA.rowgroup}>
                <tr {...ARIA.row}>
                  <th scope="col" {...ARIA.head}>{L("الملف", "File")}</th>
                  <th scope="col" {...ARIA.head}>{L("التاريخ", "Date")}</th>
                  <th scope="col" {...ARIA.head} className="bill-num">{L("الحجم", "Size")}</th>
                  <th scope="col" {...ARIA.head}>{L("إجراءات", "Actions")}</th>
                </tr>
              </thead>
              <tbody {...ARIA.rowgroup}>
                {data.items.map((b) => (
                  <tr key={b.id} {...ARIA.row} data-testid="backup-row">
                    <td {...ARIA.cell} data-label={L("الملف", "File")} className="ops-ltr">
                      {b.file}
                    </td>
                    <td {...ARIA.cell} data-label={L("التاريخ", "Date")}>{fmtDateTime(b.createdAt, lang)}</td>
                    <td {...ARIA.cell} data-label={L("الحجم", "Size")} className="bill-num">
                      {fmtSize(b.sizeBytes, lang)}
                    </td>
                    <td {...ARIA.cell} data-label={L("إجراءات", "Actions")}>
                      <div className="bill-cell-actions">
                        <button type="button" className="button button-outline" aria-label={`${L("تنزيل", "Download")} ${b.file}`} onClick={() => setDialog({ kind: "download", item: b })}>
                          {L("تنزيل", "Download")}
                        </button>
                        <button type="button" className="button button-outline" aria-label={`${L("طلب استعادة", "Request restore")} ${b.file}`} onClick={() => setDialog({ kind: "restore", item: b })}>
                          {L("طلب استعادة", "Request restore")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="ops-meta">{L("لا توجد ملفات نسخ احتياطي.", "No backup files.")}</p>
          )}
        </div>

        {restore && (
          <div className="ops-card" role="status" data-testid="restore-requested">
            <h2>{L("تم إنشاء طلب الاستعادة", "Restore request created")}</h2>
            <p>
              {L(
                "ينتظر الطلب موافقة مدير عام آخر في صفحة الموافقات. لم يتغير شيء في قاعدة البيانات. عند الموافقة، ينفذ المالك الأمر التالي على الخادم:",
                "The request now waits for another super admin in Approvals. Nothing has changed in the database. After approval, the owner runs this command on the server:",
              )}
            </p>
            <pre className="ops-cmd">{restore.item.restoreCommand}</pre>
            <p className="ops-warn">
              {L(
                "تحذير: الأمر أعلاه يستعيد في قاعدة فارغة للفحص. الكتابة فوق قاعدة الإنتاج تحتاج FORCE_OVERWRITE=yes وتوقف التطبيق. استبدل USER وPASSWORD وHOST بقيم قاعدتك.",
                "Warning: the command above restores into an empty database for checking. Overwriting production needs FORCE_OVERWRITE=yes and stops the app. Replace USER, PASSWORD and HOST with your database values.",
              )}
            </p>
          </div>
        )}

        <div className="ops-card">
          <h2>{L("آخر عمليات النسخ من هنا", "Recent runs from this page")}</h2>
          {data?.runs?.length ? (
            <table className="bill-table" {...ARIA.table}>
              <caption className="sr-only">{L("آخر عمليات النسخ الاحتياطي من هذه الصفحة", "Recent backup runs from this page")}</caption>
              <thead {...ARIA.rowgroup}>
                <tr {...ARIA.row}>
                  <th scope="col" {...ARIA.head}>{L("البدء", "Started")}</th>
                  <th scope="col" {...ARIA.head}>{L("بواسطة", "By")}</th>
                  <th scope="col" {...ARIA.head}>{L("الحالة", "Status")}</th>
                  <th scope="col" {...ARIA.head}>{L("الملف", "File")}</th>
                  <th scope="col" {...ARIA.head} className="bill-num">{L("الحجم", "Size")}</th>
                </tr>
              </thead>
              <tbody {...ARIA.rowgroup}>
                {data.runs.map((r) => (
                  <tr key={r.id} {...ARIA.row}>
                    <td {...ARIA.cell} data-label={L("البدء", "Started")}>{fmtDateTime(r.startedAt, lang)}</td>
                    <td {...ARIA.cell} data-label={L("بواسطة", "By")}>
                      <bdi>{r.startedBy?.name || "—"}</bdi>
                    </td>
                    <td {...ARIA.cell} data-label={L("الحالة", "Status")}>
                      <span className={`bill-chip ops-chip-${r.status}`}>{RUN_LABEL[r.status] ? L(...RUN_LABEL[r.status]) : r.status}</span>
                      {r.error && <div className="ops-meta ops-ltr">{r.error}</div>}
                    </td>
                    <td {...ARIA.cell} data-label={L("الملف", "File")} className="ops-ltr">
                      {r.file || "—"}
                    </td>
                    <td {...ARIA.cell} data-label={L("الحجم", "Size")} className="bill-num">
                      {r.sizeBytes ? fmtSize(r.sizeBytes, lang) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="ops-meta">{L("لا عمليات بعد. النسخ الليلي التلقائي لا يظهر هنا لكن ملفه يظهر أعلاه.", "No runs yet. The nightly automatic backup is not listed here, but its file is shown above.")}</p>
          )}
        </div>
      </Loadable>

      {dialog?.kind === "download" && (
        <StepUpDialog
          askReason
          title={L("تنزيل نسخة احتياطية", "Download a backup")}
          intro={<span className="ops-ltr">{dialog.item.file}</span>}
          submitLabel={L("تنزيل", "Download")}
          onClose={() => setDialog(null)}
          onSubmit={async ({ password, code, reason }) => {
            await downloadPost(`/ops/backups/${dialog.item.id}/download`, { password, code, reason }, dialog.item.file);
            setDialog(null);
            setNotice(L("بدأ التنزيل. النسخة تحتوي بيانات شخصية: احفظها في مكان آمن.", "The download started. The file holds personal data: keep it somewhere safe."));
          }}
        />
      )}
      {dialog?.kind === "restore" && (
        <StepUpDialog
          askReason
          title={L("طلب استعادة", "Request a restore")}
          intro={
            <>
              <span className="ops-ltr">{dialog.item.file}</span>
              <br />
              {L("هذا ينشئ طلب موافقة فقط. لا يُنفَّذ شيء من التطبيق.", "This only creates an approval request. The app runs nothing.")}
            </>
          }
          submitLabel={L("إنشاء الطلب", "Create request")}
          onClose={() => setDialog(null)}
          onSubmit={async ({ password, code, reason }) => {
            await post(`/ops/backups/${dialog.item.id}/request-restore`, { password, code, reason });
            setRestore({ item: dialog.item });
            setDialog(null);
          }}
        />
      )}
    </BillingPage>
  );
}
