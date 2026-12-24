/* eslint-disable react/prop-types */
// Feature flags: a table with an on/off switch, who sees each flag (roles and a
// percentage rollout), create and edit in a dialog, and delete with a confirm.
// Flags the site's code reads are marked built-in and cannot be deleted. The
// server checks everything again and audits every change.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Dialog } from "../../ui.jsx";
import { ConfirmDialog, useKit } from "../communities/kit.jsx";

const ROLES = [
  ["member", "عضو", "Member"],
  ["moderator", "مشرف", "Moderator"],
  ["admin", "مدير", "Admin"],
  ["super_admin", "مدير عام", "Super admin"],
];
const BLANK = { key: "", enabled: false, descriptionAr: "", descriptionEn: "", roles: [], rolloutPercent: 100 };

const errorText = (L, code) =>
  ({
    invalid_key: L("المفتاح: حروف إنجليزية صغيرة وأرقام و _ ويبدأ بحرف (2 إلى 64).", "Key: lowercase letters, digits and _, starting with a letter (2 to 64)."),
    flag_exists: L("هذا المفتاح موجود.", "That key already exists."),
    flag_builtin: L("هذه ميزة أساسية يستخدمها الموقع ولا يمكن حذفها.", "This flag is used by the site and cannot be deleted."),
    invalid_roles: L("الأدوار غير صالحة.", "Those roles are not valid."),
    invalid_percent: L("النسبة رقم صحيح من 0 إلى 100.", "The percentage is a whole number from 0 to 100."),
    invalid_description: L("الوصف أطول من 240 حرفًا.", "A description is over 240 characters."),
    invalid_flag: L("طلب غير صالح.", "Invalid request."),
  })[code] || L("تعذّر إكمال الطلب. حاول مرة أخرى.", "The request could not be completed. Try again.");

