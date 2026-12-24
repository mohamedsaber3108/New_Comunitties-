// /admin/growth/broadcasts/templates: reusable plain-text messages (create, edit, delete).
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { FileText } from "lucide-react";
import { Empty } from "../../ui.jsx";
import { useBc, errorText, BackLink, ConfirmDialog, BASE } from "./kit.jsx";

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
  // Field errors: { name?, subject?, body? } -> text. Each one is tied to its inputs.
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => {
    setErrors({});
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };
  const FIRST = { name: "tpl-name", subject: "tpl-subject-ar", body: "tpl-body-ar" };
  const KEY_OF = { name: "tpl_name", subjectAr: "tpl_subject", subjectEn: "tpl_subject", bodyAr: "tpl_body", bodyEn: "tpl_body" };
  // aria props for an input: invalid and described by its error when it has one.
  const aria = (field) => {
    const group = KEY_OF[field];
    const key = group === "tpl_name" ? "name" : group === "tpl_subject" ? "subject" : "body";
    return errors[key] ? { "aria-invalid": true, "aria-describedby": `tpl-${key}-err` } : {};
  };
  function invalid(next) {
    setErrors(next);
    const first = ["name", "subject", "body"].find((k) => next[k]);
    if (first) setTimeout(() => document.getElementById(FIRST[first])?.focus(), 0);
  }

  function reset() {
    setEditing(null);
    setForm(BLANK);
    setErrors({});
  }
  async function save(e) {
    e.preventDefault();
    const next = {};
    if (form.name.trim().length < 2) next.name = L("الاسم من حرفين على الأقل.", "Give a name of at least 2 characters.");
    if (!form.bodyAr.trim() && !form.bodyEn.trim()) next.body = L("اكتب النص بالعربية أو الإنجليزية.", "Write the body in Arabic or English.");
    if (next.name || next.body) return invalid(next);
    setErrors({});
    setBusy(true);
    try {
      const body = JSON.stringify(form);
      if (editing) await api(`/admin/broadcast-templates/${editing}`, { method: "PATCH", body });
      else await api("/admin/broadcast-templates", { method: "POST", body });
      celebrate(editing ? L("حُفظ القالب", "Template saved") : L("أُضيف القالب", "Template added"));
      reset();
      setRefresh((n) => n + 1);
    } catch (err) {
      const key = { invalid_name: "name", invalid_subject: "subject", invalid_body: "body" }[err?.message];
      if (key) invalid({ [key]: errorText(L, err.message) });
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
          <input id="tpl-name" value={form.name} onChange={set("name")} maxLength={120} dir="auto" {...aria("name")} />
        </label>
        <div className="bc-grid">
          <label>
            {L("العنوان (عربي)", "Subject (Arabic)")}
            <input id="tpl-subject-ar" value={form.subjectAr} onChange={set("subjectAr")} maxLength={200} dir="rtl" {...aria("subjectAr")} />
          </label>
          <label>
            {L("العنوان (إنجليزي)", "Subject (English)")}
            <input id="tpl-subject-en" value={form.subjectEn} onChange={set("subjectEn")} maxLength={200} dir="ltr" {...aria("subjectEn")} />
          </label>
          <label>
            {L("النص (عربي)", "Body (Arabic)")}
            <textarea id="tpl-body-ar" rows={5} value={form.bodyAr} onChange={set("bodyAr")} maxLength={2000} dir="rtl" {...aria("bodyAr")} />
          </label>
          <label>
            {L("النص (إنجليزي)", "Body (English)")}
            <textarea id="tpl-body-en" rows={5} value={form.bodyEn} onChange={set("bodyEn")} maxLength={2000} dir="ltr" {...aria("bodyEn")} />
          </label>
        </div>
        {["name", "subject", "body"].map((k) =>
          errors[k] ? (
            <p key={k} role="alert" id={`tpl-${k}-err`} className="bc-error">
              {errors[k]}
            </p>
          ) : null,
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
