/* eslint-disable react/prop-types */
// Subscriptions: every status, filters, pagination, extend, cancel, comp a plan.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { billingApi, errorText, fmtDate, fmtEgp, post, query } from "./api.js";
import { ActionDialog, BillingPage, Chip, Loadable, Notice, Pager, useLang, useLoad } from "./shared.jsx";

const STATUSES = ["free", "pending_payment", "active", "past_due", "canceled", "expired"];

function MemberPicker({ value, onPick }) {
  const { L } = useLang();
  const [q, setQ] = useState("");
  const [found, setFound] = useState(null);
  const [err, setErr] = useState("");
  async function search() {
    setErr("");
    try {
      const r = await billingApi(`/users${query({ q: q.trim(), pageSize: 8 })}`);
      setFound(r.items || []);
    } catch (e) {
      setErr(errorText(L, e.message));
    }
  }
  return (
    <fieldset className="bill-form">
      <legend>{L("العضو", "Member")}</legend>
      <div className="bill-row">
        <label>
          {L("ابحث بالاسم أو اسم المستخدم", "Search by name or username")}
          <input
            dir="auto"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                search();
              }
            }}
          />
        </label>
        <button type="button" className="button button-outline" onClick={search} disabled={q.trim().length < 2}>
          {L("بحث", "Search")}
        </button>
      </div>
      {err && <p role="alert" className="bill-error">{err}</p>}
      {found && !found.length && <p role="status">{L("لا نتائج", "No matches")}</p>}
      {found?.length > 0 && (
        <label>
          {L("اختر العضو", "Choose the member")}
          <select value={value?.id || ""} onChange={(e) => onPick(found.find((u) => u.id === e.target.value) || null)} required>
            <option value="">{L("اختر…", "Choose…")}</option>
            {found.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.username || u.email})
              </option>
            ))}
          </select>
        </label>
      )}
    </fieldset>
  );
}

