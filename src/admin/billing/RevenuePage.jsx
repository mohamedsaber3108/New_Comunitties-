/* eslint-disable react/prop-types */
// Revenue: day or month totals, by-plan breakdown, a plain SVG bar chart, CSV export with a reason.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useMemo, useState } from "react";
import { fmtEgp, fmtNum, query } from "./api.js";
import { ActionDialog, BillingPage, Loadable, useLang, useLoad } from "./shared.jsx";
import { downloadCsv } from "./SubscriptionsPage.jsx";

const iso = (d) => d.toISOString().slice(0, 10);

function range(group) {
  const to = new Date();
  const from = new Date(to);
  if (group === "month") from.setUTCMonth(from.getUTCMonth() - 11, 1);
  else from.setUTCDate(from.getUTCDate() - 29);
  return { from: iso(from), to: iso(to) };
}

// One bar per period: net revenue (green) and refunds (red) side by side.
function BarChart({ series, lang, L }) {
  const W = 640;
  const H = 220;
  const pad = { t: 12, r: 8, b: 28, l: 8 };
  const max = Math.max(1, ...series.map((s) => Math.max(s.netEgp, s.refundedEgp, 0)));
  const slot = (W - pad.l - pad.r) / series.length;
  const bw = Math.max(2, Math.min(24, slot / 2 - 1));
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - Math.max(0, v) / max);
  const every = Math.ceil(series.length / 8);
  return (
    <svg
      className="bill-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={L("رسم أعمدة للإيراد الصافي والمرتجعات لكل فترة. الأرقام في الجدول أدناه.", "Bar chart of net revenue and refunds per period. The numbers are in the table below.")}
    >
      <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="currentColor" opacity="0.3" />
      {series.map((s, i) => {
        const cx = pad.l + slot * i + slot / 2;
        return (
          <g key={s.period}>
            <rect className="bill-bar-net" x={cx - bw} width={bw} y={y(s.netEgp)} height={H - pad.b - y(s.netEgp)} />
            <rect className="bill-bar-refund" x={cx} width={bw} y={y(s.refundedEgp)} height={H - pad.b - y(s.refundedEgp)} />
            {i % every === 0 && (
              <text x={cx} y={H - 10} textAnchor="middle" direction="ltr">
                {s.period.slice(s.period.length > 7 ? 5 : 0)}
              </text>
            )}
          </g>
        );
      })}
      <text x={lang === "ar" ? W - pad.r : pad.l} y={10} textAnchor={lang === "ar" ? "end" : "start"}>
        {fmtEgp(max, lang)}
      </text>
    </svg>
  );
}

