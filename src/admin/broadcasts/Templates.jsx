// /admin/growth/broadcasts/templates: reusable plain-text messages (create, edit, delete).
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { FileText } from "lucide-react";
import { Empty } from "../../ui.jsx";
import { useBc, BackLink, ConfirmDialog, BASE } from "./kit.jsx";

const BLANK = { name: "", subjectAr: "", subjectEn: "", bodyAr: "", bodyEn: "" };

export default function Templates() {
  const { L, api, useData, Loadable, stateOf, celebrate, fail } = useBc();
  const [refresh, setRefresh] = useState(0);
  const list = useData("/admin/broadcast-templates", refresh);
  const items = list.data?.items || [];
  const [form, setForm] = useState(BLANK);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function reset() {
    setEditing(null);
    setForm(BLANK);
    setError("");
  }
  async function save(e) {
    e.preventDefault();
    if (form.name.trim().length < 2) return setError(L("الاسم من حرفين على الأقل.", "Give a name of at least 2 characters."));
    if (!form.bodyAr.trim() && !form.bodyEn.trim()) return setError(L("اكتب النص بالعربية أو الإنجليزية.", "Write the body in Arabic or English."));
    setError("");
    setBusy(true);
    try {
      const body = JSON.stringify(form);
      if (editing) await api(`/admin/broadcast-templates/${editing}`, { method: "PATCH", body });
      else await api("/admin/broadcast-templates", { method: "POST", body });
      celebrate(editing ? L("حُفظ القالب", "Template saved") : L("أُضيف القالب", "Template added"));
      reset();
      setRefresh((n) => n + 1);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api(`/admin/broadcast-templates/${del.id}`, { method: "DELETE" });
      celebrate(L("حُذف القالب", "Template deleted"));
      if (editing === del.id) reset();
      setRefresh((n) => n + 1);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      setDel(null);
    }
  }

  return (
    <div className="bc-page comm-admin">
      <BackLink to={BASE}>{L("العودة إلى الرسائل الجماعية", "Back to broadcasts")}</BackLink>
      <form className="settings-form comm-form bc-card" onSubmit={save} noValidate aria-label={editing ? L("تعديل قالب", "Edit template") : L("إضافة قالب", "Add a template")}>
        <h2>{editing ? L("تعديل القالب", "Edit template") : L("إضافة قالب", "Add a template")}</h2>
        <p className="bc-note">{L("نص عادي بلا HTML. العنصر النائب الوحيد المسموح: {{name}} (اسم العضو).", "Plain text, no HTML. The only placeholder is {{name}} (the member's name).")}</p>
        <label>
          {L("اسم القالب", "Template name")}
          <input value={form.name} onChange={set("name")} maxLength={120} dir="auto" />
        </label>
        <div className="bc-grid">
          <label>
            {L("العنوان (عربي)", "Subject (Arabic)")}
            <input value={form.subjectAr} onChange={set("subjectAr")} maxLength={200} dir="rtl" />
          </label>
          <label>
            {L("العنوان (إنجليزي)", "Subject (English)")}
            <input value={form.subjectEn} onChange={set("subjectEn")} maxLength={200} dir="ltr" />
          </label>
          <label>
            {L("النص (عربي)", "Body (Arabic)")}
            <textarea rows={5} value={form.bodyAr} onChange={set("bodyAr")} maxLength={2000} dir="rtl" />
          </label>
          <label>
            {L("النص (إنجليزي)", "Body (English)")}
            <textarea rows={5} value={form.bodyEn} onChange={set("bodyEn")} maxLength={2000} dir="ltr" />
          </label>
        </div>
        {error && (
          <p role="alert" className="bc-error">
            {error}
          </p>
        )}
        <div className="bc-actions">
          <button type="submit" className="button" disabled={busy}>
            {editing ? L("حفظ", "Save") : L("إضافة", "Add")}
          </button>
          {editing && (
            <button type="button" className="button button-outline" onClick={reset}>
              {L("إلغاء التعديل", "Cancel edit")}
            </button>
          )}
        </div>
      </form>
      <Loadable {...stateOf(list)}>
        {items.length === 0 ? (
          <Empty icon={FileText} title={L("لا توجد قوالب", "No templates yet")} body={L("احفظ نصًا لتعيد استخدامه.", "Save a text to reuse it.")} />
        ) : (
          <div className="comm-table-wrap">
            <table className="comm-table">
              <caption className="sr-only">{L("القوالب", "Templates")}</caption>
              <thead>
                <tr>
                  <th scope="col">{L("الاسم", "Name")}</th>
                  <th scope="col">{L("العنوان", "Subject")}</th>
                  <th scope="col">{L("إجراءات", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((t) => (
                  <tr key={t.id} data-name={t.name}>
                    <th scope="row" dir="auto">
                      {t.name}
                    </th>
                    <td dir="auto">{L(t.subjectAr || t.subjectEn, t.subjectEn || t.subjectAr)}</td>
                    <td>
                      <div className="comm-actions">
                        <button
                          type="button"
                          className="button button-outline"
                          aria-label={`${L("تعديل", "Edit")} ${t.name}`}
                          onClick={() => {
                            setEditing(t.id);
                            setForm({ name: t.name, subjectAr: t.subjectAr, subjectEn: t.subjectEn, bodyAr: t.bodyAr, bodyEn: t.bodyEn });
                          }}
                        >
                          {L("تعديل", "Edit")}
                        </button>
                        <button type="button" className="button button-outline" aria-label={`${L("حذف", "Delete")} ${t.name}`} onClick={() => setDel(t)}>
                          {L("حذف", "Delete")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loadable>
      {del && (
        <ConfirmDialog
          title={L("حذف القالب؟", "Delete this template?")}
          lines={[del.name, L("الرسائل التي أُنشئت منه لا تتأثر.", "Broadcasts made from it are not changed.")]}
          confirmLabel={L("حذف", "Delete")}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy}
          onCancel={() => setDel(null)}
          onConfirm={remove}
        />
      )}
    </div>
  );
}
