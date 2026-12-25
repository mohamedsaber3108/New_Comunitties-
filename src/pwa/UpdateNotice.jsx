// "Update available" toast: shown when a new service worker is waiting.
// The page reloads only after the person clicks Reload, never by itself.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect } from "react";

export function reloadForUpdate() {
  const reg = window.__swReg;
  const waiting = reg && reg.waiting;
  if (!waiting) return window.location.reload();
  navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
  waiting.postMessage({ type: "SKIP_WAITING" });
  return undefined;
}

// eslint-disable-next-line react/prop-types -- internal component
export function UpdateNotice({ lang }) {
  const ar = lang === "ar";
  return (
    <div className="update-notice" data-testid="update-notice">
      <span>{ar ? "يتوفر إصدار جديد من التطبيق." : "A new version is available."}</span>
      <button type="button" className="button button-dark" onClick={reloadForUpdate}>
        {ar ? "إعادة التحميل" : "Reload"}
      </button>
    </div>
  );
}

// Watches for a waiting worker (boot.js dispatches usam:sw-update) and shows the toast once.
let shownOnce = false;
export function useUpdateToast(show, lang) {
  useEffect(() => {
    const check = () => {
      if (shownOnce || !(window.__swReg && window.__swReg.waiting)) return;
      shownOnce = true;
      show({ kind: "info", sticky: true, className: "toast-update", node: <UpdateNotice lang={lang} /> });
    };
    window.addEventListener("usam:sw-update", check);
    check();
    return () => window.removeEventListener("usam:sw-update", check);
  }, [lang, show]);
}
