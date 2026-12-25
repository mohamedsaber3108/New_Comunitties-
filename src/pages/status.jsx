/* eslint-disable react/prop-types -- internal components of this page */
// /status: public service status. Current status, the components, and the last
// ten incidents. The server sends text and times only, never internals.
import React from "react";
import { CheckCircle2, AlertTriangle, XCircle, RefreshCw } from "lucide-react";
import { useApp, useText } from "../core.jsx";
import { AppHeading, Empty, Loadable, stateOf, useData } from "./common.jsx";
import "../styles/status-page.css";

const ICONS = { operational: CheckCircle2, degraded: AlertTriangle, outage: XCircle };

function useWhen() {
  const { lang } = useApp();
  return (iso) => (iso ? new Date(iso).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" }) : "");
}

export function statusLabel(status, L) {
  return {
    operational: L("كل الخدمات تعمل", "All systems operational"),
    degraded: L("بعض الخدمات تواجه مشكلة", "Some services are degraded"),
    outage: L("الخدمة متوقفة", "Service outage"),
  }[status] || status;
}
const STEP = (L) => ({
  investigating: L("قيد الفحص", "Investigating"),
  identified: L("تم تحديد السبب", "Identified"),
  monitoring: L("تحت المراقبة", "Monitoring"),
  resolved: L("تم الحل", "Resolved"),
});
const IMPACT = (L) => ({ minor: L("بسيط", "Minor"), major: L("كبير", "Major"), critical: L("حرج", "Critical") });

function Incident({ item }) {
  const { lang } = useApp();
  const [, L] = useText();
  const when = useWhen();
  const title = lang === "ar" ? item.titleAr : item.titleEn;
  const body = lang === "ar" ? item.bodyAr : item.bodyEn;
  return (
    <li className={`status-incident impact-${item.impact}`} data-testid="status-incident">
      <div className="status-incident-head">
        <h3 dir="auto">{title}</h3>
        <span className={`status-tag step-${item.status}`}>{STEP(L)[item.status] || item.status}</span>
      </div>
      <p className="status-incident-meta">
        {IMPACT(L)[item.impact]} · {when(item.startedAt)}
        {item.resolvedAt ? ` → ${when(item.resolvedAt)}` : ""}
      </p>
      {body && <p dir="auto" className="status-incident-body">{body}</p>}
    </li>
  );
}

export function StatusPage() {
  const [, L] = useText();
  const [tick, setTick] = React.useState(0);
  const status = useData("/status", tick);
  const when = useWhen();
  const d = status.data;
  const Icon = ICONS[d?.status] || CheckCircle2;
  const component = { website: L("الموقع", "Website"), database: L("البيانات وتسجيل الدخول", "Data and sign-in") };
  const compState = { operational: L("يعمل", "Operational"), outage: L("متوقف", "Down"), degraded: L("بطيء", "Degraded") };
  return (
    <div className="status-page">
      <AppHeading
        eyebrow={L("حالة الخدمة", "SERVICE STATUS")}
        title={L("هل المنصة تعمل الآن؟", "Is the platform working right now?")}
        description={L("الحالة الحالية وآخر الحوادث. تتحدث الصفحة عند إعادة التحميل.", "The current status and the latest incidents. Reload to refresh.")}
        action={
          <button type="button" className="button button-outline" onClick={() => setTick((x) => x + 1)}>
            <RefreshCw size={16} aria-hidden="true" />
            {L("تحديث", "Refresh")}
          </button>
        }
      />
      <Loadable {...stateOf(status)}>
        {d && (
          <>
            <section className={`status-banner ${d.status}`} aria-labelledby="status-now" data-testid="status-banner">
              <Icon size={28} aria-hidden="true" />
              <div>
                <h2 id="status-now" role="status">
                  {statusLabel(d.status, L)}
                </h2>
                <p>{L("آخر فحص", "Last checked")}: {when(d.checkedAt)}</p>
              </div>
            </section>
            <section aria-labelledby="status-components">
              <h2 id="status-components">{L("الخدمات", "Components")}</h2>
              <ul className="status-components">
                {d.components.map((c) => (
                  <li key={c.key}>
                    <span>{component[c.key] || c.key}</span>
                    <span className={`status-tag comp-${c.status}`}>{compState[c.status] || c.status}</span>
                  </li>
                ))}
              </ul>
            </section>
            {d.open.length > 0 && (
              <section aria-labelledby="status-open">
                <h2 id="status-open">{L("حوادث جارية", "Ongoing incidents")}</h2>
                <ul className="status-incidents">
                  {d.open.map((i) => (
                    <Incident key={i.id} item={i} />
                  ))}
                </ul>
              </section>
            )}
            <section aria-labelledby="status-recent">
              <h2 id="status-recent">{L("آخر ١٠ حوادث", "Last 10 incidents")}</h2>
              {d.incidents.length ? (
                <ul className="status-incidents">
                  {d.incidents.map((i) => (
                    <Incident key={i.id} item={i} />
                  ))}
                </ul>
              ) : (
                <Empty icon={CheckCircle2} title={L("لا توجد حوادث مسجلة", "No incidents recorded")} body={L("لم نسجل أي مشكلة مؤخرًا.", "We have not recorded any problem recently.")} />
              )}
            </section>
            <p className="muted">
              {L("هل تواجه مشكلة غير مذكورة هنا؟", "Seeing a problem that is not listed here?")} <a href="/contact">{L("تواصل معنا", "Contact us")}</a>
            </p>
          </>
        )}
      </Loadable>
    </div>
  );
}
