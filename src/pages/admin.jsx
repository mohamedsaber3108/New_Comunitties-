import React, { useState, useEffect } from "react";
import { Users, Plus, UserRound, CreditCard, BadgeCheck, Gift, CheckCircle2, Shield, Search, Flag, MessageCircle, CalendarDays, Building2, Mail, Layers, Handshake, Lightbulb, ArrowUpLeft, FileText } from "lucide-react";
import { Dialog, Tabs } from "../ui.jsx";
import FlagsPage from "../admin/flags/FlagsPage.jsx";
import { canAccess } from "../admin/access.js";
import { normalizeAr } from "../normalizeAr.js";
import { configureAdmin } from "../admin/AdminRoutes.jsx";
import { useParams } from "react-router-dom";
import { useText, useApp, api, personaData, tooManyText, API, labels } from "../core.jsx";
import { useData, Loadable, formatEgp, Num, couponErrorText, useMorePages, loadMoreRow, stateOf, Empty, moderationWhere, ExperienceCatalog, HUB_TYPES } from "./common.jsx";
import { AdminRoutes } from "../admin/AdminRoutes.jsx";
import { ask } from "../ask.jsx";
import { day, dateTime } from "../dates.js";

// The same for a screen built from several loads: loading while any loads,
// the first error wins, stale only if every failed load still holds data,
// and Try again reloads all of them.
function stateOfAll(...xs) {
  const failed = xs.filter((x) => x.error);
  return {
    loading: xs.some((x) => x.loading),
    error: failed[0]?.error || "",
    stale: failed.length > 0 && failed.every((x) => x.stale),
    updatedAt: Math.min(...xs.map((x) => x.updatedAt || Date.now())),
    onRetry: () => xs.forEach((x) => x.reload()),
  };
}
function AdminWorkflowPanel({ refresh, setRefresh }) {
  const [, L] = useText();
  const { setToast } = useApp();
  const groups = useData("/admin/groups", refresh),
    rooms = useData("/admin/curated-rooms", refresh),
    partnerships = useData("/admin/partnerships", refresh);
  async function patch(url, body) {
    try {
      await api(url, { method: "PATCH", body: JSON.stringify(body) });
      setRefresh((x) => x + 1);
      setToast(L("تم حفظ القرار", "Decision saved"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="settings-form">
      <h2>{L("طلبات التشغيل الجديدة", "New workflow requests")}</h2>
      <Loadable {...stateOfAll(groups, rooms, partnerships)}>
      {groups.data?.items
        ?.flatMap((g) => g.GroupMemberships || [])
        .filter((m) => m.status === "pending")
        .map((m) => (
          <div className="admin-row" key={m.id}>
            <div>
              <strong dir="auto">{m.User?.name}</strong>
              <p>{L("طلب انضمام لمجموعة خاصة", "Private group request")}</p>
            </div>
            <div>
              <button
                onClick={() =>
                  patch(`/admin/group-memberships/${m.id}`, {
                    status: "active",
                  })
                }
              >
                {L("قبول", "Approve")}
              </button>
              <button
                onClick={() =>
                  patch(`/admin/group-memberships/${m.id}`, {
                    status: "rejected",
                  })
                }
              >
                {L("رفض", "Reject")}
              </button>
            </div>
          </div>
        ))}
      {rooms.data?.items
        ?.flatMap((r) =>
          (r.RoomApplications || []).map((a) => ({ ...a, roomTitle: r.title })),
        )
        .filter((a) => a.status === "pending")
        .map((a) => (
          <div className="admin-row" key={a.id}>
            <div>
              <strong>
                {a.User?.name} · {a.roomTitle}
              </strong>
              <p>{a.motivation}</p>
            </div>
            <div>
              <button
                onClick={() =>
                  patch(`/admin/room-applications/${a.id}`, {
                    status: "accepted",
                  })
                }
              >
                {L("قبول", "Accept")}
              </button>
              <button
                onClick={() =>
                  patch(`/admin/room-applications/${a.id}`, {
                    status: "rejected",
                  })
                }
              >
                {L("رفض", "Reject")}
              </button>
            </div>
          </div>
        ))}
      <h3>{L("حضور الغرف (المقبولون)", "Room attendance (accepted)")}</h3>
      {rooms.data?.items
        ?.flatMap((r) =>
          (r.RoomApplications || []).map((a) => ({ ...a, roomTitle: r.title })),
        )
        .filter((a) => a.status === "accepted")
        .map((a) => (
          <div className="admin-row" key={a.id}>
            <div>
              <strong>
                {a.User?.name} · {a.roomTitle}
              </strong>
              <small>
                {a.checkedInAt
                  ? `${L("حضر", "Checked in")} · ${dateTime(a.checkedInAt, L)}`
                  : L("لم يُسجَّل الحضور", "Not checked in")}
                {a.rating ? ` · ${a.rating}/5` : ""}
              </small>
            </div>
            {!a.checkedInAt && (
              <button
                onClick={() =>
                  patch(`/admin/room-applications/${a.id}`, { action: "checkin" })
                }
              >
                {L("تسجيل حضور", "Check in")}
              </button>
            )}
          </div>
        ))}
      {partnerships.data?.items
        ?.filter((x) =>
          ["requested", "reviewing", "approved"].includes(x.status),
        )
        .map((x) => (
          <div className="admin-row" key={x.id}>
            <div>
              <strong>{x.organizationName}</strong>
              <p>{x.objective}</p>
              <small>{x.status}</small>
            </div>
            <button
              onClick={() =>
                patch(`/admin/partnerships/${x.id}`, {
                  status:
                    x.status === "requested"
                      ? "reviewing"
                      : x.status === "reviewing"
                        ? "approved"
                        : "active",
                })
              }
            >
              {L("نقل للمرحلة التالية", "Move to next stage")}
            </button>
          </div>
        ))}
      </Loadable>
    </div>
  );
}
// Catalog controls: publish/archive a perk, pause it, or feature it.
// Admin analytics (wires GET /admin/analytics). Real counts over a rolling
// window; the CSV export is generated in the browser from the same response.
function AdminAnalyticsPanel() {
  const [, L] = useText();
  const { lang } = useApp();
  const [days, setDays] = useState(30);
  const { data, loading, error, stale, updatedAt, reload } = useData(`/admin/analytics?days=${days}`);
  const funnel = useData(`/admin/analytics/funnel?days=${days}`);
  // Every chart has the same numbers as a table (COM-ADM-02), for screen
  // readers and for anyone who wants the exact values. Called as a function,
  // not <Bars/>, so a re-render does not remount it and close the table.
  const Bars = ({ series, money, title }) => {
    const max = Math.max(1, ...series.map((d) => d.value));
    const show = (v) => (money ? formatEgp(v, lang) : v);
    return (
      <>
        <div className="analytics-bars" aria-hidden="true">
          {series.map((d) => (
            <span key={d.day} title={`${d.day}: ${show(d.value)}`} style={{ blockSize: `${Math.max(2, (d.value / max) * 100)}%` }} />
          ))}
        </div>
        <details className="chart-table">
          <summary>{L("عرض كجدول", "Show as table")}</summary>
          <div className="table-scroll">
            <table>
              <caption className="sr-only">{title}</caption>
              <thead>
                <tr>
                  <th scope="col">{L("اليوم", "Day")}</th>
                  <th scope="col">{L("القيمة", "Value")}</th>
                </tr>
              </thead>
              <tbody>
                {series.map((d) => (
                  <tr key={d.day}>
                    <td>{d.day}</td>
                    <td>{show(d.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </>
    );
  };
  const Seg = ({ title, map, label = (k) => k }) => {
    const total = Object.values(map).reduce((a, b) => a + b, 0) || 1;
    return (
      <div className="analytics-segment">
        <h3>{title}</h3>
        {Object.entries(map)
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => (
            <div key={k} className="analytics-seg-row">
              <span>{label(k)}</span>
              <span className="analytics-seg-bar"><i style={{ inlineSize: `${(v / total) * 100}%` }} /></span>
              <b>{v}</b>
            </div>
          ))}
      </div>
    );
  };
  function exportCsv() {
    const rows = [["day", "new_members", "posts", "net_revenue_egp"]];
    data.growth.newMembersByDay.forEach((d, i) =>
      rows.push([d.day, d.value, data.engagement.postsByDay[i].value, data.revenue.netByDay[i].value]),
    );
    const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `usam-analytics-${days}d.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const community = (s) => personaData.find((p) => p.slug === s)?.name || s;
  return (
    <div className="settings-form analytics-panel">
      <div className="analytics-head">
        <h2>{L("التحليلات", "Analytics")}</h2>
        <div className="feed-filters">
          {[7, 30, 90].map((d) => (
            <button key={d} type="button" className={days === d ? "active" : ""} onClick={() => setDays(d)}>
              {L(`${d} يومًا`, `${d} days`)}
            </button>
          ))}
          {data && (
            <button type="button" onClick={exportCsv}>
              {L("تصدير CSV", "Export CSV")}
            </button>
          )}
        </div>
      </div>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data && (
          <>
            {/* COM-ADM-05: period, source and last update for every number. */}
            <p className="kpi-meta muted" role="note">
              {L("الفترة", "Period")}:{" "}
              {L(`آخر ${data.periodDays} ${data.periodDays === 7 ? "أيام" : "يومًا"}`, `last ${data.periodDays} days`)}{" "}
              <bdi>
                ({new Date(data.since).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB")} –{" "}
                {new Date(data.generatedAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB")})
              </bdi>{" "}
              ·{" "}
              {L("آخر تحديث", "Last update")} {new Date(data.generatedAt).toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-GB")} ·{" "}
              {L("المصدر: قاعدة البيانات مباشرة، بدون تقدير", "Source: live database rows, nothing estimated")} ·{" "}
              {L("بطاقات «كل الوقت» مكتوب ذلك في شرحها", "all-time cards say so in their box")}
            </p>
            <div className="stat-grid">
              {[
                ["totalMembers", data.growth.totalMembers, L("إجمالي الأعضاء", "Total members"), Users],
                ["newMembers", data.growth.newMembers, L("أعضاء جدد", "New members"), Plus],
                ["activeMembers", data.engagement.activeMembers, L("أعضاء نشطون", "Active members"), UserRound],
                ["netEgp", formatEgp(data.revenue.netEgp, lang), L("صافي الإيرادات", "Net revenue"), CreditCard],
                ["payingMembers", data.revenue.payingMembers, L("أعضاء دافعون", "Paying members"), BadgeCheck],
                ["couponDiscountEgp", formatEgp(data.revenue.couponDiscountEgp, lang), L("خصومات الأكواد", "Promo discounts"), Gift],
              ].map(([key, v, label, Icon]) => {
                const def = data.definitions?.[key];
                return (
                  <div className="stat-card" key={key}>
                    <Icon size={20} />
                    <strong><Num value={v} /></strong>
                    <span>{label}</span>
                    {def && (
                      <details className="kpi-def">
                        <summary>{L("ما هذا الرقم؟", "What is this?")}</summary>
                        <p>{lang === "ar" ? def.ar : def.en}</p>
                        <small>
                          {L("الفترة", "Period")}: {def.period === "window" ? L("الفترة المختارة", "the chosen period") : L("كل الوقت", "all time")} ·{" "}
                          {L("المصدر", "Source")}: <bdi dir="ltr">{def.source}</bdi>
                        </small>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="analytics-charts">
              <div>
                <h3>{L("أعضاء جدد يوميًا", "New members per day")}</h3>
                {Bars({ series: data.growth.newMembersByDay, title: L("أعضاء جدد يوميًا", "New members per day") })}
              </div>
              <div>
                <h3>{L("صافي الإيرادات يوميًا", "Net revenue per day")}</h3>
                {Bars({ series: data.revenue.netByDay, money: true, title: L("صافي الإيرادات يوميًا", "Net revenue per day") })}
              </div>
              <div>
                <h3>{L("المنشورات يوميًا", "Posts per day")}</h3>
                {Bars({ series: data.engagement.postsByDay, title: L("المنشورات يوميًا", "Posts per day") })}
              </div>
            </div>
            <p className="muted">
              {L("الاشتراكات", "Plans")} {formatEgp(data.revenue.plansEgp, lang)} · {L("الفعاليات", "Events")}{" "}
              {formatEgp(data.revenue.eventsEgp, lang)} · {L("مستردات", "Refunds")} {formatEgp(data.revenue.refundsEgp, lang)} ·{" "}
              {L("تعليقات", "Comments")} {data.engagement.comments} · {L("رسائل", "Messages")} {data.engagement.messages} ·{" "}
              {L("تسجيلات فعاليات", "Event registrations")} {data.engagement.eventRegistrations} · {L("حضور", "Check-ins")}{" "}
              {data.engagement.eventCheckIns}
            </p>
            <h3>{L("مسار التحويل", "Conversion funnel")}</h3>
            <div className="analytics-funnel">
              {[
                [L("سجّلوا", "Signed up"), data.funnel.signedUp],
                [L("وثّقوا البريد", "Verified email"), data.funnel.verified],
                [L("انضموا لمجتمع", "Joined a community"), data.funnel.joinedCommunity],
                [L("نشروا", "Posted"), data.funnel.posted],
                [L("دفعوا", "Paid"), data.funnel.paid],
              ].map(([label, v]) => (
                <div key={label}>
                  <strong><Num value={v} /></strong>
                  <span>{label}</span>
                  <small>{data.funnel.signedUp ? Math.round((v / data.funnel.signedUp) * 100) : 0}%</small>
                </div>
              ))}
            </div>
            {funnel.data && (
              <div className="analytics-segment funnel-card">
                <h3>{L("قمع المنتج (مجمّع)", "Product funnel (aggregate)")}</h3>
                <p className="muted">
                  {L(
                    `الحسابات التي أُنشئت خلال آخر ${funnel.data.periodDays} يومًا وما وصلت إليه حتى الآن. الأعداد الأقل من 5 تظهر «<5».`,
                    `Accounts created in the last ${funnel.data.periodDays} days and the steps they have reached so far. Counts under 5 show as "<5".`,
                  )}
                </p>
                {!funnel.data.eventsEnabled && (
                  <p className="muted" role="note">
                    {L(
                      "أحداث المنتج متوقفة، والأرقام هنا مأخوذة من جداول الأعضاء والمنشورات والتعليقات.",
                      "Product events are off. These numbers come from the members, posts and comments tables.",
                    )}
                  </p>
                )}
                {funnel.data.steps.map((s) => {
                  const label = {
                    signedUp: L("سجّلوا", "Signed up"),
                    verified: L("وثّقوا البريد", "Verified email"),
                    joinedCommunity: L("انضموا لمجتمع", "Joined a community"),
                    firstPost: L("أول منشور", "First post"),
                    firstComment: L("أول تعليق", "First comment"),
                  }[s.step];
                  const width = s.pctOfSignups ?? (s.step === "signedUp" && typeof s.count === "number" ? 100 : 0);
                  return (
                    <div key={s.step} className="analytics-seg-row">
                      <span>{label}</span>
                      <span className="analytics-seg-bar"><i style={{ inlineSize: `${width}%` }} /></span>
                      <b>
                        <bdi>{s.count}</bdi>
                        {s.pctOfSignups !== null && s.step !== "signedUp" && <small> · {s.pctOfSignups}%</small>}
                      </b>
                    </div>
                  );
                })}
                <details className="chart-table">
                  <summary>{L("عرض كجدول يومي", "Show daily table")}</summary>
                  <div className="table-scroll">
                    <table>
                      <caption className="sr-only">{L("قمع المنتج يوميًا", "Product funnel per day")}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{L("اليوم", "Day")}</th>
                          <th scope="col">{L("سجّلوا", "Signed up")}</th>
                          <th scope="col">{L("وثّقوا", "Verified")}</th>
                          <th scope="col">{L("انضموا", "Joined")}</th>
                          <th scope="col">{L("أول منشور", "First post")}</th>
                          <th scope="col">{L("أول تعليق", "First comment")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {funnel.data.byDay.map((d) => (
                          <tr key={d.day}>
                            <td>{d.day}</td>
                            <td><bdi>{d.signedUp}</bdi></td>
                            <td><bdi>{d.verified}</bdi></td>
                            <td><bdi>{d.joinedCommunity}</bdi></td>
                            <td><bdi>{d.firstPost}</bdi></td>
                            <td><bdi>{d.firstComment}</bdi></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>
            )}
            <div className="analytics-segments">
              <Seg title={L("حسب المجتمع", "By community")} map={data.segments.byCommunity} label={community} />
              <Seg title={L("حسب الخطة", "By plan")} map={data.segments.byPlan} label={(k) => (k === "none" ? L("بدون خطة", "No plan") : k)} />
              <Seg title={L("حسب المسار", "By persona")} map={data.segments.byPersona} label={community} />
              <Seg title={L("حسب الدور", "By role")} map={data.segments.byRole} />
            </div>
          </>
        )}
      </Loadable>
    </div>
  );
}
// Admin: promo codes (wires /admin/coupons). Usage numbers are live from the
// server: "uses" counts confirmed redemptions plus checkouts still open.
function AdminCouponsPanel() {
  const [, L] = useText();
  const { setToast, lang } = useApp();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, stale, updatedAt, reload } = useData("/admin/coupons", refresh);
  const plans = useData("/admin/plans").data?.items || [];
  const blank = {
    code: "", description: "", discountType: "percent", value: "", appliesTo: "any",
    planCodes: [], billingCycle: "any", maxRedemptions: "", perUserLimit: 1, expiresAt: "",
  };
  const [form, setForm] = useState(blank);
  const [openId, setOpenId] = useState(null);
  const reds = useData(openId ? `/admin/coupons/${openId}/redemptions` : null, refresh);
  const fieldText = (f) =>
    ({
      code: L("الكود: ٣-٤٠ حرفًا لاتينيًا أو رقمًا", "Code: 3-40 letters, digits, - or _"),
      value: L("القيمة: نسبة ١-١٠٠ أو مبلغ صحيح", "Value: 1-100 % or a whole EGP amount"),
      expiresAt: L("تاريخ الانتهاء يجب أن يكون بعد البداية", "Expiry must be after the start"),
    })[f] || f;
  async function create(e) {
    e.preventDefault();
    try {
      await api("/admin/coupons", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          value: Number(form.value),
          maxRedemptions: form.maxRedemptions === "" ? null : Number(form.maxRedemptions),
          perUserLimit: Number(form.perUserLimit),
          expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        }),
      });
      setForm(blank);
      setRefresh((x) => x + 1);
      setToast(L("تم إنشاء الكود", "Promo code created"));
    } catch (err) {
      setToast(
        err.message === "coupon_code_taken"
          ? L("الكود مستخدم بالفعل", "That code already exists")
          : err.message === "coupon_above_cap"
            ? L("الخصم بالنسبة أعلى من الحد المسموح (40% افتراضيًا). استخدم نسبة أقل، أو 100% لمنحة كاملة", "This percent is above the allowed cap (40% by default). Use a lower percent, or 100% for a full grant")
            : L("راجع الحقول", "Check the fields"),
      );
    }
  }
  async function patch(c, body, done) {
    try {
      await api(`/admin/coupons/${c.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setRefresh((x) => x + 1);
      setToast(done);
    } catch (err) {
      setToast(couponErrorText(err.message, L));
    }
  }
  const describe = (c) =>
    `${c.discountType === "percent" ? `${c.value}%` : formatEgp(c.value, lang)} · ${
      { any: L("الكل", "everything"), subscription: L("الاشتراكات", "plans"), event: L("الفعاليات", "events") }[c.appliesTo]
    }${c.planCodes.length ? ` (${c.planCodes.join(", ")})` : ""}${c.billingCycle !== "any" ? ` · ${c.billingCycle}` : ""}`;
  return (
    <div className="admin-content-grid">
      <form className="settings-form" onSubmit={create}>
        <h2>{L("كود خصم جديد", "New promo code")}</h2>
        <div className="form-columns">
          <label>
            {L("الكود", "Code")}
            <input dir="ltr" required maxLength="40" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          </label>
          <label>
            {L("الوصف", "Description")}
            <input maxLength="240" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
        </div>
        <div className="form-columns">
          <label>
            {L("نوع الخصم", "Discount type")}
            <select value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value })}>
              <option value="percent">{L("نسبة مئوية", "Percent")}</option>
              <option value="fixed">{L("مبلغ ثابت (ج.م)", "Fixed amount (EGP)")}</option>
            </select>
          </label>
          <label>
            {L("القيمة", "Value")}
            <input type="number" min="1" max={form.discountType === "percent" ? 100 : 100000} required value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
          </label>
        </div>
        <div className="form-columns">
          <label>
            {L("ينطبق على", "Applies to")}
            <select value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value })}>
              <option value="any">{L("الاشتراكات والفعاليات", "Plans and events")}</option>
              <option value="subscription">{L("الاشتراكات فقط", "Plans only")}</option>
              <option value="event">{L("تذاكر الفعاليات فقط", "Event tickets only")}</option>
            </select>
          </label>
          <label>
            {L("دورة الفوترة", "Billing cycle")}
            <select value={form.billingCycle} onChange={(e) => setForm({ ...form, billingCycle: e.target.value })}>
              <option value="any">{L("أي دورة", "Any")}</option>
              <option value="monthly">{L("شهري", "Monthly")}</option>
              <option value="yearly">{L("سنوي", "Yearly")}</option>
            </select>
          </label>
        </div>
        {form.appliesTo !== "event" && (
          <fieldset className="coupon-plans">
            <legend>{L("الخطط (اتركها فارغة لكل الخطط المدفوعة)", "Plans (leave empty for every paid plan)")}</legend>
            {plans.filter((p) => p.monthlyEgp > 0).map((p) => (
              <label key={p.code} className="check-row">
                <input
                  type="checkbox"
                  checked={form.planCodes.includes(p.code)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      planCodes: e.target.checked ? [...form.planCodes, p.code] : form.planCodes.filter((x) => x !== p.code),
                    })
                  }
                />
                {lang === "ar" ? p.nameAr : p.nameEn}
              </label>
            ))}
          </fieldset>
        )}
        <div className="form-columns">
          <label>
            {L("الحد الأقصى للاستخدام", "Total uses limit")}
            <input type="number" min="1" placeholder={L("بلا حد", "Unlimited")} value={form.maxRedemptions} onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })} />
          </label>
          <label>
            {L("لكل عضو", "Per member")}
            <input type="number" min="1" required value={form.perUserLimit} onChange={(e) => setForm({ ...form, perUserLimit: e.target.value })} />
          </label>
        </div>
        <label>
          {L("ينتهي في", "Expires at")}
          <input type="datetime-local" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
        </label>
        <button className="button button-accent">
          {L("إنشاء الكود", "Create code")}
          <Plus size={16} />
        </button>
      </form>
      <div className="settings-form">
        <h2>{L("أكواد الخصم", "Promo codes")}</h2>
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          {data?.items?.length ? (
            data.items.map((c) => (
              <div className="admin-row coupon-row-admin" key={c.id}>
                <div>
                  <strong dir="ltr">{c.code}</strong>{" "}
                  <span className={`status-pill ${c.active ? "active" : "canceled"}`}>
                    {c.active ? L("مفعّل", "Active") : L("موقوف", "Paused")}
                  </span>
                  <p dir="auto">{c.description}</p>
                  <small>
                    {describe(c)} · {L("الاستخدام", "Uses")} {c.uses}
                    {c.maxRedemptions ? `/${c.maxRedemptions}` : ""} · {L("مؤكد", "redeemed")} {c.redeemed} ·{" "}
                    {L("إجمالي الخصم", "discount given")} {formatEgp(c.discountGivenEgp, lang)}
                    {c.expiresAt ? ` · ${L("ينتهي", "expires")} ${day(c.expiresAt, L)}` : ""}
                  </small>
                </div>
                <div className="admin-perk-actions">
                  <button onClick={() => patch(c, { active: !c.active }, c.active ? L("تم الإيقاف", "Paused") : L("تم التفعيل", "Activated"))}>
                    {c.active ? L("إيقاف", "Pause") : L("تفعيل", "Activate")}
                  </button>
                  <button onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                    {openId === c.id ? L("إخفاء", "Hide") : L("الاستخدامات", "Redemptions")}
                  </button>
                </div>
                {openId === c.id && (
                  <div className="coupon-redemptions">
                    {reds.data?.items?.length ? (
                      reds.data.items.map((r) => (
                        <small key={r.id}>
                          {r.member?.name} ({r.member?.email}) · {r.target} · {formatEgp(r.originalEgp, lang)} → {formatEgp(r.finalEgp, lang)} ·{" "}
                          {{ redeemed: L("مؤكد", "redeemed"), reserved: L("بانتظار الدفع", "awaiting payment"), released: L("أُلغي", "released") }[r.status]} ·{" "}
                          {dateTime(r.createdAt, L)}
                        </small>
                      ))
                    ) : (
                      <small className="muted">{L("لم يُستخدم بعد", "Not used yet")}</small>
                    )}
                  </div>
                )}
              </div>
            ))
          ) : (
            <p className="muted">{L("لا توجد أكواد بعد", "No promo codes yet")}</p>
          )}
        </Loadable>
      </div>
    </div>
  );
}
// Admin: every event with seats, revenue and a cancel action (wires
// GET /admin/events and PATCH /admin/events/:id).
function AdminEventsList({ refresh, setRefresh }) {
  const [, L] = useText();
  const { setToast, lang } = useApp();
  const { data, loading, error, stale, updatedAt, reload } = useData("/admin/events", refresh);
  const list = useMorePages("/admin/events", data, refresh);
  async function cancel(ev) {
    const msg =
      ev.priceType === "paid"
        ? L(
            "إلغاء الفعالية واسترداد كل التذاكر المدفوعة؟",
            "Cancel this event and refund every paid ticket?",
          )
        : L("إلغاء الفعالية وإبلاغ المسجلين؟", "Cancel this event and notify registrants?");
    if (!(await ask({ title: msg, confirm: L("إلغاء الفعالية", "Cancel event") }))) return;
    try {
      const r = await api(`/admin/events/${ev.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "cancelled" }),
      });
      const failed = (r.refunds || []).filter((x) => !x.ok).length;
      setToast(
        failed
          ? L(`أُلغيت الفعالية؛ فشل استرداد ${failed} تذكرة — راجع المدفوعات`, `Event cancelled; ${failed} refund(s) failed — check Payments`)
          : L("أُلغيت الفعالية", "Event cancelled"),
      );
      setRefresh((x) => x + 1);
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="settings-form">
      <h2>{L("الفعاليات", "Events")}</h2>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {list.items.length ? (
          <>
          {list.items.map((ev) => (
            <div className="admin-row" key={ev.id}>
              <div>
                <strong dir="auto">{ev.title}</strong>
                <small>
                  {dateTime(ev.startsAt, L)} · {ev.status} ·{" "}
                  {ev.registeredCount}/{ev.capacity} {L("مقعد", "seats")}
                  {ev.waitlistCount ? ` · ${ev.waitlistCount} ${L("انتظار", "waitlisted")}` : ""}
                  {ev.priceType === "paid"
                    ? ` · ${formatEgp(ev.priceEgp, lang)} · ${L("صافي", "net")} ${formatEgp(ev.netRevenueEgp, lang)}`
                    : ` · ${L("مجانية", "free")}`}
                </small>
              </div>
              {ev.status === "published" && (
                <button className="button button-outline danger" onClick={() => cancel(ev)}>
                  {L("إلغاء الفعالية", "Cancel event")}
                </button>
              )}
            </div>
          ))}
          {loadMoreRow(list, L)}
          </>
        ) : (
          <p className="muted">{L("لا توجد فعاليات بعد", "No events yet")}</p>
        )}
      </Loadable>
    </div>
  );
}
function AdminPerkCatalog({ refresh, setRefresh }) {
  const [, L] = useText();
  const { setToast, lang } = useApp();
  const perks = useData("/admin/perks", refresh);
  async function update(id, patch) {
    try {
      await api(`/admin/perks/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
      setRefresh((x) => x + 1);
      setToast(L("تم تحديث الميزة", "Perk updated"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <Loadable {...stateOf(perks)}>
      <div className="settings-form">
        <h2>{L("كتالوج المزايا", "Perk catalog")}</h2>
        {perks.data?.items?.map((p) => (
          <div className="admin-row" key={p.id}>
            <div>
              <strong>{p.provider} · {lang === "ar" ? p.titleAr : p.titleEn}</strong>
              <small>{p.slug}</small>
            </div>
            <div className="admin-perk-actions">
              <select value={p.status} onChange={(e) => update(p.id, { status: e.target.value })} aria-label="status">
                {["draft", "published", "archived"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={p.availability} onChange={(e) => update(p.id, { availability: e.target.value })} aria-label="availability">
                {["available", "pilot", "assisted", "targeted", "paused"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <label className="toggle-inline">
                <input type="checkbox" checked={!!p.featured} onChange={(e) => update(p.id, { featured: e.target.checked })} />
                {L("مميزة", "Featured")}
              </label>
            </div>
          </div>
        ))}
      </div>
    </Loadable>
  );
}
function AdminPerksPanel({ refresh, setRefresh }) {
  const [, L] = useText();
  const { setToast } = useApp();
  const applications = useData("/admin/perk-applications", refresh);
  const appList = useMorePages("/admin/perk-applications", applications.data, refresh);
  async function move(id, status) {
    try {
      await api(`/admin/perk-applications/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setRefresh((x) => x + 1);
      setToast(L("تم تحديث طلب الميزة", "Perk application updated"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <Loadable {...stateOf(applications)}>
      <div className="settings-form admin-perks-panel">
        <h2>{L("طلبات مزايا الأعضاء", "Member perk applications")}</h2>
        {appList.items.length ? (
          <>
          {appList.items.map((item) => (
            <div className="admin-row" key={item.id}>
              <div>
                <strong>
                  {item.User?.name} · {item.Perk?.provider}
                </strong>
                <p>
                  {item.startupName} — {item.useCase}
                </p>
                <small>
                  {item.User?.email} · {item.status}
                </small>
              </div>
              <div className="admin-perk-actions">
                {item.status === "submitted" && (
                  <button onClick={() => move(item.id, "reviewing")}>
                    {L("ابدأ المراجعة", "Start review")}
                  </button>
                )}
                {["submitted", "reviewing"].includes(item.status) && (
                  <button onClick={() => move(item.id, "info_requested")}>
                    {L("اطلب معلومات", "Request info")}
                  </button>
                )}
                {item.status === "reviewing" && (
                  <button
                    onClick={() =>
                      move(
                        item.id,
                        item.Perk?.providerGroup === "ecosystem"
                          ? "submitted_to_partner"
                          : "approved",
                      )
                    }
                  >
                    {item.Perk?.providerGroup === "ecosystem"
                      ? L("أرسل للجهة", "Submit to provider")
                      : L("موافقة", "Approve")}
                  </button>
                )}
                {item.status === "submitted_to_partner" && (
                  <button onClick={() => move(item.id, "approved")}>
                    {L("تأكيد الموافقة", "Confirm approval")}
                  </button>
                )}
                {!['approved', 'rejected'].includes(item.status) && (
                  <button onClick={() => move(item.id, "rejected")}>
                    {L("رفض", "Reject")}
                  </button>
                )}
              </div>
            </div>
          ))}
          {loadMoreRow(appList, L)}
          </>
        ) : (
          <Empty
            icon={Gift}
            title={L("لا توجد طلبات مزايا", "No perk applications")}
          />
        )}
      </div>
    </Loadable>
  );
}
// --- Admin: event ticket check-in (wires POST /admin/events/check-in) -----
function AdminCheckInPanel() {
  const [, L] = useText();
  const { setToast } = useApp();
  const [code, setCode] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const r = await api("/admin/events/check-in", {
        method: "POST",
        body: JSON.stringify({ ticketCode: code.trim() }),
      });
      setResult(r);
      setCode("");
    } catch (e) {
      setToast(
        e.message === "ticket_not_found"
          ? L("رمز التذكرة غير صحيح", "Ticket code not found")
          : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="settings-form" onSubmit={submit}>
      <h2>{L("تسجيل حضور الفعاليات", "Event ticket check-in")}</h2>
      <p className="muted">
        {L(
          "أدخل رمز التذكرة الذي يعرضه العضو لتسجيل حضوره.",
          "Enter the ticket code the member presents to check them in.",
        )}
      </p>
      <label>
        {L("رمز التذكرة", "Ticket code")}
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          required
          minLength="4"
        />
      </label>
      <button className="button button-accent" disabled={busy}>
        {L("تسجيل الحضور", "Check in")}
        <BadgeCheck size={17} />
      </button>
      {result && (
        <div className="billing-alert" style={{ marginTop: 16 }}>
          <CheckCircle2 size={18} />
          <p>
            {result.alreadyCheckedIn
              ? L("تم تسجيل الحضور مسبقًا", "Already checked in")
              : L("تم تسجيل الحضور بنجاح", "Checked in successfully")}
            {result.member ? ` — ${result.member}` : ""}
            {result.event ? ` · ${result.event}` : ""}
          </p>
        </div>
      )}
    </form>
  );
}
// --- Admin: create groups & curated rooms (wires POST /admin/groups, /admin/curated-rooms) ---
function AdminContentPanel({ refresh, setRefresh }) {
  const [, L] = useText();
  const { setToast } = useApp();
  const groups = useData("/admin/groups", refresh);
  const rooms = useData("/admin/curated-rooms", refresh);
  const [group, setGroup] = useState({
    slug: "",
    nameAr: "",
    nameEn: "",
    type: "group",
    visibility: "public",
    community: "launchpad",
    description: "",
  });
  const [room, setRoom] = useState({
    title: "",
    description: "",
    community: "launchpad",
    capacity: 12,
  });
  async function createGroup(e) {
    e.preventDefault();
    try {
      await api("/admin/groups", {
        method: "POST",
        body: JSON.stringify({ ...group, status: "published" }),
      });
      setRefresh((x) => x + 1);
      setGroup({ ...group, slug: "", nameAr: "", nameEn: "", description: "" });
      setToast(L("تم إنشاء المجموعة", "Group created"));
    } catch (e) {
      setToast(e.message);
    }
  }
  async function createRoom(e) {
    e.preventDefault();
    try {
      await api("/admin/curated-rooms", {
        method: "POST",
        body: JSON.stringify({ ...room, status: "open" }),
      });
      setRefresh((x) => x + 1);
      setRoom({ ...room, title: "", description: "" });
      setToast(L("تم إنشاء الغرفة", "Room created"));
    } catch (e) {
      setToast(e.message);
    }
  }
  const communityOptions = personaData.map((p) => (
    <option value={p.slug} key={p.slug}>
      {p.name}
    </option>
  ));
  return (
    <div className="admin-content-grid">
      <form className="settings-form" onSubmit={createGroup}>
        <h2>{L("إنشاء مجموعة/شابتر", "Create group / chapter")}</h2>
        <div className="form-columns">
          <label>
            {L("المعرّف (slug)", "Slug")}
            <input
              value={group.slug}
              required
              onChange={(e) => setGroup({ ...group, slug: e.target.value })}
            />
          </label>
          <label>
            {L("النوع", "Type")}
            <select
              value={group.type}
              onChange={(e) => setGroup({ ...group, type: e.target.value })}
            >
              <option value="group">{L("مجموعة", "Group")}</option>
              <option value="chapter">{L("شابتر", "Chapter")}</option>
            </select>
          </label>
        </div>
        <div className="form-columns">
          <label>
            {L("الاسم بالعربية", "Name (Arabic)")}
            <input
              value={group.nameAr}
              required
              onChange={(e) => setGroup({ ...group, nameAr: e.target.value })}
            />
          </label>
          <label>
            {L("الاسم بالإنجليزية", "Name (English)")}
            <input
              value={group.nameEn}
              required
              onChange={(e) => setGroup({ ...group, nameEn: e.target.value })}
            />
          </label>
        </div>
        <div className="form-columns">
          <label>
            {L("المجتمع", "Community")}
            <select
              value={group.community}
              onChange={(e) => setGroup({ ...group, community: e.target.value })}
            >
              {communityOptions}
            </select>
          </label>
          <label>
            {L("الظهور", "Visibility")}
            <select
              value={group.visibility}
              onChange={(e) =>
                setGroup({ ...group, visibility: e.target.value })
              }
            >
              <option value="public">{L("عام", "Public")}</option>
              <option value="private">{L("خاص", "Private")}</option>
            </select>
          </label>
        </div>
        <label>
          {L("الوصف", "Description")}
          <textarea
            value={group.description}
            onChange={(e) =>
              setGroup({ ...group, description: e.target.value })
            }
          />
        </label>
        <button className="button button-accent">
          {L("إنشاء المجموعة", "Create group")}
          <Plus size={16} />
        </button>
        <small className="muted">
          {L(
            `${groups.data?.items ? groups.data.items.length : "—"} مجموعة موجودة`,
            `${groups.data?.items ? groups.data.items.length : "—"} groups exist`,
          )}
        </small>
      </form>
      <form className="settings-form" onSubmit={createRoom}>
        <h2>{L("إنشاء غرفة منسقة", "Create curated room")}</h2>
        <label>
          {L("العنوان", "Title")}
          <input
            value={room.title}
            required
            onChange={(e) => setRoom({ ...room, title: e.target.value })}
          />
        </label>
        <label>
          {L("الوصف", "Description")}
          <textarea
            value={room.description}
            onChange={(e) => setRoom({ ...room, description: e.target.value })}
          />
        </label>
        <div className="form-columns">
          <label>
            {L("المجتمع", "Community")}
            <select
              value={room.community}
              onChange={(e) => setRoom({ ...room, community: e.target.value })}
            >
              {communityOptions}
            </select>
          </label>
          <label>
            {L("السعة", "Capacity")}
            <input
              type="number"
              min="1"
              max="100"
              value={room.capacity}
              onChange={(e) =>
                setRoom({ ...room, capacity: Number(e.target.value) })
              }
            />
          </label>
        </div>
        <button className="button button-accent">
          {L("إنشاء الغرفة", "Create room")}
          <Plus size={16} />
        </button>
        <small className="muted">
          {L(
            `${rooms.data?.items ? rooms.data.items.length : "—"} غرفة موجودة`,
            `${rooms.data?.items ? rooms.data.items.length : "—"} rooms exist`,
          )}
        </small>
      </form>
    </div>
  );
}
// --- Admin: dynamic plan management (wires /admin/plans) ------------------
function AdminPlansPanel({ refresh, setRefresh }) {
  const [, L] = useText();
  const { setToast } = useApp();
  const plans = useData("/admin/plans", refresh);
  async function updatePlan(id, patch) {
    try {
      await api(`/admin/plans/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setRefresh((x) => x + 1);
      setToast(L("تم تحديث الخطة", "Plan updated"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <Loadable {...stateOf(plans)}>
      <div className="settings-form">
        <h2>{L("إدارة الخطط والأسعار", "Plans & pricing")}</h2>
        <p className="muted">
          {L(
            "الأسعار والمزايا مخزّنة في قاعدة البيانات ويمكن تعديلها دون تغيير الكود.",
            "Prices and benefits are stored in the database and editable without code changes.",
          )}
        </p>
        {plans.data?.items?.map((p) => (
          <div className="admin-plan-row" key={p.id}>
            <div className="admin-plan-head">
              <strong>
                {p.nameEn} <span className="muted">({p.code})</span>
              </strong>
              <label className="toggle-inline">
                <input
                  type="checkbox"
                  checked={p.active}
                  onChange={(e) =>
                    updatePlan(p.id, { active: e.target.checked })
                  }
                />
                {L("نشطة", "Active")}
              </label>
            </div>
            <div className="form-columns">
              <label>
                {L("شهري (ج.م)", "Monthly (EGP)")}
                <input
                  type="number"
                  min="0"
                  defaultValue={p.monthlyEgp}
                  onBlur={(e) =>
                    Number(e.target.value) !== p.monthlyEgp &&
                    updatePlan(p.id, { monthlyEgp: Number(e.target.value) })
                  }
                />
              </label>
              <label>
                {L("سنوي (ج.م)", "Yearly (EGP)")}
                <input
                  type="number"
                  min="0"
                  defaultValue={p.yearlyEgp}
                  onBlur={(e) =>
                    Number(e.target.value) !== p.yearlyEgp &&
                    updatePlan(p.id, { yearlyEgp: Number(e.target.value) })
                  }
                />
              </label>
            </div>
          </div>
        ))}
      </div>
    </Loadable>
  );
}
// Arabic + English text for the two-person approval error codes.
function approvalErrorText(L, code) {
  return (
    {
      reason_required: L("اكتب سببًا لا يقل عن 10 أحرف", "Write a reason of at least 10 characters"),
      request_stale: L("تغيّرت البيانات منذ تقديم الطلب. قدّم طلبًا جديدًا", "The data changed since the request was made. File a new request"),
      attempt_not_refundable: L("هذه العملية غير قابلة للاسترداد", "This payment cannot be refunded"),
      invalid_refund_amount: L("مبلغ الاسترداد غير صالح", "The refund amount is not valid"),
      request_already_pending: L("يوجد طلب معلق لنفس الهدف", "A request for this target is already pending"),
      self_approval_forbidden: L("لا يمكنك قرار طلب قدمته أنت", "You cannot decide a request you made yourself"),
      super_admin_required: L("هذا الطلب يحتاج مشرفًا أعلى", "This request needs a super admin"),
      request_expired: L("انتهت مهلة الطلب", "This request has expired"),
      request_not_pending: L("تم البت في الطلب بالفعل", "This request was already decided"),
      note_required: L("اكتب ملاحظة الرفض", "Write a rejection note"),
      payment_confirmation_required: L("يجب تأكيد الدفع أولًا", "Payment must be confirmed first"),
      not_found: L("العنصر غير موجود", "Not found"),
      refund_review_pending: L(
        "يوجد طلب استرداد سابق لهذه العملية يحتاج مراجعة. لا يمكن تقديم طلب جديد قبل مراجعته",
        "An earlier refund for this payment needs review. A new request is blocked until it is checked",
      ),
      request_review_pending: L("يوجد طلب سابق يحتاج مراجعة", "An earlier request for this target needs review"),
      provider_unknown: L(
        "لم يرد مزود الدفع بوضوح. قد يكون المبلغ قد رُد. وُضع الطلب للمراجعة؛ لا تعد المحاولة",
        "The payment provider gave no clear answer. The money may have been refunded. The request was put up for review; do not retry",
      ),
      provider_refund_rejected: L("رفض مزود الدفع الاسترداد. لم يُرد أي مبلغ", "The payment provider refused the refund. No money moved"),
    }[code] || code
  );
}
// Labelled reason dialog (replaces window.prompt). Returns [element, open].
// open({ title, reasonLabel, amountLabel?, amountDefault?, submitLabel, onSubmit(reason, amount) }).
// Focus goes into the first field, Esc closes, text fields use dir="auto" so
// Arabic and English both work.
// The modal rules (focus in and back, Tab trap, Esc, inert page, scroll lock)
// live in the shared Dialog in ./ui.jsx.
function useReasonDialog(L) {
  const [cfg, setCfg] = useState(null);
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const firstRef = React.useRef(null);
  const close = () => setCfg(null);
  const open = (c) => {
    setReason("");
    setAmount(c.amountDefault ?? "");
    setBusy(false);
    setCfg(c);
  };
  if (!cfg) return [null, open];
  const ok = reason.trim().length >= 10 && (cfg.amountLabel ? Number(amount) > 0 : true);
  const element = (
    <Dialog className="perk-apply-panel" aria-labelledby="reason-dialog-title" initialFocusRef={firstRef} onClose={close}>
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={close} />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok || busy) return;
          // The dialog stays open (and keeps the typed reason) when the
          // request fails: onSubmit returns false on failure.
          setBusy(true);
          const done = await cfg.onSubmit(reason.trim(), Number(amount));
          setBusy(false);
          if (done !== false) close();
        }}
      >
        <h2 id="reason-dialog-title">{cfg.title}</h2>
        {cfg.amountLabel && (
          <label>
            {cfg.amountLabel}
            <input
              ref={firstRef}
              type="number"
              min="1"
              dir="ltr"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </label>
        )}
        <label>
          {cfg.reasonLabel}
          <textarea
            ref={cfg.amountLabel ? undefined : firstRef}
            dir="auto"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={10}
            maxLength={500}
            required
            aria-describedby="reason-dialog-hint"
          />
        </label>
        <small id="reason-dialog-hint">{L("10 أحرف على الأقل", "At least 10 characters")}</small>
        <div>
          <button type="submit" disabled={!ok || busy}>{cfg.submitLabel}</button>{" "}
          <button type="button" onClick={close}>{L("إلغاء", "Cancel")}</button>
        </div>
      </form>
    </Dialog>
  );
  return [element, open];
}
// Confirm step before an irreversible admin action. Returns [element, ask].
// ask({ title, lines: [text], confirmLabel, onConfirm }). Same focus rules
// as the reason dialog; Esc or Cancel does nothing.
function useConfirmDialog(L) {
  const [cfg, setCfg] = useState(null);
  const cancelRef = React.useRef(null);
  const closeConfirm = React.useCallback(() => setCfg(null), []);
  if (!cfg) return [null, setCfg];
  const element = (
    <Dialog className="perk-apply-panel" role="alertdialog" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-body" initialFocusRef={cancelRef} onClose={closeConfirm}>
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={() => setCfg(null)} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const run = cfg.onConfirm;
          setCfg(null);
          run();
        }}
      >
        <h2 id="confirm-dialog-title">{cfg.title}</h2>
        <div id="confirm-dialog-body">
          {cfg.lines.map((line, i) => (
            <p key={i} dir="auto">{line}</p>
          ))}
        </div>
        <div>
          <button type="submit">{cfg.confirmLabel}</button>{" "}
          <button type="button" ref={cancelRef} onClick={() => setCfg(null)}>{L("إلغاء", "Cancel")}</button>
        </div>
      </form>
    </Dialog>
  );
  return [element, setCfg];
}
// --- Admin: payment ledger, refunds, reconciliation ------------------------
function AdminPaymentsPanel() {
  const [, L] = useText();
  const { setToast, lang } = useApp();
  const [dialog, openDialog] = useReasonDialog(L);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, stale, updatedAt, reload } = useData(
    `/admin/payments?page=${page}${status === "flagged" ? "&flagged=1" : status ? `&status=${status}` : ""}`,
    refresh,
  );
  async function refund(p, reason, amount) {
    try {
      await api(`/admin/payments/${p.id}/refund`, {
        method: "POST",
        body: JSON.stringify({ amountEgp: amount, reason }),
      });
      setToast(
        L(
          "أُرسل طلب الاسترداد. يحتاج موافقة مشرف آخر في تبويب الموافقات",
          "Refund request sent. A different admin must approve it in the Approvals tab",
        ),
      );
      setRefresh((x) => x + 1);
      return true;
    } catch (e) {
      setToast(approvalErrorText(L, e.message));
      return false;
    }
  }
  async function reconcile(p) {
    try {
      const r = await api(`/admin/payments/${p.id}/reconcile`, { method: "POST" });
      setToast(
        r.configured === false
          ? L("الدفع بالبطاقة غير مفعّل", "Card payments are not enabled")
          : r.found
            ? L("تمت المطابقة", "Reconciled")
            : L("لا توجد عملية لدى البوابة", "No gateway order found"),
      );
      setRefresh((x) => x + 1);
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="settings-form">
      <h2>{L("المدفوعات", "Payments")}</h2>
      {dialog}
      <label>
        {L("الحالة", "Status")}
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{L("الكل", "All")}</option>
          {["pending", "paid", "failed", "refunded", "canceled"].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
          <option value="flagged">{L("تحتاج مراجعة", "Needs review")}</option>
        </select>
      </label>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data?.items?.map((p) => (
          <div className="admin-row" key={p.id}>
            <div>
              <strong>
                {p.user?.name} · {p.plan?.nameEn} · {formatEgp(p.amountEgp, lang)}
              </strong>
              <p>{p.user?.email}</p>
              {p.needsReview && (
                <p role="note" style={{ overflowWrap: "anywhere" }}>
                  <strong>{L("تحتاج مراجعة: قد يحتفظ البنك بمبلغ لم يُطبَّق. راجع البنك واستردّه عند الحاجة.", "Needs review: the bank may hold money that was not applied. Check the bank and refund if needed.")}</strong>
                </p>
              )}
              <small>
                {p.status}
                {p.failureCode ? ` · ${p.failureCode}` : ""}
                {p.refundedAmountEgp ? ` · refunded ${p.refundedAmountEgp}` : ""} ·{" "}
                {dateTime(p.createdAt, L)}
              </small>
            </div>
            <div className="admin-perk-actions">
              {p.status === "paid" && (
                <button onClick={() =>
                    openDialog({
                      title: L("طلب استرداد", "Request a refund"),
                      amountLabel: L("مبلغ الاسترداد (ج.م)", "Refund amount (EGP)"),
                      amountDefault: String(p.amountEgp - p.refundedAmountEgp),
                      reasonLabel: L("سبب الاسترداد", "Reason for the refund"),
                      submitLabel: L("إرسال الطلب", "Send request"),
                      onSubmit: (reason, amount) => refund(p, reason, amount),
                    })
                  }>{L("استرداد", "Refund")}</button>
              )}
              {["pending", "failed"].includes(p.status) && p.merchantOrderId && (
                <button onClick={() => reconcile(p)}>{L("مطابقة", "Reconcile")}</button>
              )}
            </div>
          </div>
        ))}
        {data?.items?.length === 0 && <p className="muted">{L("لا توجد مدفوعات", "No payments")}</p>}
        {data?.totalPages > 1 && (
          <div className="pagination-row">
            <button className="button button-outline" disabled={page <= 1} onClick={() => setPage((x) => x - 1)}>{L("السابق", "Prev")}</button>
            <span>{page} / {data.totalPages}</span>
            <button className="button button-outline" disabled={page >= data.totalPages} onClick={() => setPage((x) => x + 1)}>{L("التالي", "Next")}</button>
          </div>
        )}
      </Loadable>
    </div>
  );
}
// --- Admin: two-person approvals (manual activation, refunds) --------------
function AdminApprovalsPanel() {
  const [, L] = useText();
  const { setToast, lang, user: currentUser } = useApp();
  const [now] = useState(() => Date.now());
  const noteRef = React.useRef(null);
  const [refresh, setRefresh] = useState(0);
  const [rejecting, setRejecting] = useState(null);
  const [note, setNote] = useState("");
  const [review, setReview] = useState(false);
  const [confirmDialog, askConfirm] = useConfirmDialog(L);
  const isSuper = currentUser.role === "super_admin";
  const { data, loading, error, stale, updatedAt, reload } = useData(`/admin/approvals${review ? "?status=needs_review" : ""}`, refresh);
  // Move focus into the note field when it opens.
  useEffect(() => {
    if (rejecting) noteRef.current?.focus();
  }, [rejecting]);
  const errorText = (code) => approvalErrorText(L, code);
  async function decide(item, verb) {
    try {
      await api(`/admin/approvals/${item.id}/${verb}`, {
        method: "POST",
        body: JSON.stringify(verb === "reject" ? { note } : {}),
      });
      setRejecting(null);
      setNote("");
      setRefresh((x) => x + 1);
      setToast(verb === "approve" ? L("تمت الموافقة", "Approved") : L("تم الرفض", "Rejected"));
    } catch (e) {
      setToast(errorText(e.message));
    }
  }
  const actionName = (a) =>
    a === "activate_subscription" ? L("تفعيل اشتراك", "Activate subscription") : L("استرداد مبلغ", "Refund payment");
  const age = (d) => {
    const h = Math.max(0, Math.floor((now - new Date(d).getTime()) / 3600000));
    if (h < 1) return L("أقل من ساعة", "under 1 hour");
    // Arabic number agreement: 1 ساعة واحدة, 2 ساعتان, 3-10 ساعات, 11+ ساعة.
    const ar = h === 1 ? "ساعة واحدة" : h === 2 ? "ساعتان" : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
    return L(ar, h === 1 ? "1 hour" : `${h} hours`);
  };
  const askApprove = (item) =>
    askConfirm({
      title: L("تأكيد الموافقة", "Confirm approval"),
      lines: [
        `${actionName(item.action)}${item.payload?.amountEgp ? ` · ${formatEgp(item.payload.amountEgp, lang)}` : ""}${item.payload?.planCode ? ` · ${item.payload.planCode}` : ""}`,
        <>
          {L("الهدف", "Target")}: <bdi dir="ltr">{item.targetType} {item.targetId.slice(0, 8)}</bdi>
        </>,
        item.action === "refund_payment"
          ? L("سيُرد المبلغ للعضو عبر مزود الدفع. لا يمكن التراجع.", "The money goes back to the member through the payment provider. This cannot be undone.")
          : L("سيُفعّل الاشتراك المدفوع فورًا.", "The paid subscription becomes active now."),
      ],
      confirmLabel: L("نعم، وافق", "Yes, approve"),
      onConfirm: () => decide(item, "approve"),
    });
  return (
    <div className="settings-form">
      <h2>{L("الموافقات", "Approvals")}</h2>
      {confirmDialog}
      <p className="muted">
        {L(
          "كل تفعيل يدوي أو استرداد يحتاج موافقة مشرف آخر غير صاحب الطلب.",
          "Every manual activation or refund needs a different admin to approve it.",
        )}
      </p>
      {isSuper && (
        <label>
          <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} />{" "}
          {L("عرض ما يحتاج مراجعة فقط", "Show only items that need review")}
        </label>
      )}
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data?.items?.map((item) => {
          const own = item.requestedBy?.id === currentUser.id;
          const needsSuper = item.action === "activate_subscription" && currentUser.role !== "super_admin";
          const blocked = own || needsSuper;
          return (
            <div className="admin-row" key={item.id}>
              <div>
                <strong>
                  {actionName(item.action)}
                  {item.payload?.amountEgp ? ` · ${formatEgp(item.payload.amountEgp, lang)}` : ""}
                  {item.payload?.planCode ? ` · ${item.payload.planCode}` : ""}
                </strong>
                <p>
                  {L("السبب", "Reason")}: {item.reason}
                </p>
                <small>
                  {L("الطالب", "Requested by")}: {item.requestedBy?.name || "-"} (
                  <bdi dir="ltr">{item.requestedBy?.email || "-"}</bdi>) · {L("منذ", "age")} {age(item.createdAt)} ·{" "}
                  {L("الهدف", "Target")}: <bdi dir="ltr">{item.targetType} {item.targetId.slice(0, 8)}</bdi>
                </small>
                {item.needsReview && (
                  <p role="note">
                    <strong>
                      {L(
                        "يحتاج مراجعة: وُوفق عليه لكن لم يُتأكد من تنفيذه. راجع الدفع والسجل يدويًا.",
                        "Needs review: approved but not confirmed as done. Check the payment and audit log by hand.",
                      )}
                    </strong>
                  </p>
                )}
                {own && (
                  <p role="note" id={`appr-why-${item.id}`}>{L("طلبك أنت، يقرره مشرف آخر.", "Your own request. Another admin must decide it.")}</p>
                )}
                {!own && needsSuper && (
                  <p role="note" id={`appr-why-${item.id}`}>{L("يقرره مشرف أعلى فقط.", "Only a super admin can decide this one.")}</p>
                )}
                {rejecting === item.id && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      decide(item, "reject");
                    }}
                  >
                    <label>
                      {L("ملاحظة الرفض (مطلوبة)", "Rejection note (required)")}
                      <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        maxLength={500}
                        required
                        minLength={3}
                        ref={noteRef}
                      />
                    </label>
                    <button type="submit">{L("تأكيد الرفض", "Confirm rejection")}</button>{" "}
                    <button type="button" onClick={() => { setRejecting(null); setNote(""); }}>
                      {L("إلغاء", "Cancel")}
                    </button>
                  </form>
                )}
              </div>
              <div className="admin-perk-actions">
                <button disabled={blocked || item.status !== "pending"} aria-describedby={blocked ? `appr-why-${item.id}` : undefined} onClick={() => askApprove(item)}>
                  {L("موافقة", "Approve")}
                </button>
                <button disabled={blocked || item.status !== "pending"} aria-describedby={blocked ? `appr-why-${item.id}` : undefined} onClick={() => { setRejecting(item.id); setNote(""); }}>
                  {L("رفض", "Reject")}
                </button>
              </div>
            </div>
          );
        })}
        {data?.items?.length === 0 && <p className="muted">{L("لا توجد طلبات معلقة", "No pending requests")}</p>}
      </Loadable>
    </div>
  );
}
// --- Admin: small tag manager (item 11; wires /admin/tags) -----------------
/* eslint-disable react/prop-types -- internal component, props: tags, colors, onAction */
function AdminTagManager({ tags, colors, onAction }) {
  const [, L] = useText();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState("gray");
  return (
    <div className="tag-manager">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {L("إدارة الوسوم", "Manage tags")}
      </button>
      {open && (
        <div>
          <form
            className="search-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              onAction("/admin/tags", "POST", { name, color }, L("تم إنشاء الوسم", "Tag created"));
              setName("");
            }}
          >
            <input
              maxLength={40}
              placeholder={L("اسم الوسم", "Tag name")}
              aria-label={L("اسم الوسم", "Tag name")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <select aria-label={L("اللون", "Color")} value={color} onChange={(e) => setColor(e.target.value)}>
              {colors.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button className="button button-accent">{L("إضافة", "Add")}</button>
          </form>
          {tags.length === 0 && <p className="muted">{L("لا توجد وسوم", "No tags yet")}</p>}
          {tags.map((t) => (
            <div className="tag-manager-row" key={t.id}>
              <span className={`member-tag member-tag-${t.color}`}>{t.name}</span>
              <small className="muted">{L(`${t.members} عضو`, `${t.members} members`)}</small>
              <button
                type="button"
                onClick={async () => {
                  const next = await ask({ title: L("إعادة تسمية الوسم", "Rename tag"), confirm: L("حفظ", "Save"), field: { label: L("اسم جديد", "New name"), value: t.name, single: true, max: 60 } });
                  if (next && next.trim() && next !== t.name)
                    onAction(`/admin/tags/${t.id}`, "PATCH", { name: next }, L("تمت إعادة التسمية", "Renamed"));
                }}
              >
                {L("إعادة تسمية", "Rename")}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (
                    t.members > 0 &&
                    !(await ask({
                      title: L("حذف الوسم؟", "Delete this tag?"),
                      body: L(`سيُزال هذا الوسم من ${t.members} عضو.`, `This removes the tag from ${t.members} members.`),
                      confirm: L("حذف", "Delete"),
                    }))
                  )
                    return;
                  onAction(`/admin/tags/${t.id}?confirm=true`, "DELETE", null, L("تم حذف الوسم", "Tag deleted"));
                }}
              >
                {L("حذف", "Delete")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
/* eslint-enable react/prop-types */
// --- Admin: user management (wires /admin/users) --------------------------
function AdminUsersPanel({ currentUser }) {
  const [, L] = useText();
  const { setToast } = useApp();
  const [q, setQ] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(1);
  const [tagFilter, setTagFilter] = useState("");
  useEffect(() => setPage(1), [submitted, tagFilter]);
  const { data, loading, error, stale, updatedAt, reload } = useData(
    `/admin/users?q=${encodeURIComponent(submitted)}&page=${page}${tagFilter ? `&tag=${encodeURIComponent(tagFilter)}` : ""}`,
    refresh,
  );
  const tagsData = useData("/admin/tags", refresh);
  const allTags = tagsData.data?.items || [];
  async function tagAction(path, method, body, okText) {
    try {
      await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setRefresh((x) => x + 1);
      setToast(okText || L("تم الحفظ", "Saved"));
    } catch (e) {
      setToast(e.message);
    }
  }
  async function act(id, body) {
    try {
      await api(`/admin/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setRefresh((x) => x + 1);
      setToast(L("تم الحفظ", "Saved"));
    } catch (e) {
      setToast(
        e.message === "super_admin_required"
          ? L("يتطلب صلاحية super admin", "Requires super admin")
          : e.message,
      );
    }
  }
  return (
    <div className="settings-form">
      <h2>{L("إدارة المستخدمين", "User management")}</h2>
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(q);
        }}
      >
        <input
          placeholder={L("ابحث بالاسم أو البريد", "Search name or email")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          aria-label={L("تصفية بالوسم", "Filter by tag")}
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
        >
          <option value="">{L("كل الوسوم", "All tags")}</option>
          {allTags.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className="button button-accent">{L("بحث", "Search")}</button>
      </form>
      <AdminTagManager tags={allTags} colors={tagsData.data?.colors || []} onAction={tagAction} />
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data?.items?.map((u) => (
          <div className="admin-row" key={u.id}>
            <div>
              <strong>
                {u.name} <span className="muted">@{u.username}</span>
              </strong>
              <p>{u.email}</p>
              <small>
                {u.role} · {u.status}
                {u.emailVerified ? " · verified" : " · unverified"}
              </small>
              <div className="member-tags" aria-label={L("الوسوم", "Tags")}>
                {(u.tags || []).map((t) => (
                  <span className={`member-tag member-tag-${t.color}`} key={t.id}>
                    {t.name}
                    <button
                      type="button"
                      aria-label={L(`إزالة الوسم ${t.name}`, `Remove tag ${t.name}`)}
                      onClick={() => tagAction(`/admin/users/${u.id}/tags/${t.id}`, "DELETE")}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {allTags.some((t) => !(u.tags || []).some((x) => x.id === t.id)) && (
                  <select
                    aria-label={L("إضافة وسم", "Add tag")}
                    value=""
                    onChange={(e) =>
                      e.target.value &&
                      tagAction(`/admin/users/${u.id}/tags`, "POST", { tagId: e.target.value })
                    }
                  >
                    <option value="">{L("+ وسم", "+ Tag")}</option>
                    {allTags
                      .filter((t) => !(u.tags || []).some((x) => x.id === t.id))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>
            </div>
            <div className="admin-perk-actions">
              {u.status === "active" ? (
                <button
                  onClick={async () => {
                    const reason = await ask({ title: L("إيقاف العضو", "Suspend member"), confirm: L("إيقاف", "Suspend"), field: { label: L("سبب الإيقاف", "Suspension reason") } });
                    if (reason) act(u.id, { action: "suspend", reason });
                  }}
                  disabled={u.id === currentUser.id}
                >
                  {L("إيقاف", "Suspend")}
                </button>
              ) : u.status === "suspended" ? (
                <button onClick={() => act(u.id, { action: "reinstate" })}>
                  {L("إعادة تفعيل", "Reinstate")}
                </button>
              ) : null}
              {currentUser.role === "super_admin" && u.id !== currentUser.id && (
                <select
                  value={u.role}
                  onChange={(e) =>
                    act(u.id, { action: "set_role", role: e.target.value })
                  }
                >
                  <option value="member">member</option>
                  <option value="moderator">moderator</option>
                  <option value="admin">admin</option>
                  <option value="super_admin">super_admin</option>
                </select>
              )}
            </div>
          </div>
        ))}
        {data && (
          <div className="pagination-row">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {L("السابق", "Prev")}
            </button>
            <small className="muted">
              {L(
                `${data.total} مستخدم · صفحة ${data.page}/${Math.max(1, data.totalPages)}`,
                `${data.total} users · page ${data.page}/${Math.max(1, data.totalPages)}`,
              )}
            </small>
            <button
              type="button"
              disabled={page >= (data.totalPages || 1)}
              onClick={() => setPage((p) => p + 1)}
            >
              {L("التالي", "Next")}
            </button>
          </div>
        )}
      </Loadable>
    </div>
  );
}
// --- Admin: feature flags (wires /admin/feature-flags) --------------------
// The page itself is src/admin/flags/FlagsPage.jsx (table, create/edit dialog,
// roles, percentage, delete). A change also refreshes the other admin loads.
function AdminFlagsPanel({ refresh, setRefresh }) {
  return <FlagsPage refresh={refresh} onChanged={() => setRefresh((x) => x + 1)} />;
}
// --- Admin: CMS editor (wires /admin/cms) ---------------------------------
function AdminCmsPanel({ refresh, setRefresh }) {
  const [, L] = useText();
  const { setToast } = useApp();
  const cms = useData("/admin/cms", refresh);
  const [entry, setEntry] = useState({
    key: "",
    locale: "ar",
    value: "",
    status: "draft",
  });
  async function save(e) {
    e.preventDefault();
    try {
      await api(`/admin/cms/${encodeURIComponent(entry.key)}/${entry.locale}`, {
        method: "PUT",
        body: JSON.stringify({ value: entry.value, status: entry.status }),
      });
      setRefresh((x) => x + 1);
      setEntry({ ...entry, key: "", value: "" });
      setToast(L("تم حفظ المحتوى", "Content saved"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="admin-content-grid">
      <form className="settings-form" onSubmit={save}>
        <h2>{L("تحرير المحتوى", "Edit content entry")}</h2>
        <div className="form-columns">
          <label>
            {L("المفتاح", "Key")}
            <input
              value={entry.key}
              required
              onChange={(e) => setEntry({ ...entry, key: e.target.value })}
            />
          </label>
          <label>
            {L("اللغة", "Locale")}
            <select
              value={entry.locale}
              onChange={(e) => setEntry({ ...entry, locale: e.target.value })}
            >
              <option value="ar">ar</option>
              <option value="en">en</option>
            </select>
          </label>
        </div>
        <label>
          {L("القيمة", "Value")}
          <textarea
            value={entry.value}
            required
            onChange={(e) => setEntry({ ...entry, value: e.target.value })}
          />
        </label>
        <label>
          {L("الحالة", "Status")}
          <select
            value={entry.status}
            onChange={(e) => setEntry({ ...entry, status: e.target.value })}
          >
            <option value="draft">{L("مسودة", "Draft")}</option>
            <option value="published">{L("منشور", "Published")}</option>
          </select>
        </label>
        <button className="button button-accent">{L("حفظ", "Save")}</button>
      </form>
      <div className="settings-form">
        <h2>{L("المحتوى الحالي", "Current entries")}</h2>
        <Loadable {...stateOf(cms)}>
          {cms.data?.items?.length ? (
            cms.data.items.map((c) => (
              <div className="admin-row" key={`${c.key}-${c.locale}`}>
                <div>
                  <strong>
                    {c.key} · {c.locale}
                  </strong>
                  <p>{c.value?.slice(0, 120)}</p>
                  <small>{c.status}</small>
                </div>
                <button
                  onClick={() =>
                    setEntry({
                      key: c.key,
                      locale: c.locale,
                      value: c.value,
                      status: c.status,
                    })
                  }
                >
                  {L("تحرير", "Edit")}
                </button>
              </div>
            ))
          ) : (
            <p className="muted">{L("لا يوجد محتوى بعد", "No entries yet")}</p>
          )}
        </Loadable>
      </div>
    </div>
  );
}
// --- Admin: background jobs / outbox (wires /admin/outbox) ----------------
function AdminJobsPanel() {
  const [, L] = useText();
  const { setToast } = useApp();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, stale, updatedAt, reload } = useData("/admin/outbox", refresh);
  async function retry(id) {
    try {
      await api(`/admin/outbox/${id}/retry`, { method: "POST" });
      setRefresh((x) => x + 1);
      setToast(L("تمت إعادة الجدولة", "Re-queued"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="settings-form">
      <h2>{L("المهام الخلفية", "Background jobs")}</h2>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data?.items?.map((j) => (
          <div className="admin-row" key={j.id}>
            <div>
              <strong>
                {j.kind} · {j.status}
              </strong>
              <small>
                {L("محاولات", "attempts")}: {j.attempts}/{j.maxAttempts}
                {j.lastError ? ` · ${j.lastError.slice(0, 80)}` : ""}
              </small>
            </div>
            {["failed", "dead"].includes(j.status) && (
              <button onClick={() => retry(j.id)}>{L("إعادة", "Retry")}</button>
            )}
          </div>
        ))}
        {data?.items?.length === 0 && (
          <p className="muted">{L("لا توجد مهام", "No jobs")}</p>
        )}
      </Loadable>
    </div>
  );
}
// --- Admin: audit log viewer (wires /admin/audit) -------------------------
// Read-only. Filters go to the server (action, denied only, from/to dates);
// each row names its actor. Rows cannot be edited anywhere (insert-only).
function AdminAuditPanel() {
  const [, L] = useText();
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ action: "", from: "", to: "", denied: false });
  const [applied, setApplied] = useState(form);
  const query = new URLSearchParams({ page: String(page) });
  if (applied.denied) query.set("denied", "true");
  else if (applied.action.trim()) query.set("action", applied.action.trim());
  if (applied.from) query.set("from", applied.from);
  if (applied.to) query.set("to", applied.to);
  const { data, loading, error, stale, updatedAt, reload } = useData(`/admin/audit?${query}`);
  const roleName = (r) =>
    ({
      member: L("عضو", "Member"),
      moderator: L("مشرف", "Moderator"),
      admin: L("مدير", "Admin"),
      super_admin: L("مدير عام", "Super admin"),
    })[r] || r;
  return (
    <div className="settings-form">
      <h2>{L("سجل التدقيق", "Audit log")}</h2>
      <p className="muted">
        {L(
          "للقراءة فقط. الصفوف تُضاف ولا تُعدَّل ولا تُحذف.",
          "Read only. Rows are added and never changed or deleted.",
        )}
      </p>
      <form
        className="audit-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied(form);
        }}
      >
        <label>
          {L("الإجراء", "Action")}
          <input
            value={form.action}
            disabled={form.denied}
            aria-describedby="audit-action-hint"
            placeholder="suspend_user"
            onChange={(e) => setForm({ ...form, action: e.target.value })}
          />
        </label>
        <label>
          {L("من", "From")}
          <input type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
        </label>
        <label>
          {L("إلى", "To")}
          <input type="date" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={form.denied}
            onChange={(e) => setForm({ ...form, denied: e.target.checked })}
          />
          {L("محاولات مرفوضة فقط", "Refused attempts only")}
        </label>
        <small id="audit-action-hint" className="muted">
          {L("مع «المرفوضة فقط» لا يُستخدم حقل الإجراء.", "With refused only, the action field is not used.")}
        </small>
        <button className="button button-outline" type="submit">
          {L("تصفية", "Filter")}
        </button>
      </form>
      <p className="sr-only" role="status" aria-live="polite">
        {data ? L(`${data.total} صف`, `${data.total} rows`) : ""}
      </p>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data?.items?.length ? (
          <div className="audit-list" role="list">
            {data.items.map((a) => (
              <div className="audit-row" role="listitem" key={a.id}>
                <strong>{a.action}</strong>
                {/* Routes and codes are Latin text: keep them left-to-right in Arabic. */}
                <bdi dir="ltr" className="muted">
                  {a.subjectType}:{String(a.subjectId).slice(0, a.subjectType === "route" ? 80 : 8)}
                  {a.details ? ` · ${a.details}` : ""}
                </bdi>
                <span>
                  {a.actor ? (
                    <>
                      <bdi>{a.actor.name}</bdi> · {roleName(a.actor.role)}
                    </>
                  ) : a.UserId ? (
                    L("مستخدم غير معروف", "Unknown user")
                  ) : (
                    L("النظام", "System")
                  )}
                </span>
                <small>{dateTime(a.createdAt, L)}</small>
              </div>
            ))}
          </div>
        ) : (
          <Empty icon={Shield} title={L("لا توجد صفوف لهذه التصفية", "No rows for this filter")} />
        )}
        {data && data.totalPages > 1 && (
          <div className="pagination-row">
            <button
              className="button button-outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              {L("السابق", "Prev")}
            </button>
            <span>
              {page} / {data.totalPages}
            </span>
            <button
              className="button button-outline"
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              {L("التالي", "Next")}
            </button>
          </div>
        )}
      </Loadable>
    </div>
  );
}
// COM-ADM-07: Admin > Moderation (moderators and up), on the COM-ADM-06
// routes. Mute or ban a member by username, see active actions and lift one
// with a note, and decide appeals. Rank rules, the second-moderator rule for
// appeals and every audit row are enforced by the server; refusals are shown
// in plain words.
const MODERATION_ERRORS = (L) => ({
  not_found: L("لا يوجد عضو بهذا الاسم.", "No member with that username."),
  cannot_moderate_self: L("لا يمكنك اتخاذ إجراء على نفسك.", "You cannot act on yourself."),
  moderation_rank_required: L("هذا العضو في رتبتك أو أعلى، أو الإجراء من رتبة أعلى.", "This member is your rank or higher, or the action came from a higher rank."),
  use_account_suspension: L("للحظر من كل المنصة استخدم إيقاف الحساب في المستخدمين.", "For a platform-wide ban use account suspension in Users."),
  reason_required: L("اكتب سببًا من 10 أحرف على الأقل.", "Write a reason of at least 10 characters."),
  invalid_community: L("اختر مجتمعًا.", "Choose a community."),
  invalid_days: L("المدة من 1 إلى 365 يومًا.", "Duration is 1 to 365 days."),
  appeal_needs_another_moderator: L("من اتخذ الإجراء لا يبت في الاعتراض عليه.", "The person who acted cannot decide its appeal."),
  appeal_decided: L("تم البت في هذا الاعتراض.", "This appeal is already decided."),
  already_lifted: L("رُفع هذا الإجراء من قبل.", "This action is already lifted."),
  note_required: L("اكتب ملاحظة.", "Write a note."),
  too_many_requests: tooManyText(L),
});
function AdminModerationPanel() {
  const [, L] = useText();
  const { lang, setToast, user: me } = useApp();
  const [refresh, setRefresh] = useState(0);
  const [dialog, openDialog] = useReasonDialog(L);
  const active = useData("/admin/moderation?active=true", refresh);
  const activeList = useMorePages("/admin/moderation?active=true", active.data, refresh);
  const appeals = useData("/admin/appeals", refresh);
  const appealList = useMorePages("/admin/appeals", appeals.data, refresh);
  // Communities come from the server (the slugs the server checks).
  const communities = useData("/communities");
  const [form, setForm] = useState({ username: "", kind: "mute", scope: "community", community: "", days: "", reason: "" });
  const community = form.community || communities.data?.items?.[0]?.slug || "";
  const [busy, setBusy] = useState(false);
  // Refusals look like errors, not like a saved change.
  const fail = (code) =>
    setToast({
      kind: "error",
      text: MODERATION_ERRORS(L)[code] || L("تعذّر الحفظ. حاول مرة أخرى.", "Could not save. Try again."),
    });
  const when = (iso) => new Date(iso).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const body = { username: form.username, kind: form.kind, scope: form.scope, reason: form.reason };
      if (form.scope === "community") body.community = community;
      if (form.days) body.days = Number(form.days);
      await api("/admin/moderation", { method: "POST", body: JSON.stringify(body) });
      setForm({ ...form, username: "", reason: "", days: "" });
      setRefresh((x) => x + 1);
      setToast(L("تم الحفظ وأُبلغ العضو بالسبب.", "Saved. The member was told the reason."));
    } catch (err) {
      fail(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function send(url, body, done) {
    try {
      await api(url, { method: "POST", body: JSON.stringify(body) });
      setRefresh((x) => x + 1);
      setToast(done);
      return true;
    } catch (err) {
      fail(err.message);
      return false;
    }
  }
  const lift = (a) =>
    openDialog({
      title: L("رفع الإجراء", "Lift this action"),
      reasonLabel: L("ملاحظة للعضو", "Note for the member"),
      submitLabel: L("ارفع", "Lift"),
      onSubmit: (note) => send(`/admin/moderation/${a.id}/lift`, { note }, L("تم الرفع وأُبلغ العضو.", "Lifted. The member was told.")),
    });
  const decide = (p, decision) =>
    openDialog({
      title: decision === "lift" ? L("قبول الاعتراض ورفع الإجراء", "Accept the appeal and lift") : L("رفض الاعتراض", "Keep the action"),
      reasonLabel: L("ملاحظة للعضو", "Note for the member"),
      submitLabel: decision === "lift" ? L("اقبل وارفع", "Accept and lift") : L("ارفض", "Keep it"),
      onSubmit: (note) => send(`/admin/appeals/${p.id}/decide`, { decision, note }, L("تم حفظ القرار وأُبلغ العضو.", "Decision saved. The member was told.")),
    });
  const ok = form.username.trim() && form.reason.trim().length >= 10;
  return (
    <div className="admin-moderation">
      {dialog}
      <form className="settings-form" onSubmit={submit} aria-labelledby="mod-new-title">
        <h2 id="mod-new-title">{L("كتم أو حظر عضو", "Mute or ban a member")}</h2>
        <div className="form-columns">
          <label>
            {L("اسم المستخدم", "Username")}
            <input dir="ltr" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="@username" required />
          </label>
          <label>
            {L("الإجراء", "Action")}
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value, scope: e.target.value === "ban" ? "community" : form.scope })}>
              <option value="mute">{L("كتم (لا ينشر ولا يعلّق ولا يراسل)", "Mute (no posts, comments or messages)")}</option>
              <option value="ban">{L("حظر من مجتمع", "Ban from a community")}</option>
            </select>
          </label>
          <label>
            {L("النطاق", "Where")}
            <select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} disabled={form.kind === "ban"}>
              <option value="community">{L("مجتمع واحد", "One community")}</option>
              <option value="platform">{L("كل المنصة", "Whole platform")}</option>
            </select>
          </label>
          {form.scope === "community" && (
            <label>
              {L("المجتمع", "Community")}
              <select name="community" value={community} onChange={(e) => setForm({ ...form, community: e.target.value })}>
                {(communities.data?.items || []).map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {lang === "ar" ? c.nameAr : c.nameEn}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {L("المدة بالأيام (اتركها فارغة للافتراضي)", "Days (blank for the default)")}
            <input type="number" min="1" max="365" dir="ltr" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} />
            <small className="muted">{form.kind === "mute" ? L("الافتراضي 7 أيام", "Default 7 days") : L("الافتراضي بدون انتهاء", "Default: no end date")}</small>
          </label>
        </div>
        <label>
          {L("السبب (يراه العضو)", "Reason (the member sees it)")}
          <textarea dir="auto" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} minLength={10} maxLength={500} required />
        </label>
        <button className="button button-accent" type="submit" disabled={busy || !ok} aria-disabled={busy || !ok} aria-busy={busy}>
          {L("احفظ وأبلغ العضو", "Save and tell the member")}
        </button>
      </form>

      <section className="settings-form" aria-labelledby="mod-appeals-title">
        <h2 id="mod-appeals-title">
          {L("الاعتراضات", "Appeals")}
          {appeals.data ? (
            <span className="unread-badge">
              {appealList.items.length}
              {appealList.hasMore ? "+" : ""}
            </span>
          ) : null}
        </h2>
        <Loadable {...stateOf(appeals)}>
          {appealList.items.length ? (
            <>
              <ul className="moderation-list">
                {appealList.items.map((p) => (
                  <li key={p.id} className="moderation-row">
                    <div>
                      <strong dir="auto">
                        {p.member?.name} <bdi className="muted">@{p.member?.username}</bdi>
                      </strong>
                      {p.action && (
                        <small>
                          {p.action.kind === "ban" ? L("حظر من", "Banned from") : L("كتم في", "Muted in")} {moderationWhere(p.action, L, lang)} · {L("السبب", "Reason")}:{" "}
                          <bdi dir="auto">{p.action.reason}</bdi>
                        </small>
                      )}
                      <p>
                        <bdi dir="auto">{p.message}</bdi>
                      </p>
                      <small className="muted">{when(p.createdAt)}</small>
                    </div>
                    {p.action?.createdById === me?.id ? (
                      // The server refuses the actor anyway; say so instead.
                      <small className="muted">{L("أنت اتخذت هذا الإجراء، فيبت فيه مشرف آخر.", "You took this action, so another moderator decides.")}</small>
                    ) : (
                      <div className="inbox-actions">
                        <button className="button button-accent" onClick={() => decide(p, "lift")}>
                          {L("اقبل وارفع", "Accept and lift")}
                        </button>
                        <button className="button button-outline" onClick={() => decide(p, "uphold")}>
                          {L("ارفض", "Keep it")}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {loadMoreRow(appealList, L)}
            </>
          ) : (
            <p className="muted">{L("لا توجد اعتراضات تنتظر.", "No appeals are waiting.")}</p>
          )}
        </Loadable>
      </section>

      <section className="settings-form" aria-labelledby="mod-active-title">
        <h2 id="mod-active-title">{L("الإجراءات السارية", "Active actions")}</h2>
        <Loadable {...stateOf(active)}>
          {activeList.items.length ? (
            <>
              <ul className="moderation-list">
                {activeList.items.map((a) => (
                  <li key={a.id} className="moderation-row is-active">
                    <div>
                      <strong dir="auto">
                        {a.member?.name} <bdi className="muted">@{a.member?.username}</bdi>
                      </strong>
                      <small>
                        {a.kind === "ban" ? L("حظر من", "Banned from") : L("كتم في", "Muted in")} {moderationWhere(a, L, lang)} ·{" "}
                        {a.endsAt ? `${L("ينتهي", "Ends")} ${when(a.endsAt)}` : L("بدون تاريخ انتهاء", "No end date")}
                      </small>
                      <p>
                        {L("السبب", "Reason")}: <bdi dir="auto">{a.reason}</bdi>
                      </p>
                      {a.appeal?.status === "pending" && <small className="muted">{L("عليه اعتراض قيد المراجعة", "Has an appeal under review")}</small>}
                    </div>
                    <button className="button button-outline" onClick={() => lift(a)}>
                      {L("ارفع", "Lift")}
                    </button>
                  </li>
                ))}
              </ul>
              {loadMoreRow(activeList, L)}
            </>
          ) : (
            <p className="muted">{L("لا يوجد كتم أو حظر ساري.", "No active mutes or bans.")}</p>
          )}
        </Loadable>
      </section>
    </div>
  );
}
// --- Admin: in-app inbox (wires /admin/inbox, COM-ADM-04) ----------------
// Open work derived from live data: what, since when, impact, a link to the
// tab, and "Mark as seen" (hidden until the item changes). In-app only.
// eslint-disable-next-line react/prop-types -- internal component
function AdminInboxPanel({ onOpen }) {
  const [, L] = useText();
  const { lang, setToast } = useApp();
  const [refresh, setRefresh] = useState(0);
  const inbox = useData("/admin/inbox", refresh);
  const impactName = { high: L("عالٍ", "High"), medium: L("متوسط", "Medium"), low: L("منخفض", "Low") };
  const [said, setSaid] = useState("");
  const headingRef = React.useRef(null);
  async function ack(item) {
    try {
      // Send the fingerprint shown here, so work that arrived since is not
      // acked unseen.
      await api(`/admin/inbox/${encodeURIComponent(item.key)}/ack`, {
        method: "POST",
        body: JSON.stringify({ fingerprint: item.fingerprint }),
      });
      setRefresh((x) => x + 1);
      setSaid(L("تم التعليم كمقروء", "Marked as seen"));
      // The row goes away: keep keyboard focus on the section heading.
      setTimeout(() => headingRef.current?.focus(), 0);
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <section className="settings-form admin-inbox" aria-labelledby="admin-inbox-title">
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
      <h2 id="admin-inbox-title" tabIndex={-1} ref={headingRef}>
        {L("يحتاج انتباهك", "Needs your attention")}
        {inbox.data ? <span className="unread-badge">{inbox.data.unacknowledged}</span> : null}
      </h2>
      <Loadable {...stateOf(inbox)}>
        {inbox.data?.items?.length ? (
          <ul className="inbox-list">
            {inbox.data.items.map((i) => (
              <li key={i.key} className={`inbox-row impact-${i.impact}`}>
                <div>
                  <strong>
                    {lang === "ar" ? i.what.ar : i.what.en}{" "}
                    <bdi className="muted">({i.count})</bdi>
                  </strong>
                  <small>
                    {L("الأثر", "Impact")}: {impactName[i.impact]}
                    {i.since ? ` · ${L("منذ", "Since")} ${new Date(i.since).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB")}` : ""}
                  </small>
                </div>
                <div className="inbox-actions">
                  <button
                    className="button button-outline"
                    aria-label={`${L("افتح", "Open")}: ${lang === "ar" ? i.what.ar : i.what.en}`}
                    onClick={() => onOpen(i.tab)}
                  >
                    {L("افتح", "Open")}
                  </button>
                  <button
                    className="button button-outline"
                    aria-label={`${L("تمّت الرؤية", "Mark as seen")}: ${lang === "ar" ? i.what.ar : i.what.en}`}
                    onClick={() => ack(i)}
                  >
                    {L("تمّت الرؤية", "Mark as seen")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{L("لا شيء ينتظرك الآن.", "Nothing is waiting for you.")}</p>
        )}
      </Loadable>
    </section>
  );
}
// --- Admin: system status (wires /admin/status, COM-ADM-04) ---------------
// Read only. Integrations show "set" or "not set" with the env var names to
// set; the server never sends a value.
function AdminStatusPanel() {
  const [, L] = useText();
  const { lang } = useApp();
  const status = useData("/admin/status");
  const d = status.data;
  const when = (iso) => (iso ? new Date(iso).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB") : "—");
  const names = {
    email: L("البريد", "Email"),
    payments: L("الدفع بالبطاقة (MPGS)", "Card payments (MPGS)"),
    google_sign_in: L("الدخول بجوجل", "Google sign-in"),
    s3_storage: L("تخزين S3", "S3 storage"),
    staff_mfa: L("التحقق بخطوتين للطاقم", "Staff two-factor"),
    error_tracking: L("تتبّع الأخطاء", "Error tracking"),
    background_worker: L("المهام الخلفية", "Background worker"),
  };
  return (
    <div className="settings-form admin-status">
      <h2>{L("حالة النظام", "System status")}</h2>
      <Loadable {...stateOf(status)}>
        {d && (
          <>
            <h3>{L("النسخة الاحتياطية", "Database backup")}</h3>
            <p>
              {d.backup.found
                ? L(`آخر نسخة: ${when(d.backup.at)} (${d.backup.count} ملف)`, `Last backup: ${when(d.backup.at)} (${d.backup.count} files)`)
                : d.backup.folderMissing
                  ? L("لم يُعثر على مجلد النسخ الاحتياطية (اضبط MEDIA_ROOT أو BACKUP_DIR).", "Backup folder not found (set MEDIA_ROOT or BACKUP_DIR).")
                  : L("لم تُعثر على نسخة احتياطية في هذا الخادم.", "No backup found on this server.")}
            </p>
            <h3>{L("الخدمات المتصلة", "Integrations")}</h3>
            <div className="table-scroll">
              <table className="roles-table">
                <caption className="sr-only">{L("هل كل خدمة مضبوطة", "Is each integration set")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{L("الخدمة", "Integration")}</th>
                    <th scope="col">{L("الحالة", "State")}</th>
                    <th scope="col">{L("المتغيرات", "Env names")}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.integrations.map((i) => (
                    <tr key={i.key}>
                      <th scope="row">{names[i.key] || i.key}</th>
                      <td className={i.set ? "yes" : "no"}>{i.set ? L("مضبوطة", "Set") : L("غير مضبوطة", "Not set")}</td>
                      <td>
                        <bdi dir="ltr">{i.envNames.join(", ")}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3>{L("الخادم وقاعدة البيانات", "Server and database")}</h3>
            <p>
              <bdi dir="ltr">
                {d.app.env} · {d.app.gitSha ? d.app.gitSha.slice(0, 7) : "—"} · {d.database.dialect} · {d.database.lastMigration || "sync"}
              </bdi>
              {" · "}
              {L("بدأ", "Started")} {when(d.app.startedAt)}
            </p>
            {d.metrics && (
              <>
                <h3>{L("الأداء (هذا الخادم، آخر 5 دقائق)", "Performance (this server, last 5 minutes)")}</h3>
                <div className="table-scroll">
                  <table className="roles-table" data-testid="status-metrics">
                    <caption className="sr-only">{L("أرقام الطلبات وقاعدة البيانات والطوابير", "Request, database and queue numbers")}</caption>
                    <tbody>
                      {[
                        [L("الطلبات", "Requests"), d.metrics.requests.requests],
                        [L("نسبة الأخطاء (5xx)", "Error rate (5xx)"), `${(d.metrics.requests.errorRate * 100).toFixed(2)}%`],
                        [L("زمن الاستجابة p50", "Latency p50"), d.metrics.requests.p50Ms === null ? "—" : `${Math.round(d.metrics.requests.p50Ms)} ms`],
                        [L("زمن الاستجابة p95", "Latency p95"), d.metrics.requests.p95Ms === null ? "—" : `${Math.round(d.metrics.requests.p95Ms)} ms`],
                        [L("اتصالات قاعدة البيانات (مستخدمة / الحد)", "Database connections (in use / max)"), d.metrics.dbPool.max === null ? "—" : `${d.metrics.dbPool.inUse ?? "—"} / ${d.metrics.dbPool.max}`],
                        [L("المهام الخلفية المنتظرة", "Background jobs waiting"), d.metrics.queues.outbox.pending || 0],
                        [L("المهام الخلفية الفاشلة", "Background jobs failed"), (d.metrics.queues.outbox.failed || 0) + (d.metrics.queues.outbox.dead || 0)],
                        [L("بلاغات مفتوحة", "Open reports"), d.metrics.queues.reportsOpen],
                        [L("مدة التشغيل", "Uptime"), L(`${Math.floor(d.app.uptimeSeconds / 3600)} ساعة`, `${Math.floor(d.app.uptimeSeconds / 3600)} h`)],
                      ].map(([k, v]) => (
                        <tr key={k}>
                          <th scope="row">{k}</th>
                          <td>{v}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <small className="muted">{L("الأرقام في ذاكرة الخادم وتُصفَّر عند إعادة التشغيل.", "These numbers are kept in server memory and reset on restart.")}</small>
              </>
            )}
            {d.cspReports && (
              <>
                <h3>{L("مخالفات سياسة الأمان (CSP)", "CSP violations")}</h3>
                {d.cspReports.groups.length === 0 ? (
                  <p>{L("لم تصل أي تقارير منذ التشغيل.", "No reports since the server started.")}</p>
                ) : (
                  <div className="table-scroll">
                    <table className="roles-table" data-testid="status-csp">
                      <caption className="sr-only">{L("مخالفات سياسة الأمان حسب التوجيه والمصدر", "CSP violations by directive and source")}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{L("التوجيه", "Directive")}</th>
                          <th scope="col">{L("المصدر المحجوب", "Blocked source")}</th>
                          <th scope="col">{L("العدد", "Count")}</th>
                          <th scope="col">{L("آخر مرة", "Last seen")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.cspReports.groups.map((g) => (
                          <tr key={`${g.directive}|${g.blocked}`}>
                            <td>
                              <bdi dir="ltr">{g.directive}</bdi>
                            </td>
                            <td>
                              <bdi dir="ltr">{g.blocked}</bdi>
                            </td>
                            <td>{g.count}</td>
                            <td>{when(g.last)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
            <h3>{L("مفاتيح الميزات", "Feature flags")}</h3>
            <ul className="flag-list">
              {d.flags.map((f) => (
                <li key={f.key}>
                  <bdi dir="ltr">{f.key}</bdi>: {f.enabled ? L("مفعّل", "On") : L("متوقف", "Off")}
                </li>
              ))}
            </ul>
            <small className="muted">
              {L("تم الفحص", "Checked")} {when(d.checkedAt)}
            </small>
          </>
        )}
      </Loadable>
    </div>
  );
}
// --- Admin: role and permission catalogue (wires /admin/roles) ------------
// Read-only: what each role may do and how many accounts hold it. Role
// changes stay in the Users tab (super admin only for admin roles).
function AdminRolesPanel() {
  const [, L] = useText();
  const { lang } = useApp();
  const { data, loading, error, stale, updatedAt, reload } = useData("/admin/roles");
  const roles = data?.roles || [];
  const rank = Object.fromEntries(roles.map((r) => [r.key, r.rank]));
  return (
    <div className="settings-form">
      <h2>{L("الأدوار والصلاحيات", "Roles and permissions")}</h2>
      <p className="muted">
        {L(
          "للقراءة فقط. هذا ما يسمح به الخادم لكل دور.",
          "Read only. This is what the server allows each role.",
        )}
      </p>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        <div className="table-scroll">
          <table className="roles-table">
            <caption className="sr-only">{L("صلاحيات كل دور", "Permissions per role")}</caption>
            <thead>
              <tr>
                <th scope="col">{L("الصلاحية", "Permission")}</th>
                {roles.map((r) => (
                  <th scope="col" key={r.key}>
                    {lang === "ar" ? r.nameAr : r.nameEn}
                    <small className="muted"> ({r.accounts})</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data?.permissions || []).map((p) => (
                <tr key={p.key}>
                  <th scope="row">
                    {lang === "ar" ? p.ar : p.en}
                    {(p.noteEn || p.noteAr) && (
                      <small className="muted"> · {lang === "ar" ? p.noteAr : p.noteEn}</small>
                    )}
                  </th>
                  {roles.map((r) => {
                    const yes = r.rank >= rank[p.minRole];
                    return (
                      <td key={r.key} className={yes ? "yes" : "no"}>
                        {yes ? L("نعم", "Yes") : L("لا", "No")}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>{L("قواعد لكل الأدوار", "Rules for every role")}</h3>
        <ul>
          {(data?.rules || []).map((r, i) => (
            <li key={i}>{lang === "ar" ? r.ar : r.en}</li>
          ))}
        </ul>
      </Loadable>
    </div>
  );
}
// COM-ADM-08 (ADM-13, SEC-04): export centre. Super admin only; asks for
// the two-step code again and a reason. The server writes the audit row.
function AdminExportsPanel() {
  const [, L] = useText();
  const { user, setToast } = useApp();
  const [form, setForm] = useState({ kind: "members", reason: "", mfaCode: "" });
  const [busy, setBusy] = useState(false);
  if (user.role !== "super_admin")
    return <Empty icon={Shield} title={L("التصدير للمدير العام فقط", "Only a super admin can export")} />;
  const errors = {
    reason_required: L("اكتب سببًا من 10 أحرف على الأقل.", "Write a reason of at least 10 characters."),
    mfa_setup_required: L("فعّل التحقق بخطوتين أولًا من الإعدادات.", "Turn on two-step sign-in first, in Settings."),
    mfa_code_required: L("اكتب رمز التحقق بخطوتين.", "Enter your two-step code."),
    invalid_mfa_code: L("رمز التحقق غير صحيح أو مستخدم من قبل.", "The code is wrong or already used."),
    export_too_large: L("الملف أكبر من 10000 صف.", "The file would be over 10,000 rows."),
    too_many_requests: tooManyText(L),
  };
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch(API + "/admin/exports", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || "request_failed");
      }
      const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "")?.[1] || `usam-${form.kind}.csv`;
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setForm((f) => ({ ...f, mfaCode: "" }));
      setToast(L("تم التنزيل. التصدير مسجَّل في سجل التدقيق.", "Downloaded. The export is in the audit log."));
    } catch (err) {
      setToast({ kind: "error", text: errors[err.message] || L("تعذّر التصدير. حاول مرة أخرى.", "Could not export. Try again.") });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="settings-form admin-exports" onSubmit={submit}>
      <h2>{L("التصدير", "Exports")}</h2>
      <p className="muted">
        {L(
          "ملف CSV بلا بريد إلكتروني. كل تصدير يُسجَّل في سجل التدقيق مع السبب.",
          "A CSV file with no email addresses. Each export is saved in the audit log with your reason.",
        )}
      </p>
      <label>
        {L("ماذا تصدّر", "What to export")}
        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
          <option value="members">{L("الأعضاء", "Members")}</option>
          <option value="audit">{L("سجل التدقيق (آخر 90 يومًا)", "Audit log (last 90 days)")}</option>
        </select>
      </label>
      <label>
        {L("السبب (يُحفظ في سجل التدقيق)", "Reason (saved in the audit log)")}
        <textarea value={form.reason} minLength={10} maxLength={300} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
        <small className="muted">{L("10 أحرف على الأقل.", "At least 10 characters.")}</small>
      </label>
      <label>
        {L("رمز التحقق بخطوتين أو رمز استرداد", "Two-step or recovery code")}
        <input
          value={form.mfaCode}
          inputMode="text"
          autoComplete="one-time-code"
          dir="ltr"
          maxLength={32}
          onChange={(e) => setForm({ ...form, mfaCode: e.target.value })}
        />
      </label>
      <button className="button button-accent" disabled={busy} aria-disabled={busy} aria-busy={busy}>
        {L("تنزيل CSV", "Download CSV")}
      </button>
    </form>
  );
}
// COM-ADM-11 (ADM-14): edit the programs, rooms and partners text with a
// draft, a preview, publish and roll back. Text only. Every write sends the
// version this screen loaded; a 409 means someone saved first, and nothing
// is overwritten until the editor chooses to load the latest.
const HUB_SECTIONS = [
  ["programs", "البرامج", "Programs"],
  ["rooms", "الغرف", "Rooms"],
  ["partners", "الشركاء", "Partners"],
];
// [name, max length]; the form has name+"Ar" and name+"En".
const HUB_PAIRS = {
  programs: [["title", 120], ["length", 80], ["summary", 400]],
  rooms: [["title", 120], ["format", 80], ["summary", 400]],
  partners: [["title", 120], ["summary", 400]],
};
function AdminHubContentPanel() {
  const [, L] = useText();
  const { setToast, lang } = useApp();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, stale, updatedAt, reload } = useData("/admin/hub-content", refresh);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState("");
  const [base, setBase] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState([]);
  const [reasons, setReasons] = useState({});
  const [conflict, setConflict] = useState(false);
  const load = (d) => {
    const json = JSON.stringify((d.draft || d.published || { data: d.builtin }).data);
    setForm(JSON.parse(json));
    setSaved(json);
    setBase(d.latestVersion);
    setBad([]);
    setConflict(false);
  };
  useEffect(() => {
    if (data && form === null) load(data);
  }, [data, form]);
  async function loadLatest() {
    try {
      load(await api("/admin/hub-content"));
      setRefresh((x) => x + 1);
    } catch (e) {
      setToast(e.message);
    }
  }
  const dirty = form !== null && JSON.stringify(form) !== saved;
  async function send(path, body, done) {
    setBusy(true);
    setBad([]);
    try {
      await api(`/admin/hub-content/${path}`, { method: "POST", body: JSON.stringify({ ...body, baseVersion: base }) });
      setToast(done);
      setNote("");
      await loadLatest();
    } catch (e) {
      if (e.message === "stale_version") setConflict(true);
      else if (e.message === "invalid_hub_content") {
        setBad(e.body?.fields || []);
        setReasons(e.body?.reasons || {});
        // Move focus to the first marked text field once it has rendered.
        const first = (e.body?.fields || []).find((p) => /^\w+\.\d+\.\w+$/.test(p) && /(Ar|En)$/.test(p));
        if (first) {
          const [s, i, k] = first.split(".");
          setTimeout(() => document.getElementById(`hub-${s}-${i}-${k}`)?.focus(), 0);
        }
        setToast(L("راجع الحقول المحددة", "Check the marked fields"));
      } else setToast(e.message);
    } finally {
      setBusy(false);
    }
  }
  const setField = (section, i, key, v) =>
    setForm((f) => ({ ...f, [section]: f[section].map((it, j) => (j === i ? { ...it, [key]: v } : it)) }));
  const field = (section, i, name, key, max) => {
    const path = `${section}.${i}.${key}`;
    const id = `hub-${section}-${i}-${key}`;
    const ar = key.endsWith("Ar");
    const val = form[section][i][key];
    const label = { title: L("العنوان", "Title"), length: L("المدة", "Length"), format: L("الصيغة", "Format"), summary: L("الوصف", "Summary") }[name];
    const Tag = name === "summary" ? "textarea" : "input";
    return (
      <div className="hub-field" key={key}>
        <label htmlFor={id}>
          {label} ({ar ? L("بالعربية", "Arabic") : L("بالإنجليزية", "English")})
        </label>
        <Tag
          id={id}
          dir={ar ? "rtl" : "ltr"}
          lang={ar ? "ar" : "en"}
          value={val}
          rows={Tag === "textarea" ? 3 : undefined}
          aria-invalid={bad.includes(path) ? "true" : undefined}
          aria-describedby={`${id}-count`}
          // One length rule, as on the server: count code points (no native maxLength, which counts UTF-16 units).
          onChange={(e) => setField(section, i, key, Array.from(e.target.value).slice(0, max).join(""))}
        />
        <small id={`${id}-count`} className="char-count" dir="ltr">
          {Array.from(val).length}/{max}
        </small>
      </div>
    );
  };
  const when = (d) => (d ? new Date(d).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB") : "");
  const canAct = !!data?.draft && !dirty && !busy;
  return (
    <div className="settings-form hub-content-panel">
      <h2>{L("محتوى البرامج والغرف والشركاء", "Programs, rooms and partners text")}</h2>
      <p className="muted">
        {L(
          "نص فقط. المسودة لا يراها الزوار حتى تنشرها.",
          "Text only. Visitors do not see the draft until you publish it.",
        )}
      </p>
      <p className="muted" data-testid="hub-legacy-note">
        {L(
          "هذا المحرر القديم هو النص الاحتياطي. بعد ترحيل البيانات تُدار البرامج والغرف والشركاء من صفحة «البرامج والغرف والشركاء» ويُقرأ منها الموقع.",
          "This older editor now holds the fallback text. Once the data is migrated, programs, rooms and partners are managed under Programs, rooms & partners, and the site reads from there.",
        )}
      </p>
      <Loadable loading={loading || (!!data && form === null)} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {form && (
          <>
            {conflict && (
              <div className="form-error" role="alert">
                <span>
                  {L(
                    "حفظ مشرف آخر تغييرات قبلك. لم يُكتب شيء. حمّل أحدث نسخة ثم أعد تعديلاتك.",
                    "Another admin saved changes before you. Nothing was written. Load the latest version, then redo your edits.",
                  )}
                </span>{" "}
                <button type="button" className="button button-outline" onClick={loadLatest}>
                  {L("تحميل أحدث نسخة", "Load the latest")}
                </button>
              </div>
            )}
            {bad.length > 0 && (
              <div className="form-error" role="alert">
                <p>
                  {L(
                    "راجع الحقول المحددة: لا يمكن أن تكون فارغة، ولا تحتوي < أو >، وتلتزم بالحد الأقصى.",
                    "Check the marked fields: not empty, no < or >, and within the length limit.",
                  )}
                </p>
                <ul>
                  {bad.map((p) => (
                    <li key={p}>
                      <bdi dir="ltr">{p}</bdi>:{" "}
                      {{
                        empty: L("فارغ", "empty"),
                        too_long: L("أطول من الحد", "too long"),
                        forbidden_chars: L("يحتوي < أو >", "has < or >"),
                        duplicate: L("معرّف مكرر", "duplicate id"),
                        unknown: L("حقل غير مسموح", "field not allowed"),
                        count: L("العدد غير صحيح", "wrong number of items"),
                      }[reasons[p]] || L("قيمة غير صحيحة", "not valid")}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send("draft", { data: form, note }, L("تم حفظ المسودة", "Draft saved"));
              }}
            >
              {HUB_SECTIONS.map(([section, ar, en]) => (
                <fieldset className="hub-section" key={section}>
                  <legend>{L(ar, en)}</legend>
                  {form[section].map((item, i) => (
                    <div className="hub-item" key={item.id}>
                      <h3>
                        <bdi dir="ltr">{item.id}</bdi>
                      </h3>
                      {(section === "programs" || section === "rooms") && (
                        <div className="form-columns">
                          <label>
                            {L("المجتمع", "Community")}
                            <select value={item.persona} onChange={(e) => setField(section, i, "persona", e.target.value)}>
                              {personaData.map((p) => (
                                <option key={p.slug} value={p.slug}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          {section === "programs" && (
                            <label>
                              {L("الحالة", "Status")}
                              <select value={item.status} onChange={(e) => setField(section, i, "status", e.target.value)}>
                                <option value="open">{L("مفتوح", "Open")}</option>
                                <option value="upcoming">{L("قريبًا", "Upcoming")}</option>
                              </select>
                            </label>
                          )}
                        </div>
                      )}
                      {HUB_PAIRS[section].map(([name, max]) => (
                        <div className="form-columns" key={name}>
                          {field(section, i, name, `${name}Ar`, max)}
                          {field(section, i, name, `${name}En`, max)}
                        </div>
                      ))}
                    </div>
                  ))}
                </fieldset>
              ))}
              <label>
                {L("ملاحظة (تظهر في السجل)", "Note (kept in the history)")}
                <input maxLength="200" value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="hub-actions">
                <button className="button button-outline" disabled={!dirty || busy} aria-busy={busy}>
                  {L("حفظ المسودة", "Save draft")}
                </button>
                {canAct ? (
                  <a className="button button-outline" href="/admin/content-preview/programs" target="_blank" rel="noopener">
                    {L("معاينة (تفتح في تبويب جديد)", "Preview (opens in a new tab)")}
                  </a>
                ) : (
                  <button type="button" className="button button-outline" disabled>
                    {L("معاينة", "Preview")}
                  </button>
                )}
                <button type="button" className="button button-accent" disabled={!canAct} onClick={() => send("publish", { note }, L("تم النشر", "Published"))}>
                  {L("نشر", "Publish")}
                </button>
              </div>
              {!canAct && (
                <small className="muted" role="note">
                  {dirty
                    ? L("احفظ المسودة أولًا لتتمكن من المعاينة والنشر.", "Save the draft first to preview or publish it.")
                    : !data?.draft && L("لا توجد مسودة. عدّل أي نص ثم احفظ.", "There is no draft. Edit any text, then save.")}
                </small>
              )}
            </form>
            <h3>{L("النسخ", "Versions")}</h3>
            <ul className="hub-versions">
              {(data?.items || []).map((v) => (
                <li className="admin-row" key={v.id}>
                  <div>
                    <strong>
                      {L("النسخة", "Version")} <bdi dir="ltr">{v.version}</bdi>
                    </strong>{" "}
                    <span className={`status-pill ${v.status === "published" ? "active" : ""}`}>
                      {{ draft: L("مسودة", "Draft"), published: L("منشورة", "Published"), archived: L("مؤرشفة", "Archived") }[v.status]}
                    </span>
                    <p>
                      <small>
                        {v.status === "published" ? v.publishedByName || "—" : v.createdByName || "—"} · {when(v.status === "published" ? v.publishedAt : v.updatedAt)}
                      </small>
                    </p>
                    {v.note && (
                      <p dir="auto">
                        <small>{v.note}</small>
                      </p>
                    )}
                  </div>
                  {v.status === "archived" && (
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={busy || dirty}
                      title={dirty ? L("احفظ المسودة أولًا", "Save the draft first") : undefined}
                      aria-label={L(`استرجاع النسخة ${v.version}`, `Roll back to version ${v.version}`)}
                      onClick={() => send("rollback", { versionId: v.id, note }, L("تم الاسترجاع", "Rolled back"))}
                    >
                      {L("استرجاع", "Roll back")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {dirty && (data?.items || []).some((v) => v.status === "archived") && (
              <p className="muted" role="note" data-testid="rollback-why">
                {L("الاسترجاع معطّل لأن لديك تغييرات غير محفوظة. احفظ المسودة أولًا.", "Roll back is off because you have unsaved changes. Save the draft first.")}
              </p>
            )}
            {!data?.items?.length && <p className="muted">{L("لا توجد نسخ منشورة بعد. الصفحات تعرض النص الأصلي.", "Nothing is published yet. The pages show the original text.")}</p>}
          </>
        )}
      </Loadable>
    </div>
  );
}
// COM-ADM-10 (ADM-10): community health baseline. No target: first numbers.
function AdminHealthPanel() {
  const [, L] = useText();
  const { lang } = useApp();
  const { data, loading, error, stale, updatedAt, reload } = useData("/admin/health");
  const pct = (v) => (v === null ? "—" : `${v}%`);
  const num = (v) => (v === null ? "—" : v);
  return (
    <div className="settings-form analytics-panel health-panel">
      <h2>{L("صحة المجتمع", "Community health")}</h2>
      <p className="muted" role="note">
        {L("خط أساس فقط: لا يوجد هدف محدد.", "Baseline only: no target is set.")}{" "}
        {L("التواريخ بتوقيت UTC.", "Dates are in UTC.")}
      </p>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data && (
          <>
            <div className="stat-grid">
              {[
                ["weeklyActive", num(data.weeklyActive), L("أعضاء نشطون أسبوعيًا", "Weekly active members"), Users],
                ["week4Return", pct(data.week4Return.ratePct), L("العودة في الأسبوع الرابع", "Week-4 return"), UserRound],
                ["reportsPer100Posts", num(data.reportsPer100Posts.value), L("بلاغات لكل 100 منشور", "Reports per 100 posts"), Shield],
              ].map(([key, v, label, Icon]) => {
                const def = data.definitions?.[key];
                return (
                  <div className="stat-card" key={key}>
                    <Icon size={20} />
                    <strong><Num value={v} /></strong>
                    <span>{label}</span>
                    {key === "week4Return" && (
                      <small className="muted">
                        {data.week4Return.returned} / {data.week4Return.cohortSize}
                      </small>
                    )}
                    {key === "week4Return" && data.week4Return.smallCohort && (
                      <small className="muted health-small-cohort">
                        {L(
                          "مجموعة صغيرة: أقل من 20 عضوًا انضموا ذلك الأسبوع، فقد تتغير النسبة كثيرًا.",
                          "Small group: fewer than 20 members joined that week, so this share can change a lot.",
                        )}
                      </small>
                    )}
                    {key === "reportsPer100Posts" && (
                      <small className="muted">
                        {data.reportsPer100Posts.reports} / {data.reportsPer100Posts.posts}
                      </small>
                    )}
                    {def && (
                      <details className="kpi-def">
                        <summary>{L("ما هذا الرقم؟", "What is this?")}</summary>
                        <p>{lang === "ar" ? def.ar : def.en}</p>
                        <small>
                          {L("الفترة", "Period")}: <bdi dir="ltr">{def.period}</bdi> · {L("المصدر", "Source")}: <bdi dir="ltr">{def.source}</bdi>
                        </small>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
            <details className="chart-table">
              <summary>{L("عرض الجدول الأسبوعي", "Show weekly table")}</summary>
              <div className="table-scroll">
                <table>
                  <caption className="sr-only">{L("أعضاء نشطون لكل أسبوع", "Active members per week")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{L("الأسبوع (UTC)", "Week (UTC)")}</th>
                      <th scope="col">{L("أعضاء نشطون", "Active members")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.weeklyActiveByWeek.map((w) => (
                      <tr key={w.from}>
                        <td>
                          <bdi dir="ltr">
                            {w.from} – {w.to}
                          </bdi>
                        </td>
                        <td>{w.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </Loadable>
    </div>
  );
}
// Admin sections in labelled groups, in the language L/t give (the tab bar and
// the Cmd+K palette both read this list, COM-ADM-09).
function adminNavGroups(L, t) {
  return [
    [L("نظرة عامة", "Overview"), [["overview", L("نظرة عامة", "Overview")], ["analytics", L("التحليلات", "Analytics")], ["health", L("صحة المجتمع", "Community health")]]],
    [
      L("الأشخاص", "People"),
      [["users", L("المستخدمون", "Users")], ["mentors", t.mentors], ["organizations", t.organizations], ["contact", L("التواصل", "Contact")]],
    ],
    [
      L("المجتمعات", "Communities"),
      [
        ["communities", L("المجتمعات", "Communities")],
        ["content", L("المجموعات والغرف", "Groups & rooms")],
        ["challenges", L("التحديات", "Challenges")],
        ["events", t.events],
        ["checkin", L("تسجيل الحضور", "Check-in")],
        ["workflows", L("مسارات التشغيل", "Workflows")],
      ],
    ],
    [
      L("المحتوى والإشراف", "Content & moderation"),
      [
        ["contentqueue", L("قائمة المحتوى", "Content queue")],
        ["reports", L("البلاغات", "Reports")],
        ["moderation", L("الكتم والحظر", "Moderation")],
        ["contentrules", L("قواعد المحتوى", "Content rules")],
        ["hubcontent", L("محتوى الصفحات", "Page content")],
      ],
    ],
    [
      L("الفوترة", "Billing"),
      [
        ["subscriptions", L("الاشتراكات", "Subscriptions")],
        ["payments", L("المدفوعات", "Payments")],
        ["approvals", L("الموافقات", "Approvals")],
        ["plans", L("الخطط", "Plans")],
        ["coupons", L("أكواد الخصم", "Promo codes")],
        ["revenue", L("الإيرادات", "Revenue")],
        ["gateway", L("بوابة الدفع", "Payment gateway")],
      ],
    ],
    [
      L("النمو والمحتوى", "Growth & CMS"),
      [["offers", t.offers], ["perks", L("مزايا الأعضاء", "Member perks")], ["cms", L("المحتوى", "CMS")], ["entities", L("البرامج والغرف والشركاء", "Programs, rooms & partners")], ["flags", L("الميزات", "Feature flags")], ["referrals", L("الدعوات", "Referrals")], ["digest", L("الملخص الأسبوعي", "Weekly digest")], ["broadcasts", L("الرسائل الجماعية", "Broadcasts")]],
    ],
    [
      L("الأمان والتشغيل", "Security & ops"),
      [
        ["jobs", L("المهام الخلفية", "Background jobs")],
        ["status", L("حالة النظام", "System status")],
        ["roles", L("الأدوار", "Roles")],
        ["audit", L("سجل التدقيق", "Audit log")],
        ["exports", L("التصدير", "Exports")],
        ["backups", L("النسخ الاحتياطية", "Backups")],
        ["logs", L("سجل الأخطاء", "Error log")],
        ["eventsummary", L("أحداث المنتج", "Product events")],
        ["incidents", L("حوادث صفحة الحالة", "Status incidents")],
      ],
    ],
    [L("الإعدادات", "Settings"), [["settings", L("إعدادات الموقع", "Site settings")]]],
  ];
}
// Only the tabs this role may open (same rule as the route guard, access.js;
// used by the sidebar and the palette).
function visibleAdminGroups(groups, user) {
  return groups.map(([label, tabs]) => [label, tabs.filter(([k]) => canAccess(user.role, k))]).filter(([, tabs]) => tabs.length);
}
// COM-ADM-09 (ADM-09): Cmd+K / Ctrl+K jump to an admin tab. Mounted only in
// Admin, so Ctrl+K elsewhere still opens search. Names match in Arabic and
// English whatever the page language; plain substring match, no library.
function AdminPalette({ user, setTab }) {
  const [, L] = useText();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const boxRef = React.useRef(null);
  const firstRef = React.useRef(null);
  const btnRef = React.useRef(null);
  const wasOpen = React.useRef(false);
  const openRef = React.useRef(false);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  const close = React.useCallback(() => {
    setOpen(false);
    setQ("");
    setActive(0);
  }, []);
  // Both language lists only change with the signed-in user, so build them once.
  const base = React.useMemo(() => {
    const flat = (g) => visibleAdminGroups(g, user).flatMap(([label, tabs]) => tabs.map(([key, name]) => ({ key, name, group: label })));
    const arItems = flat(adminNavGroups((a) => a, labels.ar));
    const enItems = flat(adminNavGroups((a, b) => b, labels.en));
    return arItems.map((x, i) => ({ key: x.key, ar: x.name, arNorm: normalizeAr(x.name), en: enItems[i].name.toLowerCase(), enName: enItems[i].name, groupAr: x.group, groupEn: enItems[i].group }));
  }, [user]);
  const items = base.map((x) => ({ ...x, name: L(x.ar, x.enName), group: L(x.groupAr, x.groupEn) }));
  const needle = normalizeAr(q.trim());
  const shown = needle ? items.filter((x) => x.arNorm.includes(needle) || x.en.includes(needle) || x.key.includes(needle)) : items;
  const current = shown[Math.min(active, shown.length - 1)];
  const go = (item) => {
    close();
    if (item) setTab(item.key);
  };
  useEffect(() => {
    function onKey(e) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== "k" && e.code !== "KeyK") return;
      // Another modal (reason dialog) is open: leave the key alone.
      if (!boxRef.current && document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      // Runs before the app-wide Ctrl+K (open search) listener; stop it here.
      e.stopPropagation();
      // No setState inside an updater: read the current state from a ref.
      if (openRef.current) close();
      else setOpen(true);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);
  useEffect(() => {
    // After closing, focus is back on the element that had it; if that was
    // nothing (the page body), put it on the header button.
    if (wasOpen.current && !open && (!document.activeElement || document.activeElement === document.body)) btnRef.current?.focus();
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById("admin-palette-opt-active")?.scrollIntoView?.({ block: "nearest" });
  }, [open, active, q]);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
  const onInputKey = (e) => {
    const n = shown.length;
    if (e.key === "ArrowDown" && n) {
      e.preventDefault();
      setActive((Math.min(active, n - 1) + 1) % n);
    } else if (e.key === "ArrowUp" && n) {
      e.preventDefault();
      setActive((Math.min(active, n - 1) - 1 + n) % n);
    } else if (e.key === "Enter") {
      // Enter that confirms an IME composition must not pick an item.
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      go(current);
    }
  };
  return (
    <>
      <button
        type="button"
        ref={btnRef}
        className="button button-outline admin-palette-btn"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={() => setOpen(true)}
      >
        <Search size={16} aria-hidden="true" />
        {L("انتقال سريع", "Quick jump")}
        <kbd aria-hidden="true">{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      {open && (
        <div className="admin-palette">
          <div className="admin-palette-scrim" data-dialog-keep onClick={close} aria-hidden="true" />
          <Dialog className="admin-palette-box" aria-label={L("انتقال سريع في الإدارة", "Admin quick jump")} boxRef={boxRef} initialFocusRef={firstRef} onClose={close}>
            <input
              ref={firstRef}
              type="text"
              role="combobox"
              aria-label={L("اكتب اسم القسم", "Type a section name")}
              aria-expanded={shown.length > 0}
              aria-controls={shown.length ? "admin-palette-list" : undefined}
              aria-activedescendant={current ? "admin-palette-opt-active" : undefined}
              aria-autocomplete="list"
              autoComplete="off"
              spellCheck={false}
              dir="auto"
              value={q}
              placeholder={L("اكتب اسم القسم…", "Type a section name…")}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={onInputKey}
            />
            {shown.length > 0 ? (
              <ul role="listbox" id="admin-palette-list" aria-label={L("الأقسام المطابقة", "Matching sections")}>
                {shown.map((x) => {
                  const on = x === current;
                  return (
                    <li
                      role="option"
                      key={x.key}
                      id={on ? "admin-palette-opt-active" : undefined}
                      aria-selected={on}
                      className={on ? "active" : ""}
                      onMouseMove={() => setActive(shown.indexOf(x))}
                      onClick={() => go(x)}
                    >
                      <span>{x.name}</span>
                      <small>{x.group}</small>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted" role="status">
                {L("لا يوجد قسم بهذا الاسم", "No section matches")}
              </p>
            )}
            <p className="admin-palette-hint muted">{L("الأسهم للتنقل، Enter للفتح، Esc للإغلاق", "Arrows move, Enter opens, Esc closes")}</p>
          </Dialog>
        </div>
      )}
    </>
  );
}
// --- Admin: reports queue with bulk actions and saved replies (item 9) -------
// Bulk only resolves or dismisses (max 25 per call). Hiding content and
// suspending stay one by one. Held new-member posts need the publish decision
// on their own, so they have no checkbox.
const REPORT_BATCH_MAX = 25;
function reportErrorText(L, code) {
  return (
    {
      not_found: L("لم يعد البلاغ موجودًا", "Report no longer exists"),
      already_closed: L("أُغلق البلاغ من قبل", "Already closed"),
      needs_individual_review: L("يحتاج قرارًا منفردًا", "Needs its own decision"),
      forbidden: L("غير مسموح", "Not allowed"),
      failed: L("تعذّر الحفظ", "Could not save"),
    }[code] || code
  );
}
// A hook (like useConfirmDialog) that returns the queue's element; it only
// loads the saved replies while the Reports tab is open.
function useReportsQueue(state, list, refresh, bump, enabled) {
  const [, L] = useText();
  const { setToast } = useApp();
  const [selected, setSelected] = useState(() => new Set());
  const [dlg, setDlg] = useState(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState(null);
  const [draft, setDraft] = useState({ title: "", body: "" });
  const saved = useData("/admin/saved-replies", refresh, enabled);
  const replies = saved.data?.items || [];
  const eligible = list.items.filter((r) => r.reason !== "new_member_review");
  const ids = eligible.filter((r) => selected.has(r.id)).map((r) => r.id);
  const allOn = eligible.length > 0 && ids.length === Math.min(eligible.length, REPORT_BATCH_MAX);
  const cancelRef = React.useRef(null);
  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else if (n.size < REPORT_BATCH_MAX) n.add(id);
      return n;
    });
  const openDecision = (status, target, publish = false) => {
    setReply("");
    setBusy(false);
    setDlg({ status, ids: target, publish });
  };
  async function submit(e) {
    e.preventDefault();
    if (busy || !dlg) return;
    setBusy(true);
    try {
      const bulk = dlg.ids.length > 1 || dlg.bulk;
      if (!bulk) {
        await api(`/admin/reports/${dlg.ids[0]}`, {
          method: "PATCH",
          body: JSON.stringify({ status: dlg.status, reply, ...(dlg.publish ? { publish: true } : {}) }),
        });
        setToast(L("تم حفظ القرار", "Decision saved"));
      } else {
        const r = await api("/admin/reports/batch", {
          method: "POST",
          body: JSON.stringify({ ids: dlg.ids, status: dlg.status, reply }),
        });
        setOutcome(r);
        setToast(L(`تم: ${r.okCount}، تعذّر: ${r.failedCount}`, `Done: ${r.okCount}, failed: ${r.failedCount}`));
      }
      setSelected(new Set());
      setDlg(null);
      bump();
    } catch (err) {
      setToast(err.message);
      setBusy(false);
    }
  }
  async function addReply(e) {
    e.preventDefault();
    try {
      await api("/admin/saved-replies", { method: "POST", body: JSON.stringify(draft) });
      setDraft({ title: "", body: "" });
      bump();
    } catch (err) {
      setToast(err.message);
    }
  }
  async function removeReply(id) {
    try {
      await api(`/admin/saved-replies/${id}`, { method: "DELETE" });
      bump();
    } catch (err) {
      setToast(err.message);
    }
  }
  const verb = dlg?.status === "dismissed" ? L("رفض", "Dismiss") : L("إغلاق", "Resolve");
  return (
    <>
      {dlg && (
        <Dialog className="perk-apply-panel" role="alertdialog" aria-labelledby="report-dialog-title" initialFocusRef={cancelRef} onClose={() => setDlg(null)}>
          <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={() => setDlg(null)} />
          <form onSubmit={submit}>
            <h2 id="report-dialog-title">
              {dlg.bulk || dlg.ids.length > 1
                ? L(`${verb} ${dlg.ids.length} بلاغات؟`, `${verb} ${dlg.ids.length} reports?`)
                : L(`${verb} هذا البلاغ؟`, `${verb} this report?`)}
            </h2>
            {(dlg.bulk || dlg.ids.length > 1) && (
              <p dir="auto">
                {L("يُسجَّل كل بلاغ في سجل المراجعة على حدة.", "Each report gets its own audit entry.")}
              </p>
            )}
            <label>
              {L("رد جاهز (اختياري)", "Saved reply (optional)")}
              <select
                value=""
                onChange={(e) => {
                  const s = replies.find((x) => x.id === e.target.value);
                  if (s) setReply(s.body);
                }}
              >
                <option value="">{L("اختر ردًا…", "Pick a reply…")}</option>
                {replies.map((s) => (
                  <option key={s.id} value={s.id}>{s.title}</option>
                ))}
              </select>
            </label>
            <label>
              {L("رسالة للمُبلِّغ (اختياري)", "Message to the reporter (optional)")}
              <textarea dir="auto" maxLength={240} value={reply} onChange={(e) => setReply(e.target.value)} />
            </label>
            <div>
              <button type="submit" disabled={busy}>{L("تأكيد", "Confirm")}</button>{" "}
              <button type="button" ref={cancelRef} onClick={() => setDlg(null)}>{L("إلغاء", "Cancel")}</button>
            </div>
          </form>
        </Dialog>
      )}
      <Loadable {...state}>
        {list.items.length ? (
          <>
            <div className="admin-row" role="group" aria-label={L("إجراءات جماعية", "Bulk actions")}>
              <div>
                <label>
                  <input
                    type="checkbox"
                    checked={allOn}
                    onChange={() =>
                      setSelected(allOn ? new Set() : new Set(eligible.slice(0, REPORT_BATCH_MAX).map((r) => r.id)))
                    }
                  />{" "}
                  {L("تحديد الكل", "Select all")}
                </label>
                <small role="status" aria-live="polite">
                  {L(`المحدد: ${ids.length} (الحد ${REPORT_BATCH_MAX})`, `Selected: ${ids.length} (max ${REPORT_BATCH_MAX})`)}
                </small>
              </div>
              <div>
                <button disabled={!ids.length} onClick={() => setDlg({ status: "resolved", ids, bulk: true })}>
                  {L("إغلاق المحدد", "Resolve selected")}
                </button>
                <button disabled={!ids.length} onClick={() => setDlg({ status: "dismissed", ids, bulk: true })}>
                  {L("رفض المحدد", "Dismiss selected")}
                </button>
              </div>
            </div>
            {outcome && outcome.failedCount > 0 && (
              <div role="status">
                <strong>{L(`تعذّر ${outcome.failedCount} من ${outcome.results.length}`, `${outcome.failedCount} of ${outcome.results.length} failed`)}</strong>
                <ul>
                  {outcome.results.filter((x) => !x.ok).map((x) => (
                    <li key={x.id}>{reportErrorText(L, x.error)}</li>
                  ))}
                </ul>
              </div>
            )}
            {list.items.map((r) => (
              <div className="admin-row" key={r.id}>
                <div>
                  {r.reason !== "new_member_review" && (
                    <input
                      type="checkbox"
                      checked={selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                      aria-label={L("تحديد البلاغ", "Select report")}
                    />
                  )}{" "}
                  <strong>
                    {r.reason === "new_member_review" ? L("منشور عضو جديد ينتظر المراجعة", "New member's post waiting for review") : r.reason}
                  </strong>
                  <small>{dateTime(r.createdAt, L)}</small>
                  {r.postBody && (
                    <p className="admin-held-post" dir="auto">
                      {r.postBody}
                    </p>
                  )}
                </div>
                <div>
                  {r.reason === "new_member_review" && (
                    <button onClick={() => openDecision("resolved", [r.id], true)}>{L("انشر", "Publish")}</button>
                  )}
                  <button onClick={() => openDecision("resolved", [r.id])}>{L("إغلاق", "Resolve")}</button>
                  <button onClick={() => openDecision("dismissed", [r.id])}>{L("رفض البلاغ", "Dismiss")}</button>
                </div>
              </div>
            ))}
            {loadMoreRow(list, L)}
          </>
        ) : (
          <Empty icon={Flag} title={L("لا توجد بلاغات مفتوحة", "No open reports")} />
        )}
      </Loadable>
      <section aria-labelledby="saved-replies-title">
        <h3 id="saved-replies-title">{L("الردود الجاهزة", "Saved replies")}</h3>
        {replies.map((s) => (
          <div className="admin-row" key={s.id}>
            <div>
              <strong dir="auto">{s.title}</strong>
              <small dir="auto">{s.body}</small>
            </div>
            <div>
              <button onClick={() => removeReply(s.id)}>{L("حذف", "Delete")}</button>
            </div>
          </div>
        ))}
        <form onSubmit={addReply}>
          <label>
            {L("العنوان", "Title")}
            <input dir="auto" maxLength={80} minLength={2} required value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label>
            {L("النص", "Text")}
            <textarea dir="auto" maxLength={240} minLength={2} required value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </label>
          <button type="submit">{L("إضافة رد جاهز", "Add saved reply")}</button>
        </form>
      </section>
    </>
  );
}
// The body of one admin section. The admin shell (src/admin/) owns the routes,
// sidebar, heading and role guard, and renders this for the open section.
// eslint-disable-next-line react/prop-types
function AdminTabContent({ tab, setTab }) {
  const [t, L] = useText();
  const { user, setToast } = useApp();
  const [refresh, setRefresh] = useState(0),
    [dialog, openDialog] = useReasonDialog(L),
    [selectedChallenge, setSelectedChallenge] = useState(null),
    [form, setForm] = useState({
      title: "",
      description: "",
      community: "launchpad",
      startsAt: "",
      venue: "",
      capacity: 30,
      quantity: 50,
      terms: "",
      code: "",
    });
  const overview = useData("/admin/overview", refresh),
    reports = useData("/admin/reports", refresh),
    orgs = useData("/admin/organizations", refresh),
    mentorsPending = useData("/admin/mentors", refresh),
    challengeList = useData("/challenges", refresh),
    contacts = useData("/admin/contact", refresh),
    reportList = useMorePages("/admin/reports", reports.data, refresh),
    contactList = useMorePages("/admin/contact", contacts.data, refresh),
    subscriptions = useData("/admin/subscriptions", refresh),
    subscriptionList = useMorePages("/admin/subscriptions", subscriptions.data, refresh);
  const reportsQueue = useReportsQueue(stateOf(reports), reportList, refresh, () => setRefresh((x) => x + 1), tab === "reports");
  const isAdminRole = ["admin", "super_admin"].includes(user.role);
  if (!isAdminRole && user.role !== "moderator")
    return (
      <Empty
        icon={Shield}
        title={L("ليس لديك صلاحية الدخول", "You do not have access")}
      />
    );
  async function act(endpoint, status, extra = {}) {
    try {
      await api(endpoint, {
        method: "PATCH",
        body: JSON.stringify({ status, ...extra }),
      });
      setRefresh((x) => x + 1);
      setToast(L("تم حفظ القرار", "Decision saved"));
    } catch (e) {
      setToast(e.message);
    }
  }
  async function create(e, kind) {
    e.preventDefault();
    try {
      // datetime-local has no zone; convert in the browser so the server
      // stores the instant the admin meant (servers run in UTC).
      const toIso = (v) => (v ? new Date(v).toISOString() : v);
      const payload = {
        ...form,
        startsAt: toIso(form.startsAt),
        deadline: toIso(form.deadline),
        ...(kind === "events"
          ? {
              priceType: form.priceType === "paid" ? "paid" : "free",
              priceEgp: form.priceType === "paid" ? Number(form.priceEgp) : undefined,
              capacity: Number(form.capacity),
            }
          : {}),
      };
      await api(`/admin/${kind}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setRefresh((x) => x + 1);
      setForm({ ...form, title: "", description: "" });
      setToast(L("تم النشر", "Published"));
    } catch (e) {
      setToast(e.message);
    }
  }
  async function activateSubscription(id, reason) {
    try {
      await api(`/admin/subscriptions/${id}/activate`, {
        method: "PATCH",
        body: JSON.stringify({ confirmed: true, reason }),
      });
      setRefresh((x) => x + 1);
      setToast(
        L(
          "أُرسل الطلب. يحتاج موافقة مشرف أعلى آخر في تبويب الموافقات",
          "Request sent. A different super admin must approve it in the Approvals tab",
        ),
      );
      return true;
    } catch (e) {
      setToast(approvalErrorText(L, e.message));
      return false;
    }
  }
  return (
    <>
      {dialog}
      <>
      {tab === "health" && isAdminRole && <AdminHealthPanel />}
      {tab === "overview" && isAdminRole && <AdminInboxPanel onOpen={setTab} />}
      {tab === "status" && <AdminStatusPanel />}
      {tab === "exports" && <AdminExportsPanel />}
      {tab === "moderation" && <AdminModerationPanel />}
      {tab === "overview" && (
        <Loadable {...stateOf(overview)}>
          <div className="stat-grid">
            {[
              ["members", t.members, Users],
              ["posts", t.feed, MessageCircle],
              ["events", t.events, CalendarDays],
              ["openReports", L("بلاغات مفتوحة", "Open reports"), Flag],
              [
                "pendingOrganizations",
                L("مؤسسات للمراجعة", "Pending organizations"),
                Building2,
              ],
              ["openContacts", L("طلبات تواصل", "Contact requests"), Mail],
              [
                "pendingSubscriptions",
                L("اشتراكات بانتظار الدفع", "Pending subscriptions"),
                CreditCard,
              ],
              [
                "pendingGroupRequests",
                L("طلبات مجموعات", "Group requests"),
                Users,
              ],
              [
                "pendingRoomApplications",
                L("طلبات غرف", "Room applications"),
                Layers,
              ],
              [
                "pendingPartnerships",
                L("طلبات شراكات", "Partnership requests"),
                Handshake,
              ],
              [
                "pendingPerkApplications",
                L("طلبات مزايا", "Perk applications"),
                Gift,
              ],
            ].map(([key, label, Icon]) => (
              <div className="stat-card" key={key}>
                <Icon size={22} />
                {/* A missing number shows a dash, never a made-up 0. */}
                <strong>{typeof overview.data?.[key] === "number" ? overview.data[key] : "—"}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </Loadable>
      )}
      {tab === "workflows" && (
        <AdminWorkflowPanel refresh={refresh} setRefresh={setRefresh} />
      )}
      {tab === "perks" && (
        <>
          <AdminPerksPanel refresh={refresh} setRefresh={setRefresh} />
          <AdminPerkCatalog refresh={refresh} setRefresh={setRefresh} />
        </>
      )}
      {tab === "checkin" && <AdminCheckInPanel />}
      {tab === "hubcontent" && isAdminRole && <AdminHubContentPanel />}
      {tab === "content" && (
        <AdminContentPanel refresh={refresh} setRefresh={setRefresh} />
      )}
      {tab === "plans" && (
        <AdminPlansPanel refresh={refresh} setRefresh={setRefresh} />
      )}
      {tab === "payments" && <AdminPaymentsPanel />}
      {tab === "approvals" && <AdminApprovalsPanel />}
      {tab === "coupons" && <AdminCouponsPanel />}
      {tab === "analytics" && <AdminAnalyticsPanel />}
      {tab === "users" && <AdminUsersPanel currentUser={user} />}
      {tab === "flags" && (
        <AdminFlagsPanel refresh={refresh} setRefresh={setRefresh} />
      )}
      {tab === "cms" && (
        <AdminCmsPanel refresh={refresh} setRefresh={setRefresh} />
      )}
      {tab === "jobs" && <AdminJobsPanel />}
      {tab === "roles" && <AdminRolesPanel />}
      {tab === "audit" && <AdminAuditPanel />}
      {tab === "subscriptions" && (
        <Loadable {...stateOf(subscriptions)}>
          {subscriptionList.items.length ? (
            <>
            {subscriptionList.items.map((item) => (
              <div className="admin-row" key={item.id}>
                <div>
                  <strong>
                    {item.user?.name} · {item.plan?.nameEn}
                  </strong>
                  <p>
                    {formatEgp(item.amountEgp, "en")} · {item.billingCycle}
                  </p>
                  <small>
                    {item.user?.email} ·{" "}
                    {dateTime(item.createdAt, L)}
                  </small>
                </div>
                <button onClick={() =>
                  openDialog({
                    title: L("طلب تفعيل يدوي", "Request manual activation"),
                    reasonLabel: L("سبب التفعيل اليدوي", "Reason for manual activation"),
                    submitLabel: L("إرسال الطلب", "Send request"),
                    onSubmit: (reason) => activateSubscription(item.id, reason),
                  })
                }>
                  {L("طلب تفعيل (بعد تأكيد الدفع)", "Request activation (payment confirmed)")}
                </button>
              </div>
            ))}
            {loadMoreRow(subscriptionList, L)}
            </>
          ) : (
            <Empty
              icon={CreditCard}
              title={L("لا توجد اشتراكات معلقة", "No pending subscriptions")}
            />
          )}
        </Loadable>
      )}
      {tab === "mentors" && (
        <Loadable {...stateOf(mentorsPending)}>
          {mentorsPending.data?.items?.length ? (
            mentorsPending.data.items.map((m) => (
              <div className="admin-row" key={m.id}>
                <div>
                  <strong dir="auto">{m.User?.name}</strong>
                  <p dir="auto">{m.pendingExpertise || m.expertise}</p>
                  {m.pendingExpertise && <small dir="auto">{L("تعديل. المنشور الآن:", "Edit. Public now:")} {m.expertise}</small>}
                </div>
                <button
                  onClick={async () => {
                    await api(`/admin/mentors/${m.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ published: true }),
                    });
                    setRefresh((x) => x + 1);
                  }}
                >
                  {L("اعتماد", "Approve")}
                </button>
              </div>
            ))
          ) : (
            <Empty
              icon={Lightbulb}
              title={L("لا توجد طلبات إرشاد", "No mentor profiles to review")}
            />
          )}
        </Loadable>
      )}
      {tab === "reports" && (
        reportsQueue
      )}
      {tab === "contact" && (
        <Loadable {...stateOf(contacts)}>
          {contactList.items.length ? (
            <>
            {contactList.items.map((c) => (
              <div className="admin-row" key={c.id}>
                <div>
                  <strong>
                    {c.name} · {c.topic}
                  </strong>
                  <p dir="auto">{c.message}</p>
                  <small>
                    {c.email} · {dateTime(c.createdAt, L)}
                  </small>
                </div>
                <button onClick={() => act(`/admin/contact/${c.id}`, "closed")}>
                  {L("إغلاق الطلب", "Close request")}
                </button>
              </div>
            ))}
            {loadMoreRow(contactList, L)}
            </>
          ) : (
            <Empty
              icon={Mail}
              title={L(
                "لا توجد طلبات تواصل مفتوحة",
                "No open contact requests",
              )}
            />
          )}
        </Loadable>
      )}
      {tab === "organizations" && (
        <Loadable {...stateOf(orgs)}>
          {orgs.data?.items?.length ? (
            orgs.data.items.map((o) => (
              <div className="admin-row" key={o.id}>
                <div>
                  <strong>{o.name}</strong>
                  <p>{o.description}</p>
                </div>
                <div>
                  <button
                    onClick={() =>
                      act(`/admin/organizations/${o.id}`, "approved")
                    }
                  >
                    {L("قبول", "Approve")}
                  </button>
                  <button
                    onClick={() =>
                      act(`/admin/organizations/${o.id}`, "rejected")
                    }
                  >
                    {L("رفض", "Reject")}
                  </button>
                </div>
              </div>
            ))
          ) : (
            <Empty
              icon={Building2}
              title={L("لا توجد طلبات معلقة", "No pending requests")}
            />
          )}
        </Loadable>
      )}
      {tab === "events" && <AdminEventsList refresh={refresh} setRefresh={setRefresh} />}
      {["events", "offers", "challenges"].includes(tab) && (
        <form
          className="settings-form admin-form"
          onSubmit={(e) => create(e, tab)}
        >
          <h2>
            {tab === "events"
              ? L("انشر فعالية", "Publish an event")
              : tab === "challenges"
                ? L("انشر تحديًا", "Publish a challenge")
                : L("انشر ميزة", "Publish a perk")}
          </h2>
          <label>
            {L("العنوان", "Title")}
            <input
              required
              minLength="3"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </label>
          <label>
            {L("الوصف", "Description")}
            <textarea
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
            />
          </label>
          {tab === "challenges" ? (
            <>
              <label>
                {t.communities}
                <select
                  value={form.community}
                  onChange={(e) =>
                    setForm({ ...form, community: e.target.value })
                  }
                >
                  {personaData.map((p) => (
                    <option value={p.slug} key={p.slug}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {L("الموعد النهائي", "Deadline")}
                <input
                  required
                  type="datetime-local"
                  value={form.deadline || ""}
                  onChange={(e) =>
                    setForm({ ...form, deadline: e.target.value })
                  }
                />
              </label>
            </>
          ) : tab === "events" ? (
            <>
              <label>
                {t.communities}
                <select
                  value={form.community}
                  onChange={(e) =>
                    setForm({ ...form, community: e.target.value })
                  }
                >
                  {personaData.map((p) => (
                    <option value={p.slug} key={p.slug}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {L("الموعد", "Starts at")}
                <input
                  required
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(e) =>
                    setForm({ ...form, startsAt: e.target.value })
                  }
                />
              </label>
              <label>
                {L("المكان", "Venue")}
                <input
                  value={form.venue}
                  onChange={(e) => setForm({ ...form, venue: e.target.value })}
                />
              </label>
              <label>
                {L("السعة", "Capacity")}
                <input
                  type="number"
                  min="1"
                  value={form.capacity}
                  onChange={(e) =>
                    setForm({ ...form, capacity: e.target.value })
                  }
                />
              </label>
              <label>
                {L("نوع التسجيل", "Registration type")}
                <select
                  value={form.priceType || "free"}
                  onChange={(e) => setForm({ ...form, priceType: e.target.value })}
                >
                  <option value="free">{L("مجاني", "Free")}</option>
                  <option value="paid">{L("مدفوع (تذكرة)", "Paid ticket")}</option>
                </select>
              </label>
              {form.priceType === "paid" && (
                <label>
                  {L("سعر التذكرة (ج.م)", "Ticket price (EGP)")}
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={form.priceEgp || ""}
                    onChange={(e) => setForm({ ...form, priceEgp: e.target.value })}
                  />
                </label>
              )}
            </>
          ) : (
            <>
              <label>
                {L("الشروط", "Terms")}
                <textarea
                  value={form.terms}
                  onChange={(e) => setForm({ ...form, terms: e.target.value })}
                />
              </label>
              <label>
                {L("العدد المتاح", "Quantity")}
                <input
                  type="number"
                  min="1"
                  value={form.quantity}
                  onChange={(e) =>
                    setForm({ ...form, quantity: e.target.value })
                  }
                />
              </label>
              <label>
                {L("الكود إن وجد", "Optional code")}
                <input
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                />
              </label>
            </>
          )}
          <button className="button button-accent">
            {t.publish}
            <ArrowUpLeft size={17} />
          </button>
        </form>
      )}
      {tab === "challenges" && (
        <div className="admin-challenge-list">
          <h2>{L("المشاركات للمراجعة", "Submissions to review")}</h2>
          <Loadable {...stateOf(challengeList)}>
          {challengeList.data?.items?.map((c) => (
            <button
              key={c.id}
              className={selectedChallenge === c.id ? "selected" : ""}
              onClick={() => setSelectedChallenge(c.id)}
            >
              {c.title}
              <ArrowUpLeft size={16} />
            </button>
          ))}
          </Loadable>
          {selectedChallenge && (
            <ChallengeReview key={selectedChallenge} id={selectedChallenge} />
          )}
        </div>
      )}
      </>
    </>
  );
}
function ChallengeReview({ id }) {
  const [t, L] = useText();
  const { setToast } = useApp();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, stale, updatedAt, reload } = useData(
    `/admin/challenges/${id}/submissions`,
    refresh,
  );
  return (
    <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
      {data?.items?.length ? (
        data.items.map((s) => (
          <div className="admin-row" key={s.id}>
            <div>
              <strong dir="auto">{s.User?.name}</strong>
              <p dir="auto">{s.body}</p>
              <small>
                {s.status} {s.feedback}
              </small>
            </div>
            {s.status === "submitted" && (
              <button
                onClick={async () => {
                  const feedback =
                    await ask({ title: L("مراجعة المشاركة", "Review submission"), confirm: L("إرسال المراجعة", "Send review"), field: { label: L("ملاحظات المراجعة", "Review feedback"), max: 2000, optional: true } });
                  if (feedback === null) return;
                  try {
                    await api(`/admin/submissions/${s.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ feedback }),
                    });
                    setRefresh((x) => x + 1);
                    setToast(L("تمت المراجعة", "Reviewed"));
                  } catch (e) {
                    setToast(e.message);
                  }
                }}
              >
                {L("مراجعة", "Review")}
              </button>
            )}
          </div>
        ))
      ) : (
        <Empty
          icon={FileText}
          title={L(
            "لا توجد مشاركات لهذا التحدي",
            "No submissions for this challenge",
          )}
        />
      )}
    </Loadable>
  );
}
// Hand the admin shell (src/admin/) the pieces that still live in this file.
configureAdmin({ useApp, useText, Empty, AdminTabContent, AdminPalette, adminNavGroups, visibleAdminGroups, Tabs, api, useData, Loadable, stateOf, AdminTagManager });
export // Staff-only page: the draft in the same page layout, under a banner.
function HubPreviewPage() {
  const { user } = useApp(),
    { type } = useParams(),
    [, L] = useText();
  if (!["admin", "super_admin"].includes(user?.role))
    return <Empty icon={Shield} title={L("ليس لديك صلاحية الدخول", "You do not have access")} />;
  return <ExperienceCatalog type={HUB_TYPES.includes(type) ? type : "programs"} preview />;
}

export { AdminRoutes };
