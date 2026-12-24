import React from "react";
import { RouteBoundary } from "../ErrorBoundary.jsx";

// Where a page renders inside the layout: its own error boundary (a failing
// page does not blank the header and footer) and a Suspense fallback with a
// reserved height, so the footer does not jump while the page file loads.
export function PageSlot({ children }) {
  return (
    <RouteBoundary>
      <React.Suspense fallback={<div className="page-pending" aria-hidden="true" />}>{children}</React.Suspense>
    </RouteBoundary>
  );
}