function CompDialog({ onClose, onDone }) {
  const { L, lang } = useLang();
  const plans = useLoad("/plans");
  const [member, setMember] = useState(null);
  const [planCode, setPlanCode] = useState("");
  const [cycle, setCycle] = useState("monthly");
  const [months, setMonths] = useState(1);
  // A plan with no price for the chosen cycle cannot be granted (the server refuses it).
  const list = (plans.data?.items || []).filter((p) => (cycle === "yearly" ? p.yearlyAvailable : p.monthlyAvailable));
  const plan = list.find((p) => p.code === planCode);
  const price = plan ? (cycle === "yearly" ? plan.yearlyEgp : plan.monthlyEgp) : 0;
  const paid = price > 0;
  return (
    <ActionDialog
      title={L("منح خطة", "Comp or grant a plan")}
      submitLabel={L("منح", "Grant")}
      onClose={onClose}
      validate={() => !!member && !!plan && Number(months) >= 1 && Number(months) <= 36}
      intro={
        paid
          ? (
            <>
              {L("الخطة المدفوعة تحتاج موافقة مشرف أعلى ثانٍ قبل أن تُمنح.", "A paid plan needs a second super admin's approval before it is granted.")}{" "}
              <Link to="/admin/billing/approvals" className="text-link">
                {L("افتح الموافقات", "Open approvals")}
              </Link>
            </>
          )
          : L("الخطة المجانية تُمنح فورًا.", "A free plan is granted right away.")
      }
      onSubmit={async (reason) => {
        await post("/subscriptions/comp", { userId: member.id, planCode, billingCycle: cycle, months: Number(months), reason });
        onDone(
          paid
            ? L("أُرسل طلب الموافقة. يجب أن يوافق عليه مشرف أعلى آخر.", "Approval request sent. A different super admin must approve it.")
            : L("تم منح الخطة.", "Plan granted."),
        );
      }}
    >
      <MemberPicker value={member} onPick={setMember} />
      <div className="bill-row">
        <label>
          {L("الخطة", "Plan")}
          <select value={planCode} onChange={(e) => setPlanCode(e.target.value)} required>
            <option value="">{L("اختر…", "Choose…")}</option>
            {list.map((p) => (
              <option key={p.id} value={p.code}>
                {(lang === "ar" ? p.nameAr : p.nameEn) + (p.active ? "" : ` ${L("(مؤرشفة)", "(archived)")}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {L("الدورة", "Billing cycle")}
          <select value={cycle} onChange={(e) => setCycle(e.target.value)}>
            <option value="monthly">{L("شهري", "Monthly")}</option>
            <option value="yearly">{L("سنوي", "Yearly")}</option>
          </select>
        </label>
        <label>
          {L("عدد الأشهر (1 إلى 36)", "Months (1 to 36)")}
          <input type="number" min="1" max="36" dir="ltr" value={months} onChange={(e) => setMonths(e.target.value)} required />
        </label>
      </div>
      {plan && <p>{L(`السعر: ${fmtEgp(price, lang)}`, `Price: ${fmtEgp(price, lang)}`)}</p>}
    </ActionDialog>
  );
}

export default function SubscriptionsPage() {
  const { L, lang } = useLang();
  const [f, setF] = useState({ status: "", plan: "", q: "", from: "", to: "" });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const [dlg, setDlg] = useState(null);
  const [notice, setNotice] = useState("");
  const [csvOpen, setCsvOpen] = useState(false);
  const state = useLoad(`/subscriptions${query({ ...applied, page, pageSize: 25, all: 1 })}`);
  const plans = useLoad("/plans");
  const items = state.data?.items || [];
  const done = (msg) => {
    setDlg(null);
    setCsvOpen(false);
    setNotice(msg);
    state.reload();
  };
  const planName = (p) => (p ? (lang === "ar" ? p.nameAr : p.nameEn) : "—");
  const canExtend = (s) => ["active", "past_due", "expired"].includes(s.status) && !!s.endsAt;
  const canCancel = (s) => ["free", "pending_payment", "active", "past_due"].includes(s.status);
  const bad = f.from && f.to && f.from > f.to;
  return (
    <BillingPage
      title={L("الاشتراكات", "Subscriptions")}
      actions={
        <>
          <button type="button" className="button button-outline" onClick={() => setCsvOpen(true)}>
            {L("تصدير CSV", "Export CSV")}
          </button>
          <button type="button" className="button button-accent" onClick={() => setDlg({ kind: "comp" })}>
            {L("منح خطة", "Comp a plan")}
          </button>
        </>
      }
    >
      <Notice text={notice} />
      <form
        className="bill-filters"
        aria-label={L("تصفية الاشتراكات", "Filter subscriptions")}
        onSubmit={(e) => {
          e.preventDefault();
          if (bad) return;
          setApplied(f);
          setPage(1);
        }}
      >
        <label>
          {L("الحالة", "Status")}
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {{ free: L("مجاني", "Free"), pending_payment: L("بانتظار الدفع", "Pending payment"), active: L("نشط", "Active"), past_due: L("متأخر", "Past due"), canceled: L("ملغي", "Canceled"), expired: L("منتهي", "Expired") }[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {L("الخطة", "Plan")}
          <select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            {(plans.data?.items || []).map((p) => (
              <option key={p.id} value={p.code}>
                {planName(p)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {L("بحث بالاسم", "Search name")}
          <input dir="auto" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        </label>
        <label>
          {L("من تاريخ", "From")}
          <input type="date" dir="ltr" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </label>
        <label>
          {L("إلى تاريخ", "To")}
          <input type="date" dir="ltr" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </label>
        <button type="submit" className="button button-accent" disabled={!!bad}>
          {L("تطبيق", "Apply")}
        </button>
        {bad && <p role="alert" className="bill-error">{L("تاريخ البداية بعد النهاية.", "The start date is after the end date.")}</p>}
      </form>
      <Loadable
        state={state}
        isEmpty={!items.length}
        empty={{ title: L("لا اشتراكات مطابقة", "No matching subscriptions"), body: L("غيّر الفلاتر وحاول مرة أخرى.", "Change the filters and try again.") }}
      >
        <table className="bill-table">
          <thead>
            <tr>
              <th>{L("العضو", "Member")}</th>
              <th>{L("الخطة", "Plan")}</th>
              <th>{L("الحالة", "Status")}</th>
              <th className="bill-num">{L("المبلغ", "Amount")}</th>
              <th>{L("ينتهي", "Ends")}</th>
              <th>{L("إجراءات", "Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id}>
                <td data-label={L("العضو", "Member")}>
                  <strong>{s.user?.name}</strong>
                  <small dir="ltr" style={{ display: "block" }}>{s.user?.email}</small>
                </td>
                <td data-label={L("الخطة", "Plan")}>
                  {planName(s.plan)} <small>({s.billingCycle === "yearly" ? L("سنوي", "yearly") : L("شهري", "monthly")})</small>
                </td>
                <td data-label={L("الحالة", "Status")}>
                  <Chip status={s.status} />
                  {s.canceledAt && s.status === "active" && <small style={{ display: "block" }}>{L("يُلغى في نهاية المدة", "Cancels at term end")}</small>}
                </td>
                <td className="bill-num" data-label={L("المبلغ", "Amount")}>{fmtEgp(s.amountEgp, lang)}</td>
                <td data-label={L("ينتهي", "Ends")}>{fmtDate(s.endsAt, lang)}</td>
                <td data-label={L("إجراءات", "Actions")}>
                  <div className="bill-cell-actions">
                    {canExtend(s) && (
                      <button type="button" className="button button-outline" onClick={() => setDlg({ kind: "extend", sub: s })}>
                        {L("تمديد", "Extend")}
                      </button>
                    )}
                    {canCancel(s) && (
                      <button type="button" className="button button-outline" onClick={() => setDlg({ kind: "cancel", sub: s })}>
                        {L("إلغاء", "Cancel")}
                      </button>
                    )}
                    {s.status === "pending_payment" && (
                      <button type="button" className="button button-outline" onClick={() => setDlg({ kind: "activate", sub: s })}>
                        {L("طلب تفعيل", "Request activation")}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pager page={state.data?.page || 1} totalPages={state.data?.totalPages} total={state.data?.total} onPage={setPage} />
      </Loadable>
      {dlg?.kind === "comp" && <CompDialog onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.kind === "extend" && <ExtendDialog sub={dlg.sub} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.kind === "cancel" && <CancelDialog sub={dlg.sub} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.kind === "activate" && (
        <ActionDialog
          title={L("طلب تفعيل يدوي", "Request manual activation")}
          intro={L("يحتاج موافقة مشرف أعلى آخر في صفحة الموافقات، بعد تأكيد الدفع.", "Needs a different super admin's approval in Approvals, after the payment is confirmed.")}
          submitLabel={L("إرسال الطلب", "Send request")}
          onClose={() => setDlg(null)}
          onSubmit={async (reason) => {
            await billingApi(`/subscriptions/${dlg.sub.id}/activate`, { method: "PATCH", body: JSON.stringify({ confirmed: true, reason }) });
            done(L("أُرسل الطلب.", "Request sent."));
          }}
        />
      )}
      {csvOpen && (
        <ActionDialog
          title={L("تصدير الاشتراكات (CSV)", "Export subscriptions (CSV)")}
          intro={L("يُسجَّل التصدير والسبب في سجل التدقيق.", "The export and the reason are written to the audit log.")}
          submitLabel={L("تنزيل", "Download")}
          onClose={() => setCsvOpen(false)}
          onSubmit={async (reason) => {
            await downloadCsv(`/subscriptions${query({ ...applied, all: 1, format: "csv", reason })}`, "usam-subscriptions.csv");
            done(L("بدأ التنزيل.", "Download started."));
          }}
        />
      )}
    </BillingPage>
  );
}

// Fetches the CSV (so server errors show in the dialog) and saves it.
export async function downloadCsv(path, filename) {
  const r = await fetch(`/api/v1/admin${path}`, { credentials: "same-origin" });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || "request_failed");
  }
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ExtendDialog({ sub, onClose, onDone }) {
  const { L } = useLang();
  const [days, setDays] = useState(30);
  return (
    <ActionDialog
      title={L("تمديد الاشتراك", "Extend subscription")}
      submitLabel={L("تمديد", "Extend")}
      onClose={onClose}
      validate={() => Number.isInteger(Number(days)) && Number(days) >= 1 && Number(days) <= 366}
      onSubmit={async (reason) => {
        await post(`/subscriptions/${sub.id}/extend`, { days: Number(days), reason });
        onDone(L("تم التمديد.", "Subscription extended."));
      }}
    >
      <label>
        {L("عدد الأيام (1 إلى 366)", "Days (1 to 366)")}
        <input type="number" min="1" max="366" dir="ltr" value={days} onChange={(e) => setDays(e.target.value)} required />
      </label>
    </ActionDialog>
  );
}

function CancelDialog({ sub, onClose, onDone }) {
  const { L } = useLang();
  const [immediate, setImmediate] = useState(false);
  const termEnd = sub.status === "active" && !!sub.endsAt;
  return (
    <ActionDialog
      title={L("إلغاء الاشتراك", "Cancel subscription")}
      submitLabel={L("إلغاء الاشتراك", "Cancel subscription")}
      onClose={onClose}
      onSubmit={async (reason) => {
        await post(`/subscriptions/${sub.id}/cancel`, { immediate: termEnd ? immediate : true, reason });
        onDone(L("تم الإلغاء.", "Subscription canceled."));
      }}
    >
      {termEnd ? (
        <fieldset>
          <legend>{L("متى؟", "When?")}</legend>
          <label>
            <input type="radio" name="when" checked={!immediate} onChange={() => setImmediate(false)} /> {L("في نهاية المدة المدفوعة", "At the end of the paid term")}
          </label>
          <label>
            <input type="radio" name="when" checked={immediate} onChange={() => setImmediate(true)} /> {L("فورًا", "Immediately")}
          </label>
        </fieldset>
      ) : (
        <p>{L("يُلغى فورًا.", "It is canceled immediately.")}</p>
      )}
    </ActionDialog>
  );
}
