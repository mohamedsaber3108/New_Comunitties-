/* eslint-disable react/prop-types -- props documented above each component; the app has no PropTypes dependency. */
import React, { Suspense, useEffect, useRef, useState } from "react";
import { MentionSuggest } from "../MentionSuggest.jsx";
import { plainToRich } from "../richText.js";
import { api, useApp } from "../core.jsx";

// The editor is its own chunk; this import only runs when a member focuses a composer.
const RichEditor = React.lazy(() => import("./RichEditor.jsx"));

// <RichInput> is the composer field for posts and comments.
//   text, rich       current plain text and rich document (null while plain)
//   onChange(text, rich)   rich is the clean document once the editor is open
//   resetKey         change it to clear the field (after publishing)
//   multiline        a taller box (posts); false = starts at one line and grows (comments)
//   inputRef         ref of the plain field (for the emoji picker)
//   editorApiRef     receives { insertText, focus } while the rich editor is open
// Until the member focuses the field it is a plain textarea, exactly as before.
// Focus loads the editor chunk and swaps it in, carrying the text over.
export function RichInput({ text, rich, onChange, resetKey = 0, multiline = true, inputRef: givenRef, editorApiRef, maxLength, label, placeholder, search, L, id }) {
  // Not every caller has a use for the ref, but the @mention list needs one.
  const ownRef = useRef(null);
  const inputRef = givenRef || ownRef;
  const [on, setOn] = useState(false);
  // A cleared field (after publishing) goes back to the plain field: the chunk stays cached.
  const lastReset = useRef(resetKey);
  useEffect(() => {
    if (lastReset.current !== resetKey) {
      lastReset.current = resetKey;
      setOn(false);
    }
  }, [resetKey]);
  const plain = (
    <>
      <textarea
        id={id}
        data-composer-field="plain"
        ref={inputRef}
        rows={multiline ? 4 : 1}
        className={multiline ? "" : "rich-plain-line"}
        maxLength={maxLength}
        value={text}
        aria-label={label}
        placeholder={placeholder}
        dir="auto"
        onChange={(e) => onChange(e.target.value, null)}
        onFocus={() => setOn(true)}
      />
      <MentionSuggest inputRef={inputRef} value={text} onChange={(v) => onChange(v, null)} search={search} L={L} />
    </>
  );
  if (!on) return <div className="rich-input" data-composer>{plain}</div>;
  return (
    <div className="rich-input" data-composer data-rich="on">
      <Suspense fallback={plain}>
        <RichEditor
          initialDoc={rich || plainToRich(text)}
          resetKey={resetKey}
          maxChars={maxLength}
          label={label}
          placeholder={placeholder}
          search={search}
          apiRef={editorApiRef}
          L={L}
          onChange={({ doc, text: t, empty }) => onChange(t, empty ? null : doc)}
        />
      </Suspense>
    </div>
  );
}

// ---- Auto-saved drafts (feature 4) -----------------------------------------
// One draft per composer context, kept in localStorage right away and on the
// server a moment later, restored after a reload, removed on publish.
const SAVE_LOCAL_MS = 300;
const SAVE_SERVER_MS = 1500;
const MAX_SERVER_CHARS = 19000;

function readLocal(key) {
  try {
    const d = JSON.parse(localStorage.getItem(key));
    return d && typeof d.text === "string" ? d : null;
  } catch {
    return null;
  }
}

// useDraft(context, { text, rich }, onRestore)  ->  { status, discard }
//   context   e.g. "post:launchpad" or "reply:<postId>:<commentId>" ("" = no draft)
//   onRestore ({ text, rich }) is called once when an earlier draft is found
export function useDraft(context, value, onRestore) {
  const { user } = useApp();
  const [status, setStatus] = useState("");
  const key = user && context ? `usam-draft:${user.id}:${context}` : "";
  const ready = useRef("");
  const { text: vText, rich: vRich } = value;
  const timers = useRef({});
  const latest = useRef(value);
  const restore = useRef(onRestore);
  useEffect(() => {
    latest.current = value;
    restore.current = onRestore;
  });

  // Restore once per context: the newer of the local and the server copy.
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    ready.current = "";
    (async () => {
      const local = readLocal(key);
      let remote = null;
      try {
        const r = await api(`/drafts?context=${encodeURIComponent(context)}`);
        if (r?.draft?.body) {
          const d = JSON.parse(r.draft.body);
          if (d && typeof d.text === "string") remote = { ...d, t: d.t || Date.parse(r.draft.updatedAt) || 0 };
        }
      } catch {
        /* offline or invalid: the local copy is enough */
      }
      if (!live) return;
      const best = local && remote ? ((local.t || 0) >= (remote.t || 0) ? local : remote) : local || remote;
      ready.current = key;
      if (best && best.text.trim() && !latest.current.text) {
        restore.current({ text: best.text, rich: best.rich || null });
        setStatus("restored");
      }
    })();
    return () => {
      live = false;
    };
  }, [key, context]);

  // Save on every change (after the restore has run, so an empty field never erases a draft).
  useEffect(() => {
    if (!key || ready.current !== key) return undefined;
    const { text, rich } = { text: vText, rich: vRich };
    clearTimeout(timers.current.local);
    clearTimeout(timers.current.server);
    if (!text.trim()) {
      // An emptied field: forget the draft.
      timers.current.local = setTimeout(() => {
        try {
          localStorage.removeItem(key);
        } catch {
          /* storage may be blocked */
        }
      }, SAVE_LOCAL_MS);
      timers.current.server = setTimeout(() => api(`/drafts?context=${encodeURIComponent(context)}`, { method: "DELETE" }).catch(() => {}), SAVE_SERVER_MS);
      return undefined;
    }
    const t = Date.now();
    timers.current.local = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify({ t, text, rich }));
        setStatus("saved");
      } catch {
        /* storage may be blocked: the server copy still works */
      }
    }, SAVE_LOCAL_MS);
    timers.current.server = setTimeout(() => {
      let body = JSON.stringify({ t, text, rich });
      if (body.length > MAX_SERVER_CHARS) body = JSON.stringify({ t, text });
      api("/drafts", { method: "PUT", body: JSON.stringify({ context, body }) }).catch(() => {});
    }, SAVE_SERVER_MS);
    return undefined;
  }, [key, context, vText, vRich]);
  useEffect(
    () => () => {
      // Leaving the page keeps what was typed (the local copy is written now).
      clearTimeout(timers.current.server);
    },
    [],
  );

  function discard() {
    clearTimeout(timers.current.local);
    clearTimeout(timers.current.server);
    setStatus("");
    if (!key) return;
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage may be blocked */
    }
    api(`/drafts?context=${encodeURIComponent(context)}`, { method: "DELETE" }).catch(() => {});
  }
  return { status, discard };
}

export function DraftNote({ status, L }) {
  return (
    <span className="draft-note" role="status" aria-live="polite">
      {status === "restored" ? L("استُعيدت مسودتك", "Draft restored") : status === "saved" ? L("حُفظت المسودة", "Draft saved") : ""}
    </span>
  );
}