// Which input an error belongs to, so it can be marked and focused.
const ERROR_FIELD = { invalid_key: "flag-key", flag_exists: "flag-key", invalid_percent: "flag-percent", invalid_description: "flag-desc-ar" };
const KEY_RE = /^(?=.{2,64}$)[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/;

function FlagDialog({ flag, onClose, onSaved }) {
  const { L, lang, api } = useKit();
  const editing = !!flag;
  const [f, setF] = useState(editing ? { ...flag } : BLANK);
  const [percent, setPercent] = useState(String(f.rolloutPercent));
  const [err, setErr] = useState(null); // { text, field }
  const [busy, setBusy] = useState(false);
  const firstRef = useRef(null);
  const toggleRole = (r) => setF((x) => ({ ...x, roles: x.roles.includes(r) ? x.roles.filter((y) => y !== r) : [...x.roles, r] }));

  function showError(code) {
    const field = ERROR_FIELD[code] || null;
    setErr({ text: errorText(L, code), field });
    if (field) document.getElementById(field)?.focus();
  }
  // aria-invalid and aria-describedby for the input an error belongs to.
  const bad = (id, extra) => ({
    "aria-invalid": err?.field === id ? "true" : undefined,
    "aria-describedby": [extra, err?.field === id ? "flag-error" : null].filter(Boolean).join(" ") || undefined,
  });

  async function submit(e) {
    e.preventDefault();
    // Check in page order and focus the first field that is not valid.
    const local = !editing && !KEY_RE.test(f.key.trim()) ? "invalid_key" : !/^\d{1,3}$/.test(percent.trim()) || Number(percent) > 100 ? "invalid_percent" : null;
    if (local) {
      showError(local);
      return;
    }
    const body = { enabled: f.enabled, descriptionAr: f.descriptionAr, descriptionEn: f.descriptionEn, roles: f.roles, rolloutPercent: Number(percent) };
    setBusy(true);
    setErr(null);
    try {
      if (editing) await api(`/admin/feature-flags/${encodeURIComponent(flag.key)}`, { method: "PUT", body: JSON.stringify(body) });
      else await api("/admin/feature-flags", { method: "POST", body: JSON.stringify({ ...body, key: f.key.trim() }) });
      onSaved(editing ? L("تم حفظ الميزة", "Feature flag saved") : L("تم إنشاء الميزة", "Feature flag created"));
    } catch (x) {
      showError(x.message);
      setBusy(false);
    }
  }

  return (
    <Dialog className="perk-apply-panel" aria-labelledby="flag-dialog-title" initialFocusRef={firstRef} onClose={onClose}>
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={onClose} />
      <form className="comm-form flag-form" onSubmit={submit} noValidate>
        <h2 id="flag-dialog-title">{editing ? L("تعديل الميزة", "Edit feature flag") : L("ميزة جديدة", "New feature flag")}</h2>
        {err && (
          <p className="field-error" role="alert" id="flag-error">
            {err.text}
          </p>
        )}
        <label>
          {L("المفتاح", "Key")}
          <input id="flag-key" ref={firstRef} dir="ltr" value={f.key} readOnly={editing} maxLength={64} onChange={(e) => setF({ ...f, key: e.target.value })} placeholder="new_feature" {...bad("flag-key")} />
        </label>
        <label className="toggle-row">
          <input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />
          <span>{L("مفعّلة", "Enabled")}</span>
        </label>
        <small>{L("المفتاح الرئيسي: إذا أُطفئ تُغلق الميزة للجميع.", "The master switch: when off, nobody gets the feature.")}</small>
        <label>
          {L("الوصف (عربي)", "Description (Arabic)")}
          <input id="flag-desc-ar" dir="auto" value={f.descriptionAr} maxLength={240} onChange={(e) => setF({ ...f, descriptionAr: e.target.value })} {...bad("flag-desc-ar")} />
        </label>
        <label>
          {L("الوصف (إنجليزي)", "Description (English)")}
          <input dir="auto" value={f.descriptionEn} maxLength={240} onChange={(e) => setF({ ...f, descriptionEn: e.target.value })} />
        </label>
        <fieldset className="flag-roles">
          <legend>{L("الأدوار المستهدفة", "Target roles")}</legend>
          <small>{L("بدون اختيار = كل الأدوار (والزوار).", "None ticked = every role (and guests).")}</small>
          {ROLES.map(([r, ar, en]) => (
            <label className="toggle-row" key={r}>
              <input type="checkbox" checked={f.roles.includes(r)} onChange={() => toggleRole(r)} />
              <span>{lang === "ar" ? ar : en}</span>
            </label>
          ))}
        </fieldset>
        <label>
          {L("نسبة الإطلاق (0 إلى 100)", "Rollout percentage (0 to 100)")}
          <input id="flag-percent" type="number" inputMode="numeric" min="0" max="100" step="1" value={percent} onChange={(e) => setPercent(e.target.value)} {...bad("flag-percent", "flag-percent-hint")} />
          <small id="flag-percent-hint">{L("يحصل عليها الثابت نفسه من الأعضاء كل مرة. الزوار لا يدخلون إذا كانت أقل من 100.", "The same members get it every time. Guests are left out below 100.")}</small>
        </label>
        <div>
          <button type="submit" className="button button-accent" disabled={busy}>
            {L("حفظ", "Save")}
          </button>{" "}
          <button type="button" className="button button-outline" onClick={onClose}>
            {L("إلغاء", "Cancel")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// `refresh` re-reads the list; `onChanged` tells the admin console a flag changed
// (it refreshes the other admin pages too).
export default function FlagsPage({ refresh = 0, onChanged = () => {} }) {
  const { L, lang, api, useData, Loadable, stateOf, fail, celebrate, setToast } = useKit();
  const pct = (n) => `${new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-US").format(n)}%`;
  const [local, setLocal] = useState(0);
  const list = useData("/admin/feature-flags", refresh + local);
  const items = list.data?.items || [];
  const [dlg, setDlg] = useState(null); // { flag? } | null
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);
  const changed = () => {
    setLocal((n) => n + 1);
    onChanged();
  };

  async function toggle(f) {
    try {
      await api(`/admin/feature-flags/${encodeURIComponent(f.key)}`, { method: "PUT", body: JSON.stringify({ enabled: !f.enabled }) });
      changed();
      celebrate(L("تم تحديث الميزة", "Feature flag updated"));
    } catch (e) {
      fail(e);
    }
  }
  async function remove() {
    const f = del;
    setBusy(true);
    try {
      await api(`/admin/feature-flags/${encodeURIComponent(f.key)}`, { method: "DELETE" });
      celebrate(L("تم حذف الميزة", "Feature flag deleted"));
      changed();
    } catch (e) {
      setToast({ kind: "error", text: errorText(L, e.message) });
    } finally {
      setBusy(false);
      setDel(null);
    }
  }
  const target = (f) => {
    const roles = f.roles.length ? f.roles.map((r) => ROLES.find((x) => x[0] === r)?.[lang === "ar" ? 1 : 2]).join("، ") : L("كل الأدوار", "All roles");
    return `${roles} · ${pct(f.rolloutPercent)}`;
  };

  return (
    <div className="comm-admin flags-admin">
      <div className="comm-toolbar">
        <h2 className="comm-title">{L("مفاتيح الميزات", "Feature flags")}</h2>
        <button type="button" className="button button-accent" onClick={() => setDlg({})}>
          <Plus size={16} aria-hidden="true" /> {L("ميزة جديدة", "New flag")}
        </button>
      </div>
      <Loadable {...stateOf(list)}>
        <table className="bill-table flag-table">
          <thead>
            <tr>
              <th>{L("الميزة", "Flag")}</th>
              <th>{L("الوصف", "Description")}</th>
              <th>{L("المستهدفون", "Who gets it")}</th>
              <th>{L("إجراءات", "Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((f) => (
              <tr key={f.key}>
                <td data-label={L("الميزة", "Flag")}>
                  <label className="toggle-row">
                    <input type="checkbox" checked={f.enabled} onChange={() => toggle(f)} />
                    <span>
                      <strong id={`flag-name-${f.key}`} dir="ltr" className="flag-key">
                        {f.key}
                      </strong>
                      {f.builtIn && <small>{L("أساسية", "Built-in")}</small>}
                    </span>
                  </label>
                </td>
                <td data-label={L("الوصف", "Description")} dir="auto" className="flag-desc">
                  {(lang === "ar" ? f.descriptionAr || f.descriptionEn : f.descriptionEn || f.descriptionAr) || L("بدون وصف", "No description")}
                </td>
                <td data-label={L("المستهدفون", "Who gets it")}>{target(f)}</td>
                <td data-label={L("إجراءات", "Actions")}>
                  <div className="bill-cell-actions">
                    <button type="button" className="button button-outline" aria-describedby={`flag-name-${f.key}`} onClick={() => setDlg({ flag: f })}>
                      {L("تعديل", "Edit")}
                    </button>
                    <button
                      type="button"
                      className="button button-outline"
                      aria-describedby={`flag-name-${f.key}`}
                      disabled={f.builtIn}
                      title={f.builtIn ? L("ميزة أساسية لا تُحذف", "Built-in flags cannot be deleted") : undefined}
                      onClick={() => setDel(f)}
                    >
                      {L("حذف", "Delete")}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Loadable>
      {dlg && (
        <FlagDialog
          flag={dlg.flag}
          onClose={() => setDlg(null)}
          onSaved={(msg) => {
            setDlg(null);
            celebrate(msg);
            changed();
          }}
        />
      )}
      {del && (
        <ConfirmDialog
          title={L("حذف الميزة؟", "Delete this feature flag?")}
          lines={[del.key, L("يُحذف المفتاح نهائيًا. إذا كان الكود يقرأه فسيُعتبر مفعّلًا للجميع.", "The key is removed for good. Code that reads it will treat it as on for everyone.")]}
          confirmLabel={L("حذف", "Delete")}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy}
          onConfirm={remove}
          onCancel={() => setDel(null)}
        />
      )}
    </div>
  );
}
