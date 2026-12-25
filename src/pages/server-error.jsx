// /500: the same screen the error boundary shows. ?rid= carries a request id
// (the boundary and the API pages link here with it); without one, the id of
// the last failed request is shown.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useLocation } from "react-router-dom";
import { ServerErrorView } from "../ServerError.jsx";

export function ServerErrorPage() {
  const rid = new URLSearchParams(useLocation().search).get("rid") || "";
  return <ServerErrorView inMain requestId={/^[A-Za-z0-9._-]{8,64}$/.test(rid) ? rid : undefined} />;
}
