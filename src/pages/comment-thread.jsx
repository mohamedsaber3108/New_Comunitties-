/* eslint-disable react/prop-types -- internal components; props documented above each one */
// eslint-disable-next-line no-unused-vars -- the build uses the classic JSX transform, which needs React in scope
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Heart, MessageCircle, Pencil, Send, X, ChevronDown, ChevronUp } from "lucide-react";
import { SignInLink } from "../auth/AuthParts.jsx";
import { api, useApp, useText } from "../core.jsx";
import { RichBody } from "../RichText.jsx";
import "./engagement.css";
import { RichInput, useDraft, DraftNote } from "../rich/RichInput.jsx";
import { ask } from "../ask.jsx";
import { dateTime } from "../dates.js";

// Threaded comments (feature 2). The server decides what is visible (hidden
// parents hide their replies, deleted comments become placeholders); this file
// only draws what GET /posts/:id/comments returns, one level at a time:
//   level "root"      top-level comments, 20 per page
//   level <commentId> the replies of one comment, 10 per page
// UI depth is capped at 3, as on the server.
const ROOT_PAGE = 20;
const REPLY_PAGE = 10;
const STAFF = ["moderator", "admin", "super_admin"];

// One composer (top level, a reply, or `edit` = my comment being edited). `context` keys the auto-saved draft.
function CommentComposer({ postId, parent, edit, prefill = "", context, Emoji, search, focusOnMount, onDone, onCancel }) {
  const [, L] = useText();
  const { setToast } = useApp();
  const [text, setText] = useState(edit ? edit.body : prefill);
  const [rich, setRich] = useState(edit?.bodyRich || null);
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const editorApiRef = useRef(null);
  const wrapRef = useRef(null);
  const draft = useDraft(context, { text, rich }, (d) => {
    setText(d.text);
    setRich(d.rich);
  });
  useEffect(() => {
    if (focusOnMount) wrapRef.current?.querySelector("textarea,[contenteditable]")?.focus();
  }, [focusOnMount]);
  async function send(e) {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    try {
      const r = await api(`/posts/${postId}/comments${edit ? `/${edit.id}` : ""}`, {
        method: edit ? "PATCH" : "POST",
        body: JSON.stringify({ ...(rich ? { bodyRich: rich } : { body: text }), ...(parent ? { parentCommentId: parent } : {}) }),
      });
      draft.discard();
      setText("");
      setRich(null);
      setResetKey((k) => k + 1);
      if (r.pendingReview) setToast(L("سيظهر تعليقك بعد المراجعة", "Your comment will appear after review"));
      onDone?.(r);
    } catch (err) {
      setToast(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Esc closes a reply box; the keys come from the fields inside
    <form className="comment-form" onSubmit={send} ref={wrapRef} onKeyDown={(e) => e.key === "Escape" && onCancel && !e.defaultPrevented && e.currentTarget.contains(e.target) && onCancel()}>
      <Emoji inputRef={inputRef} editorApiRef={editorApiRef} value={text} onChange={(v) => (setText(v), setRich(null))} maxLength={800} />
      <RichInput
        text={text}
        rich={rich}
        onChange={(t, r) => (setText(t), setRich(r))}
        resetKey={resetKey}
        multiline={false}
        inputRef={inputRef}
        editorApiRef={editorApiRef}
        maxLength={800}
        label={edit ? L("عدّل تعليقك", "Edit your comment") : parent ? L("اكتب ردًا", "Write a reply") : L("اكتب تعليقًا", "Write a comment")}
        placeholder={parent ? L("اكتب ردًا محترمًا...", "Write a thoughtful reply...") : L("اكتب تعليقًا محترمًا...", "Write a thoughtful comment...")}
        search={search}
        L={L}
      />
      <button className="button button-accent" disabled={busy || text.trim().length < 1 || text.length > 800}>
        {edit ? L("احفظ", "Save") : L("إرسال", "Send")}
        <Send size={16} />
      </button>
      {onCancel && (
        <button type="button" className="button button-outline" onClick={onCancel}>
          {L("إلغاء", "Cancel")}
        </button>
      )}
      <DraftNote status={draft.status} L={L} />
    </form>
  );
}

function CommentNode({ c, depth, level, ctl }) {
  const { user } = useApp();
  const [, L] = useText();
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const open = !!ctl.open[c.id];
  const lvl = ctl.levels[c.id];
  const canDelete = user && !c.deleted && (c.own || STAFF.includes(user.role));
  const name = c.author?.name || "";
  return (
    <li className={`comment-item depth-${depth}${c.deleted ? " is-deleted" : ""}`} id={`comment-${c.id}`}>
      <div className="comment">
        <span className="avatar" aria-hidden="true">
          {c.deleted ? "·" : name.charAt(0)}
        </span>
        <div className="comment-main">
          {c.deleted ? (
            <p className="muted comment-deleted">{L("تم حذف هذا التعليق", "This comment was deleted")}</p>
          ) : (
            <>
              <strong dir="auto">{name}</strong>
              {c.editedAt && (
                <small className="muted" title={dateTime(c.editedAt, L)}>
                  {" · "}
                  {L("معدّل", "Edited")}
                </small>
              )}
              {editing ? (
                <CommentComposer
                  postId={ctl.postId}
                  edit={c}
                  context=""
                  Emoji={ctl.Emoji}
                  search={ctl.search}
                  focusOnMount
                  onCancel={() => setEditing(false)}
                  onDone={() => {
                    setEditing(false);
                    ctl.refresh();
                  }}
                />
              ) : (
                <div className="comment-body" dir="auto">
                  <RichBody rich={c.bodyRich} text={c.body} />
                </div>
              )}
            </>
          )}
          {!c.deleted && (
            <div className="comment-actions">
              <button
                type="button"
                className={`comment-like${c.liked ? " selected" : ""}`}
                aria-pressed={c.liked}
                aria-label={`${L("إعجاب بالتعليق", "Like comment")} ${c.reactionsCount}`}
                onClick={() => ctl.like(c, level)}
              >
                <Heart size={15} fill={c.liked ? "currentColor" : "none"} aria-hidden="true" />
                <span>{c.reactionsCount}</span>
              </button>
              {user && (
                <button type="button" aria-expanded={replying} onClick={() => setReplying((x) => !x)}>
                  <MessageCircle size={15} aria-hidden="true" />
                  {L("رد", "Reply")}
                </button>
              )}
              {c.own && !editing && (
                <button type="button" onClick={() => setEditing(true)}>
                  <Pencil size={15} aria-hidden="true" />
                  {L("تعديل", "Edit")}
                </button>
              )}
            </div>
          )}
          {c.replyCount > 0 && (
            <button type="button" className="comment-toggle" aria-expanded={open} aria-controls={`replies-${c.id}`} onClick={() => ctl.toggle(c)}>
              {open ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
              {open ? L("إخفاء الردود", "Hide replies") : L(`عرض الردود (${c.replyCount})`, `View replies (${c.replyCount})`)}
            </button>
          )}
        </div>
        {canDelete && (
          <button type="button" className="icon-btn" onClick={() => ctl.remove(c)} aria-label={L("حذف التعليق", "Delete comment")}>
            <X size={16} />
          </button>
        )}
      </div>
      {replying && (
        <CommentComposer
          postId={ctl.postId}
          parent={c.id}
          prefill={depth >= 3 && c.author ? `@${c.author.username} ` : ""}
          context={`reply:${ctl.postId}:${c.id}`}
          Emoji={ctl.Emoji}
          search={ctl.search}
          focusOnMount
          onCancel={() => setReplying(false)}
          onDone={() => {
            setReplying(false);
            ctl.afterReply(c, level);
          }}
        />
      )}
      {open && (
        <div id={`replies-${c.id}`} className="comment-replies">
          <Level level={c.id} depth={depth + 1} ctl={ctl} />
          {lvl?.hasMore && (
            <button type="button" className="comment-more" disabled={lvl.loading} onClick={() => ctl.more(c.id)}>
              {L("تحميل المزيد من الردود", "Load more replies")}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function Level({ level, depth, ctl }) {
  const lvl = ctl.levels[level];
  if (!lvl) return <p className="muted" role="status">{ctl.loadingText}</p>;
  return (
    <ul className="comment-list">
      {lvl.items.map((c) => (
        <CommentNode key={c.id} c={c} depth={Math.min(depth, 3)} level={level} ctl={ctl} />
      ))}
    </ul>
  );
}

// <CommentThread postId onCount Emoji search /> draws the whole comments panel body.
//   Emoji   the emoji picker component   search  member search for @mentions
//   onCount(n) tells the page how many comments a reader can see
export function CommentThread({ postId, onCount, Emoji, search }) {
  const { user, setToast } = useApp();
  const [, L] = useText();
  const [levels, setLevels] = useState({});
  const [open, setOpen] = useState({});
  const [count, setCount] = useState(0);
  const [failed, setFailed] = useState(false);
  const levelsRef = useRef(levels);
  useEffect(() => {
    levelsRef.current = levels;
  });
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const fetchLevel = useCallback(
    async (level, { after = null, limit } = {}) => {
      const size = limit || (level === "root" ? ROOT_PAGE : REPLY_PAGE);
      const qs = `parent=${level}&limit=${size}${after ? `&after=${encodeURIComponent(after)}` : ""}`;
      const r = await api(`/posts/${postId}/comments?${qs}`);
      if (!live.current) return null;
      setCount(r.count);
      onCount?.(r.count);
      return r;
    },
    [postId, onCount],
  );
  const setLevel = (level, next) => setLevels((m) => ({ ...m, [level]: typeof next === "function" ? next(m[level]) : next }));

  const load = useCallback(
    async (level) => {
      try {
        const r = await fetchLevel(level);
        if (r) setLevel(level, { items: r.items, hasMore: r.hasMore, nextAfter: r.nextAfter, loading: false });
      } catch {
        if (live.current) setFailed(true);
      }
    },
    [fetchLevel],
  );
  useEffect(() => {
    load("root");
  }, [load]);

  // After a change, re-read every level that is loaded, as many items as it holds (at least one page).
  const refresh = useCallback(async () => {
    const snapshot = levelsRef.current;
    for (const [level, lv] of Object.entries(snapshot)) {
      try {
        const r = await fetchLevel(level, { limit: Math.min(50, Math.max(level === "root" ? ROOT_PAGE : REPLY_PAGE, lv.items.length + 1)) });
        if (r) setLevel(level, { items: r.items, hasMore: r.hasMore, nextAfter: r.nextAfter, loading: false });
      } catch {
        /* a level that is gone (its parent was hidden) simply stays as it was */
      }
    }
  }, [fetchLevel]);

  const ctl = {
    postId,
    levels,
    open,
    Emoji,
    search,
    refresh,
    loadingText: L("جارٍ التحميل…", "Loading…"),
    toggle(c) {
      const next = !open[c.id];
      setOpen((o) => ({ ...o, [c.id]: next }));
      if (next && !levelsRef.current[c.id]) load(c.id);
    },
    async more(level) {
      const lv = levelsRef.current[level];
      if (!lv?.hasMore) return;
      setLevel(level, { ...lv, loading: true });
      try {
        const r = await fetchLevel(level, { after: lv.nextAfter });
        if (r)
          setLevel(level, (cur) => ({
            items: [...cur.items, ...r.items.filter((x) => !cur.items.some((y) => y.id === x.id))],
            hasMore: r.hasMore,
            nextAfter: r.nextAfter,
            loading: false,
          }));
      } catch (e) {
        setLevel(level, { ...lv, loading: false });
        setToast(e.message);
      }
    },
    async like(c, level) {
      if (!user) return setToast(L("سجّل الدخول للإعجاب", "Sign in to like"));
      const was = c.liked;
      const patch = (liked, n) => setLevel(level, (cur) => ({ ...cur, items: cur.items.map((x) => (x.id === c.id ? { ...x, liked, reactionsCount: n } : x)) }));
      patch(!was, c.reactionsCount + (was ? -1 : 1));
      try {
        const r = await api(`/comments/${c.id}/reaction`, { method: was ? "DELETE" : "PUT" });
        patch(r.liked, r.reactionsCount);
      } catch (e) {
        patch(was, c.reactionsCount);
        setToast(e.message);
      }
    },
    async remove(c) {
      if (!(await ask({ title: L("حذف التعليق؟", "Delete this comment?"), confirm: L("حذف", "Delete") }))) return;
      try {
        await api(`/posts/${postId}/comments/${c.id}`, { method: "DELETE" });
        await refresh();
      } catch (e) {
        setToast(e.message);
      }
    },
    async afterReply(c) {
      setOpen((o) => ({ ...o, [c.id]: true }));
      if (!levelsRef.current[c.id]) await load(c.id);
      await refresh();
    },
  };
  const root = levels.root;
  return (
    <div className="comment-thread">
      <h2>
        {L("التعليقات", "Comments")} <span>{count}</span>
      </h2>
      {failed && <p className="muted" role="alert">{L("تعذّر تحميل التعليقات.", "Could not load the comments.")}</p>}
      {root && !root.items.length && <p className="muted">{L("كن أول من يعلّق.", "Be the first to comment.")}</p>}
      {root && root.items.length > 0 && <Level level="root" depth={1} ctl={ctl} />}
      {root?.hasMore && (
        <button type="button" className="comment-more" disabled={root.loading} onClick={() => ctl.more("root")}>
          {L("تحميل المزيد من التعليقات", "Load more comments")}
        </button>
      )}
      {user ? (
        <CommentComposer
          postId={postId}
          context={`reply:${postId}`}
          Emoji={Emoji}
          search={search}
          onDone={() => {
            refresh();
          }}
        />
      ) : (
        <SignInLink className="text-link">{L("سجّل الدخول للتعليق", "Sign in to comment")}</SignInLink>
      )}
    </div>
  );
}
