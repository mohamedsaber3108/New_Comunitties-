// Product events: counts by type and day, aggregate only. Counts under 5 are
// shown as "<5" (server side, like the funnel). When logging is off the page
// says so; this page never turns it on.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { BillingPage, Loadable, useLang, useLoad } from "../billing/shared.jsx";
import { fmtNum, ARIA } from "./ops.js";
import "./ops.css";

export default function EventsSummaryPage() {
  const { L, lang } = useLang();
  const [days, setDays] = useState(7);
  const state = useLoad(`/ops/events-summary?days=${days}`);
  const data = state.data;
  const show = (v) => (typeof v === "number" ? fmtNum(v, lang) : v === "<5" ? L("أقل من 5", "<5") : v);
  return (
    <BillingPage title={L("أحداث المنتج", "Product events")}>
      <div className="ops-row">
        <label>
          {L("الفترة", "Period")}
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>{L("آخر 7 أيام", "Last 7 days")}</option>
            <option value={30}>{L("آخر 30 يومًا", "Last 30 days")}</option>
          </select>
        </label>
      </div>
      <Loadable state={state} isEmpty={false} empty={{ title: "", body: "" }}>
        {data && !data.enabled ? (
          <div className="ops-card" role="status" data-testid="events-off">
            <h2>{L("أحداث المنتج متوقفة", "Product events are off")}</h2>
            <p>
              {L(
                "لا يُسجَّل أي حدث الآن، لذلك لا توجد أرقام. تشغيل التسجيل قرار للمالك ويتم من إعدادات الخادم، وليس من هذه الصفحة.",
                "No events are being recorded, so there are no numbers. Turning logging on is the owner's decision and is done in the server settings, not on this page.",
              )}
            </p>
          </div>
        ) : (
          data && (
            <div className="ops-card">
              <p className="ops-meta">{L("أرقام مجمّعة فقط. أي رقم أقل من 5 يظهر «أقل من 5».", "Aggregate numbers only. Any count under 5 is shown as “<5”.")}</p>
              <table className="bill-table" {...ARIA.table} data-testid="events-table">
                <caption className="sr-only">{L("أعداد أحداث المنتج المجمّعة", "Aggregate product event counts")}</caption>
                <thead {...ARIA.rowgroup}>
                  <tr {...ARIA.row}>
                    <th scope="col" {...ARIA.head}>{L("الحدث", "Event")}</th>
                    <th scope="col" {...ARIA.head} className="bill-num">{L("الإجمالي", "Total")}</th>
                    <th scope="col" {...ARIA.head}>{L("حسب اليوم", "By day")}</th>
                  </tr>
                </thead>
                <tbody {...ARIA.rowgroup}>
                  {data.items.map((it) => (
                    <tr key={it.name} {...ARIA.row}>
                      <td {...ARIA.cell} data-label={L("الحدث", "Event")} className="ops-ltr">
                        {it.name}
                      </td>
                      <td {...ARIA.cell} data-label={L("الإجمالي", "Total")} className="bill-num">
                        {it.total === "5+" ? L("5 أو أكثر", "5+") : show(it.total)}
                      </td>
                      <td {...ARIA.cell} data-label={L("حسب اليوم", "By day")}>
                        <details>
                          <summary>{L("عرض الأيام", "Show days")}</summary>
                          <ul className="ops-days">
                            {it.byDay.map((d) => (
                              <li key={d.day}>
                                <bdi dir="ltr">{d.day}</bdi>: {show(d.count)}
                              </li>
                            ))}
                          </ul>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </Loadable>
    </BillingPage>
  );
}
