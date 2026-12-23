/* eslint-disable react/prop-types */
// Shared pieces of the billing admin pages: page frame (back link, title,
// states), data loading hook, pagination, a reason dialog and a status chip.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { adminDeps } from "../bridge.js";
import { Dialog, Empty, ErrorState, Loading } from "../../ui.jsx";
import { billingApi, errorText } from "./api.js";
import "./billing.css";

export function useLang() {
  const { useApp, useText } = adminDeps();
  const { lang } = useApp();
  const [, L] = useText();
  return { lang, L, rtl: lang === "ar" };
}

// Loads `path` (under /api/v1/admin). null path = do not load. Keeps the last
// good data while a reload runs.
export function useLoad(path) {
  const [tick, setTick] = useState(0);
  const [state, setState] = useState({ key: null, data: null, error: null });
  const reqKey = `${path}|${tick}`;
  useEffect(() => {
    if (!path) return undefined;
    let live = true;
    billingApi(path)
      .then((data) => live && setState({ key: reqKey, data, error: null }))
      .catch((e) => live && setState((s) => ({ key: reqKey, data: s.data, error: e.message })));
    return () => {
      live = false;
    };
  }, [path, reqKey]);
  const reload = useCallback(() => setTick((x) => x + 1), []);
  const loading = !!path && state.key !== reqKey;
  return { data: state.data, loading, error: loading ? null : state.error, reload };
}

// Page frame. The shell already draws the breadcrumb; this adds a Back link.
export function BillingPage({ title, actions, children }) {
  const { L, rtl } = useLang();
  const Arrow = rtl ? ArrowRight : ArrowLeft;
  return (
    <section className="bill-page" aria-label={title}>
      <div className="bill-head">
        <Link to="/admin" className="text-link bill-back">
          <Arrow size={16} aria-hidden="true" /> {L("رجوع إلى لوحة الإدارة", "Back to admin overview")}
        </Link>
        {actions && <div className="bill-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

// loading / error / empty / content in one place.
export function Loadable({ state, isEmpty, empty, children }) {
  const { L } = useLang();
  if (state.loading && !state.data) return <Loading label={L("جارٍ التحميل…", "Loading…")} />;
  if (state.error && !state.data)
    return (
      <ErrorState
        title={L("تعذر تحميل البيانات", "Could not load the data")}
        body={errorText(L, state.error)}
        retryLabel={L("إعادة المحاولة", "Retry")}
        onRetry={state.reload}
      />
    );
  return (
    <>
      {state.error && (
        <ErrorState
          stale
          title={L("تعذر التحديث. البيانات المعروضة قديمة.", "Could not refresh. Showing older data.")}
          retryLabel={L("إعادة المحاولة", "Retry")}
          onRetry={state.reload}
        />
      )}
      {isEmpty ? <Empty title={empty.title} body={empty.body} action={empty.action} /> : children}
    </>
  );
}

export function Pager({ page, totalPages, total, onPage }) {
  const { L, lang } = useLang();
  if (!totalPages || totalPages < 1) return null;
  const n = (v) => new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-US").format(v);
  return (
    <nav className="bill-pager" aria-label={L("التنقل بين الصفحات", "Pagination")}>
      <button type="button" className="button button-outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {L("السابق", "Previous")}
      </button>
      <span role="status">
        {L(`صفحة ${n(page)} من ${n(totalPages)} (${n(total)})`, `Page ${n(page)} of ${n(totalPages)} (${n(total)})`)}
      </span>
      <button type="button" className="button button-outline" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        {L("التالي", "Next")}
      </button>
    </nav>
  );
}

const STATUS_LABEL = {
  free: ["مجاني", "Free"],
  pending_payment: ["بانتظار الدفع", "Pending payment"],
  active: ["نشط", "Active"],
  past_due: ["متأخر", "Past due"],
  canceled: ["ملغي", "Canceled"],
  expired: ["منتهي", "Expired"],
  created: ["تم الإنشاء", "Created"],
  pending: ["قيد الانتظار", "Pending"],
  paid: ["مدفوع", "Paid"],
  failed: ["فشل", "Failed"],
  refunded: ["مسترد", "Refunded"],
  archived: ["مؤرشفة", "Archived"],
};
export const statusLabel = (L, s) => (STATUS_LABEL[s] ? L(...STATUS_LABEL[s]) : s);
export function Chip({ status }) {
  const { L } = useLang();
  return <span className={`bill-chip bill-chip-${status}`}>{statusLabel(L, status)}</span>;
}

// A dialog that asks for a reason (min 10 characters) plus optional extra
// fields (children). `onSubmit(reason)` returns nothing on success and throws
// on failure; the dialog stays open and shows the error.
export function ActionDialog({ title, intro, submitLabel, onClose, onSubmit, children, reasonLabel, validate }) {
  const { L } = useLang();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const firstRef = useRef(null);
  const ok = reason.trim().length >= 10 && (!validate || validate());
  return (
    <Dialog className="perk-apply-panel" aria-labelledby="bill-dialog-title" initialFocusRef={firstRef} onClose={onClose}>
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={onClose} />
      <form
        className="bill-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok || busy) return;
          setBusy(true);
          setErr("");
          try {
            await onSubmit(reason.trim());
          } catch (x) {
            setErr(errorText(L, x.message));
            setBusy(false);
          }
        }}
      >
        <h2 id="bill-dialog-title">{title}</h2>
        {intro && <div className="bill-note">{intro}</div>}
        {children}
        <label>
          {reasonLabel || L("السبب (10 أحرف على الأقل)", "Reason (at least 10 characters)")}
          <textarea ref={firstRef} rows={3} maxLength={500} required dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        {err && (
          <p role="alert" className="bill-error">
            {err}
          </p>
        )}
        <div className="bill-dialog-actions">
          <button type="submit" className="button button-accent" disabled={!ok || busy}>
            {submitLabel}
          </button>
          <button type="button" className="button button-outline" onClick={onClose}>
            {L("إلغاء", "Cancel")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// Polite success note that stays until the next action.
export function Notice({ text }) {
  if (!text) return null;
  return (
    <p role="status" className="bill-notice">
      {text}
    </p>
  );
}
