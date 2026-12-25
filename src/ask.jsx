// One labelled dialog for every question the browser's own prompt() and
// confirm() used to ask. Mounted once (AskHost); call ask() from any handler:
//   if (!(await ask({ title, confirm }))) return;
//   const text = await ask({ title, confirm, field: { label, hint, min, max, value, single, optional } });
// It resolves with true (or the trimmed text), and null on Cancel or Esc.
// eslint-disable-next-line no-unused-vars -- the build uses the classic JSX transform, which needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { Dialog } from "./ui.jsx";
import { useText } from "./core.jsx";

let show = null;
export const ask = (options) => new Promise((resolve) => (show ? show({ ...options, resolve }) : resolve(null)));

export function AskHost() {
  const [, L] = useText();
  const [q, setQ] = useState(null);
  const [value, setValue] = useState("");
  const first = useRef(null);
  useEffect(() => {
    show = (next) => {
      setValue(next.field?.value || "");
      setQ((old) => {
        old?.resolve(null);
        return next;
      });
    };
    return () => {
      show = null;
    };
  }, []);
  if (!q) return null;
  const { field } = q;
  const text = value.trim();
  const ok = !field || field.optional || text.length >= (field.min || 1);
  const finish = (answer) => {
    setQ(null);
    q.resolve(answer);
  };
  const input = field && {
    ref: first,
    dir: "auto",
    value,
    maxLength: field.max || 500,
    onChange: (e) => setValue(e.target.value),
    "aria-describedby": field.hint ? "ask-hint" : undefined,
  };
  return (
    <Dialog className="perk-apply-panel" role={field ? "dialog" : "alertdialog"} aria-labelledby="ask-title" initialFocusRef={first} onClose={() => finish(null)}>
      <button type="button" tabIndex={-1} className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={() => finish(null)} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) finish(field ? text : true);
        }}
      >
        <h2 id="ask-title">{q.title}</h2>
        {q.body && <p>{q.body}</p>}
        {field && (
          <label>
            {field.label}
            {field.single ? <input {...input} /> : <textarea {...input} />}
          </label>
        )}
        {field?.hint && <p id="ask-hint">{field.hint}</p>}
        <div className="ask-actions">
          <button type="submit" className="button button-accent" disabled={!ok}>{q.confirm}</button>
          <button type="button" className="button button-outline" ref={field ? undefined : first} onClick={() => finish(null)}>{L("إلغاء", "Cancel")}</button>
        </div>
      </form>
    </Dialog>
  );
}
