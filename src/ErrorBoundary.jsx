/* eslint-disable react/prop-types -- internal component, props documented below */
import React from "react";
import { useLocation } from "react-router-dom";

// If a page throws while rendering, show a calm bilingual screen with a way
// back, instead of a blank page. The error goes to the console (and the
// server logs nothing new). Moving to another page clears it.
class Boundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error, info) {
    console.error("page_render_failed", error, info?.componentStack);
  }
  componentDidUpdate(prev) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const ar = document.documentElement.lang !== "en";
    return (
      <main id="main" className="not-found page-crash" role="alert">
        <span className="not-found-code" aria-hidden="true">
          !
        </span>
        <h1>{ar ? "حدث خطأ في عرض هذه الصفحة." : "This page could not be shown."}</h1>
        <p>
          {ar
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
      </main>
    );
  }
}

// children: the app routes. Resets when the path changes.
export function AppErrorBoundary({ children }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}
