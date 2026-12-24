/* eslint-disable react/prop-types -- internal component, props documented above */
// The server error screen, shared by the /500 page and the error boundary
// (fatal render errors). Friendly text in Arabic and English, the request id,
// a Reload button and a link home. Plain links and the document language only,
// so it still works when the app state itself is what failed.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useState } from "react";
import { currentRequestId } from "./requestId.js";

export function ServerErrorView({ requestId, inMain = false, headingRef }) {
  const ar = document.documentElement.lang !== "en";
  const [id] = useState(() => requestId || currentRequestId());
  const Wrap = inMain ? "div" : "main";
  useEffect(() => {
    // An error page is never indexed.
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  return (
    <Wrap {...(inMain ? {} : { id: "main" })} className="not-found page-crash server-error" role="alert" data-testid="server-error">
      <span className="not-found-code" aria-hidden="true">
        500
      </span>
      <h1 ref={headingRef} tabIndex={-1}>
        {ar ? "حدث خطأ من جانبنا." : "Something went wrong on our side."}
      </h1>
      <p>
        {ar
          ? "لم يضع شيء من بياناتك. أعد تحميل الصفحة، أو ارجع إلى الرئيسية. إن تكرر الخطأ، أرسل لنا رقم الطلب أدناه."
          : "Nothing of yours was lost. Reload the page, or go back home. If it keeps happening, send us the request id below."}
      </p>
      <p className="server-error-id">
        <span>{ar ? "رقم الطلب" : "Request id"}</span>{" "}
        <code dir="ltr" data-testid="request-id">
          {id}
        </code>
      </p>
      <div className="hero-actions">
        <button type="button" className="button button-accent" onClick={() => window.location.reload()}>
          {ar ? "أعد التحميل" : "Reload"}
        </button>
        <a className="button button-outline" href="/">
          {ar ? "الرئيسية" : "Home"}
        </a>
        <a className="button button-outline" href="/status">
          {ar ? "حالة الخدمة" : "Service status"}
        </a>
      </div>
    </Wrap>
  );
}
