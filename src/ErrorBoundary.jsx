/* eslint-disable react/prop-types -- internal component, props documented below */
import React from "react";
import { useLocation } from "react-router-dom";
import { isChunkLoadError } from "./pages/lazyPage.js";

// If a page throws while rendering, show a calm bilingual screen with a way
// back, instead of a blank page. The error goes to the console (and the
// server logs nothing new). Moving to another page clears it.
// A page file that fails to load (a new version went live while the tab was
// open) gets its own message with a Reload button.
class Boundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false, chunk: false };
  }
  static getDerivedStateFromError(error) {
    return { failed: true, chunk: isChunkLoadError(error) };
  }
  componentDidCatch(error, info) {
    console.error("page_render_failed", error, info?.componentStack);
  }
  componentDidUpdate(prev) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false, chunk: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const ar = document.documentElement.lang !== "en";
    const chunk = this.state.chunk;
    const Wrap = this.props.inMain ? "div" : "main";
    return (
      <Wrap {...(this.props.inMain ? {} : { id: "main" })} className="not-found page-crash" role="alert">
        <span className="not-found-code" aria-hidden="true">
          !
        </span>
        <h1>
          {chunk
            ? ar
              ? "يتوفر إصدار جديد من الموقع."
              : "A new version of the site is available."
            : ar
              ? "حدث خطأ في عرض هذه الصفحة."
              : "This page could not be shown."}
        </h1>
        <p>
          {chunk
            ? ar
              ? "أعد تحميل الصفحة لتكمل. لم يضع شيء من بياناتك."
              : "Reload the page to continue. Nothing of yours was lost."
            : ar
              ? "لم يضع شيء من بياناتك. أعد تحميل الصفحة، أو ارجع إلى الرئيسية."
              : "Nothing of yours was lost. Reload the page, or go back home."}
        </p>
        <div className="hero-actions">
          <button type="button" className="button button-accent" onClick={() => window.location.reload()}>
            {ar ? "أعد التحميل" : "Reload"}
          </button>
          <a className="button button-outline" href="/">
            {ar ? "الرئيسية" : "Home"}
          </a>
        </div>
      </Wrap>
    );
  }
}

// One page inside the header and footer: a failing page leaves them standing.
export function RouteBoundary({ children }) {
  const { pathname } = useLocation();
  return (
    <Boundary resetKey={pathname} inMain>
      {children}
    </Boundary>
  );
}

// children: the app routes. Resets when the path changes.
export function AppErrorBoundary({ children }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}
