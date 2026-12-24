/* eslint-disable react/prop-types */
// Plans: list with prices and status, create and edit form, archive and restore with a reason.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Dialog } from "../../ui.jsx";
import { billingApi, errorText, fmtEgp, post } from "./api.js";
import { ActionDialog, BillingPage, Chip, Loadable, Notice, useLang, useLoad } from "./shared.jsx";

const blank = { code: "", nameAr: "", nameEn: "", audience: "individual", monthlyEgp: "", yearlyEgp: "", descriptionAr: "", descriptionEn: "", featuresAr: "", featuresEn: "", featured: false };
const lines = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);

function PlanForm({ plan, onClose, onSaved }) {
  const { L } = useLang();
  const editing = !!plan;
  const [f, setF] = useState(
    editing
      ? {
          ...plan,
          // "Price not set" is an empty field (0 on a plan that is not the free plan), never a 0.
          monthlyEgp: plan.isFree || plan.monthlyEgp > 0 ? plan.monthlyEgp : "",
          yearlyEgp: plan.isFree || plan.yearlyEgp > 0 ? plan.yearlyEgp : "",
          featuresAr: (plan.featuresAr || []).join("\n"),
          featuresEn: (plan.featuresEn || []).join("\n"),
        }
      : blank,
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const firstRef = useRef(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const body = {
      ...f,
      monthlyEgp: Number(f.monthlyEgp) || 0,
      yearlyEgp: Number(f.yearlyEgp) || 0,
      featuresAr: lines(f.featuresAr),
      featuresEn: lines(f.featuresEn),
    };
    try {
      if (editing) await billingApi(`/plans/${plan.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await post("/plans", body);
      onSaved(editing ? L("تم حفظ الخطة", "Plan saved") : L("تم إنشاء الخطة", "Plan created"));
    } catch (x) {
      setErr(errorText(L, x.message));
      setBusy(false);
    }
  }
  return (
    <Dialog className="perk-apply-panel" aria-labelledby="plan-form-title" initialFocusRef={firstRef} onClose={onClose}>
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={onClose} />
      <form className="bill-form" onSubmit={submit}>
        <h2 id="plan-form-title">{editing ? L("تعديل الخطة", "Edit plan") : L("خطة جديدة", "New plan")}</h2>
        <div className="bill-row">
          <label>
            {L("رمز الخطة", "Plan code")}
            <input ref={firstRef} dir="ltr" value={f.code} onChange={set("code")} disabled={editing} required pattern="[a-z0-9_-]{2,32}" />
          </label>
          <label>
            {L("الفئة", "Audience")}
            <select value={f.audience} onChange={set("audience")}>
              <option value="individual">{L("أفراد", "Individual")}</option>
              <option value="organization">{L("منظمات", "Organization")}</option>
            </select>
          </label>
        </div>
        <div className="bill-row">
          <label>
            {L("الاسم بالعربية", "Name (Arabic)")}
            <input dir="rtl" value={f.nameAr} onChange={set("nameAr")} required minLength={2} maxLength={80} />
          </label>
          <label>
            {L("الاسم بالإنجليزية", "Name (English)")}
            <input dir="ltr" value={f.nameEn} onChange={set("nameEn")} required minLength={2} maxLength={80} />
          </label>
        </div>
        <div className="bill-row">
          <label>
            {L("السعر الشهري (جنيه)", "Monthly price (EGP)")}
            <input type="number" min="0" dir="ltr" value={f.monthlyEgp} onChange={set("monthlyEgp")} aria-describedby="plan-price-hint" />
          </label>
          <label>
            {L("السعر السنوي (جنيه)", "Yearly price (EGP)")}
            <input type="number" min="0" dir="ltr" value={f.yearlyEgp} onChange={set("yearlyEgp")} aria-describedby="plan-price-hint" />
          </label>
        </div>
        <p className="bill-note" id="plan-price-hint">
          {L(
            "اترك السعر فارغًا إذا لم يُحدد بعد. الخطة بلا سعر تبقى مخفية عن الموقع ولا يمكن شراؤها. الخطة المجانية فقط (الرمز free) تظهر بسعر صفر.",
            "Leave a price empty if it is not set yet. A plan with no price stays hidden from the site and cannot be bought. Only the free plan (code free) shows at zero.",
          )}
        </p>
        <label>
          {L("الوصف بالعربية", "Description (Arabic)")}
          <textarea rows={2} dir="rtl" maxLength={2000} value={f.descriptionAr} onChange={set("descriptionAr")} />
        </label>
        <label>
          {L("الوصف بالإنجليزية", "Description (English)")}
          <textarea rows={2} dir="ltr" maxLength={2000} value={f.descriptionEn} onChange={set("descriptionEn")} />
        </label>
        <label>
          {L("المزايا بالعربية (ميزة في كل سطر)", "Features, Arabic (one per line)")}
          <textarea rows={4} dir="rtl" value={f.featuresAr} onChange={set("featuresAr")} />
        </label>
        <label>
          {L("المزايا بالإنجليزية (ميزة في كل سطر)", "Features, English (one per line)")}
          <textarea rows={4} dir="ltr" value={f.featuresEn} onChange={set("featuresEn")} />
        </label>
        <label>
          <span>
            <input type="checkbox" checked={!!f.featured} onChange={set("featured")} /> {L("خطة مميزة", "Featured plan")}
          </span>
        </label>
        {err && (
          <p role="alert" className="bill-error">
            {err}
          </p>
        )}
        <div className="bill-dialog-actions">
          <button type="submit" className="button button-accent" disabled={busy}>
            {L("حفظ", "Save")}
          </button>
          <button type="button" className="button button-outline" onClick={onClose}>
            {L("إلغاء", "Cancel")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default function PlansPage() {
  const { L, lang } = useLang();
  const state = useLoad("/plans");
  const [dlg, setDlg] = useState(null);
  const [notice, setNotice] = useState("");
  const items = state.data?.items || [];
  const done = (msg) => {
    setDlg(null);
    setNotice(msg);
    state.reload();
  };
  const name = (p) => (lang === "ar" ? p.nameAr : p.nameEn);
  return (
    <BillingPage
      title={L("الخطط", "Plans")}
      actions={
        <button type="button" className="button button-accent" onClick={() => setDlg({ kind: "form" })}>
          <Plus size={16} aria-hidden="true" /> {L("خطة جديدة", "New plan")}
        </button>
      }
    >
      <Notice text={notice} />
      <Loadable
        state={state}
        isEmpty={!items.length}
        empty={{ title: L("لا توجد خطط بعد", "No plans yet"), body: L("أنشئ أول خطة.", "Create the first plan.") }}
      >
        <table className="bill-table">
          <thead>
            <tr>
              <th>{L("الخطة", "Plan")}</th>
              <th className="bill-num">{L("شهري", "Monthly")}</th>
              <th className="bill-num">{L("سنوي", "Yearly")}</th>
              <th>{L("الحالة", "Status")}</th>
              <th>{L("إجراءات", "Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id}>
                <td data-label={L("الخطة", "Plan")}>
                  <strong>{name(p)}</strong> <small dir="ltr">({p.code})</small>
                </td>
                <td className="bill-num" data-label={L("شهري", "Monthly")}>
                  {p.monthlyAvailable ? fmtEgp(p.monthlyEgp, lang) : <span className="bill-unset">{L("غير محدد", "Not set")}</span>}
                </td>
                <td className="bill-num" data-label={L("سنوي", "Yearly")}>
                  {p.yearlyAvailable ? fmtEgp(p.yearlyEgp, lang) : <span className="bill-unset">{L("غير محدد", "Not set")}</span>}
                </td>
                <td data-label={L("الحالة", "Status")}>
                  <Chip status={p.active ? "active" : "archived"} />
                  {!p.priceSet && (
                    <small style={{ display: "block" }}>
                      <span className="bill-chip bill-chip-failed">{L("بلا سعر: مخفية عن الموقع", "No price - hidden from the site")}</span>
                    </small>
                  )}
                </td>
                <td data-label={L("إجراءات", "Actions")}>
                  <div className="bill-cell-actions">
                    <button type="button" className="button button-outline" onClick={() => setDlg({ kind: "form", plan: p })}>
                      {L("تعديل", "Edit")}
                    </button>
                    <button type="button" className="button button-outline" onClick={() => setDlg({ kind: p.active ? "archive" : "restore", plan: p })}>
                      {p.active ? L("أرشفة", "Archive") : L("استعادة", "Restore")}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Loadable>
      {dlg?.kind === "form" && <PlanForm plan={dlg.plan} onClose={() => setDlg(null)} onSaved={done} />}
      {(dlg?.kind === "archive" || dlg?.kind === "restore") && (
        <ActionDialog
          title={dlg.kind === "archive" ? L("أرشفة الخطة؟", "Archive this plan?") : L("استعادة الخطة؟", "Restore this plan?")}
          intro={
            dlg.kind === "archive"
              ? L("تختفي الخطة من صفحة الأسعار العامة. يحتفظ المشتركون الحاليون بها.", "The plan disappears from the public pricing page. Current subscribers keep it.")
              : L("تعود الخطة إلى صفحة الأسعار العامة.", "The plan goes back on the public pricing page.")
          }
          submitLabel={dlg.kind === "archive" ? L("أرشفة", "Archive") : L("استعادة", "Restore")}
          onClose={() => setDlg(null)}
          onSubmit={async (reason) => {
            await post(`/plans/${dlg.plan.id}/${dlg.kind}`, { reason });
            done(dlg.kind === "archive" ? L("تمت الأرشفة", "Plan archived") : L("تمت الاستعادة", "Plan restored"));
          }}
        />
      )}
    </BillingPage>
  );
}