export default function RevenuePage() {
  const { L, lang } = useLang();
  const [group, setGroup] = useState("day");
  const [csv, setCsv] = useState(false);
  const r = useMemo(() => range(group), [group]);
  const state = useLoad(`/reports/revenue${query({ group, ...r })}`);
  const d = state.data;
  const empty = !d || (!d.series.length && !d.byPlan.length);
  const cards = d
    ? [
        [L("الإجمالي", "Gross"), fmtEgp(d.totals.grossEgp, lang)],
        [L("المرتجعات", "Refunds"), fmtEgp(d.totals.refundedEgp, lang)],
        [L("الصافي", "Net"), fmtEgp(d.totals.netEgp, lang)],
        [L("عدد المدفوعات", "Payments"), fmtNum(d.totals.count, lang)],
        [L("اشتراكات ممنوحة", "Comped subscriptions"), fmtNum(d.compedSubscriptions, lang)],
      ]
    : [];
  return (
    <BillingPage
      title={L("الإيرادات", "Revenue")}
      actions={
        <>
          <div className="bill-toggle" role="group" aria-label={L("التجميع", "Group by")}>
            <button type="button" className="button button-outline" aria-pressed={group === "day"} onClick={() => setGroup("day")}>
              {L("يومي", "Day")}
            </button>
            <button type="button" className="button button-outline" aria-pressed={group === "month"} onClick={() => setGroup("month")}>
              {L("شهري", "Month")}
            </button>
          </div>
          <button type="button" className="button button-outline" onClick={() => setCsv(true)}>
            {L("تصدير CSV", "Export CSV")}
          </button>
        </>
      }
    >
      <Loadable
        state={state}
        isEmpty={empty}
        empty={{ title: L("لا إيرادات في هذه الفترة", "No revenue in this period"), body: L("جرّب فترة أخرى.", "Try another period.") }}
      >
        {d && (
          <>
            <p>
              {L("من", "From")} <bdi>{r.from}</bdi> {L("إلى", "to")} <bdi>{r.to}</bdi>
            </p>
            <div className="bill-cards">
              {cards.map(([label, value]) => (
                <div className="bill-card" key={label}>
                  <strong>{value}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </div>
            {d.series.length > 0 && <BarChart series={d.series} lang={lang} L={L} />}
            <h2>{L("حسب الفترة", "By period")}</h2>
            <table className="bill-table">
              <thead>
                <tr>
                  <th>{L("الفترة", "Period")}</th>
                  <th className="bill-num">{L("الإجمالي", "Gross")}</th>
                  <th className="bill-num">{L("المرتجعات", "Refunds")}</th>
                  <th className="bill-num">{L("الصافي", "Net")}</th>
                </tr>
              </thead>
              <tbody>
                {d.series.map((s) => (
                  <tr key={s.period}>
                    <td data-label={L("الفترة", "Period")}><bdi>{s.period}</bdi></td>
                    <td className="bill-num" data-label={L("الإجمالي", "Gross")}>{fmtEgp(s.grossEgp, lang)}</td>
                    <td className="bill-num" data-label={L("المرتجعات", "Refunds")}>{fmtEgp(s.refundedEgp, lang)}</td>
                    <td className="bill-num" data-label={L("الصافي", "Net")}>{fmtEgp(s.netEgp, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h2>{L("حسب الخطة", "By plan")}</h2>
            <table className="bill-table">
              <thead>
                <tr>
                  <th>{L("الخطة", "Plan")}</th>
                  <th className="bill-num">{L("الإجمالي", "Gross")}</th>
                  <th className="bill-num">{L("المرتجعات", "Refunds")}</th>
                  <th className="bill-num">{L("الصافي", "Net")}</th>
                  <th className="bill-num">{L("العدد", "Count")}</th>
                </tr>
              </thead>
              <tbody>
                {d.byPlan.map((p) => (
                  <tr key={p.planCode}>
                    <td data-label={L("الخطة", "Plan")}>{lang === "ar" ? p.nameAr : p.nameEn}</td>
                    <td className="bill-num" data-label={L("الإجمالي", "Gross")}>{fmtEgp(p.grossEgp, lang)}</td>
                    <td className="bill-num" data-label={L("المرتجعات", "Refunds")}>{fmtEgp(p.refundedEgp, lang)}</td>
                    <td className="bill-num" data-label={L("الصافي", "Net")}>{fmtEgp(p.netEgp, lang)}</td>
                    <td className="bill-num" data-label={L("العدد", "Count")}>{fmtNum(p.count, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              <small>{L("الإجمالي حسب تاريخ الدفعة، والمرتجعات حسب تاريخ الاسترداد.", "Gross is by payment date. Refunds are by refund date.")}</small>
            </p>
          </>
        )}
      </Loadable>
      {csv && (
        <ActionDialog
          title={L("تصدير الإيرادات (CSV)", "Export revenue (CSV)")}
          intro={L("يُسجَّل التصدير والسبب في سجل التدقيق.", "The export and the reason are written to the audit log.")}
          submitLabel={L("تنزيل", "Download")}
          onClose={() => setCsv(false)}
          onSubmit={async (reason) => {
            await downloadCsv(`/reports/revenue${query({ group, ...r, format: "csv", reason })}`, "usam-revenue.csv");
            setCsv(false);
          }}
        />
      )}
    </BillingPage>
  );
}
