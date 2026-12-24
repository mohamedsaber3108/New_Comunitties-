// Payments: the ledger with a printable receipt for each row. Refunds stay in the
// existing flow; this page does not call the payment provider.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { fmtDate, fmtEgp, query } from "./api.js";
import { BillingPage, Chip, Loadable, Pager, useLang, useLoad } from "./shared.jsx";

const REFUND_STATUS = {
  pending: ["قيد التنفيذ", "Pending"],
  succeeded: ["تم", "Succeeded"],
  failed: ["رُفض", "Failed"],
  unknown: ["غير معروف (قيد التسوية)", "Unknown (being reconciled)"],
};
const STATUSES = ["created", "pending", "paid", "failed", "refunded", "canceled"];

export default function PaymentsPage() {
  const { L, lang } = useLang();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const state = useLoad(`/payments${query(status === "flagged" ? { flagged: 1, page, pageSize: 25 } : { status, page, pageSize: 25 })}`);
  const items = state.data?.items || [];
  const what = (p) => (p.event ? p.event.title : p.plan ? (lang === "ar" ? p.plan.nameAr : p.plan.nameEn) : "—");
  return (
    <BillingPage title={L("المدفوعات", "Payments")}>
      <div className="bill-filters">
        <label>
          {L("الحالة", "Status")}
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{L("الكل", "All")}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {{ created: L("تم الإنشاء", "Created"), pending: L("قيد الانتظار", "Pending"), paid: L("مدفوع", "Paid"), failed: L("فشل", "Failed"), refunded: L("مسترد", "Refunded"), canceled: L("ملغي", "Canceled") }[s]}
              </option>
            ))}
            <option value="flagged">{L("تحتاج مراجعة", "Needs review")}</option>
          </select>
        </label>
      </div>
      <Loadable
        state={state}
        isEmpty={!items.length}
        empty={{ title: L("لا مدفوعات", "No payments"), body: L("ستظهر المدفوعات هنا.", "Payments show up here.") }}
      >
        <table className="bill-table">
          <thead>
            <tr>
              <th>{L("التاريخ", "Date")}</th>
              <th>{L("العضو", "Member")}</th>
              <th>{L("البند", "Item")}</th>
              <th className="bill-num">{L("المبلغ", "Amount")}</th>
              <th className="bill-num">{L("المسترد", "Refunded")}</th>
              <th>{L("الحالة", "Status")}</th>
              <th>{L("الإيصال", "Receipt")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id}>
                <td data-label={L("التاريخ", "Date")}>{fmtDate(p.createdAt, lang)}</td>
                <td data-label={L("العضو", "Member")}>
                  {p.user?.name}
                  <small dir="ltr" style={{ display: "block" }}>{p.user?.email}</small>
                </td>
                <td data-label={L("البند", "Item")}>{what(p)}</td>
                <td className="bill-num" data-label={L("المبلغ", "Amount")}>{fmtEgp(p.amountEgp, lang)}</td>
                <td className="bill-num" data-label={L("المسترد", "Refunded")}>
                  {fmtEgp(p.refundedAmountEgp, lang)}
                  {p.refunds?.length > 0 && (
                    <ul className="bill-refunds" aria-label={L("سجل الاسترداد", "Refund history")}>
                      {p.refunds.map((r) => (
                        <li key={r.id}>
                          {fmtDate(r.createdAt, lang)} · {fmtEgp(r.amountEgp, lang)} · {REFUND_STATUS[r.status] ? L(...REFUND_STATUS[r.status]) : r.status}
                          {r.failureCode ? ` · ${r.failureCode}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td data-label={L("الحالة", "Status")}>
                  <Chip status={p.status} />
                  {p.needsReview && (
                    <small style={{ display: "block", overflowWrap: "anywhere" }}>
                      <strong>{L("تحتاج مراجعة", "Needs review")}</strong> · {p.failureCode}
                    </small>
                  )}
                </td>
                <td data-label={L("الإيصال", "Receipt")}>
                  <a
                    className="button button-outline"
                    href={`/api/v1/admin/payments/${p.id}/receipt.html`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={L("إيصال للطباعة (يفتح في تبويب جديد)", "Printable receipt (opens in a new tab)")}
                  >
                    {L("إيصال", "Receipt")}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pager page={state.data?.page || 1} totalPages={state.data?.totalPages} total={state.data?.total} onPage={setPage} />
      </Loadable>
    </BillingPage>
  );
}
