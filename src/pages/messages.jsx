/* eslint-disable react/prop-types -- internal components of this page; their props are set in this file only */
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { ArrowUpLeft, ImagePlus, Mail, RefreshCcw, Send, X } from "lucide-react";
import { useApp, useText, api } from "../core.jsx";
import { Dialog, Tabs } from "../ui.jsx";
import { useData, useMorePages, loadMoreRow, AppHeading, Loadable, stateOf, Empty } from "./common.jsx";
import { mergeMessages, sinceCursor, lastSeenId, typingActive, newClientId, TYPING_TTL_MS } from "./messages-live.js";
import "./messages.css";
import { dateTime, clock } from "../dates.js";

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error("invalid_image"));
    r.onload = () => resolve(r.result);
    r.readAsDataURL(file);
  });
}

// One small modal used for "block", "report" and the large image view.
function Modal({ title, titleId, onClose, children, initialFocusRef }) {
  return (
    <Dialog className="msg-dialog" aria-labelledby={titleId} initialFocusRef={initialFocusRef} onClose={onClose}>
      <button type="button" className="msg-scrim" tabIndex={-1} aria-hidden="true" onClick={onClose} />
      <div className="msg-dialog-box">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </Dialog>
  );
}

function Bubble({ m, mine, seen, onRetry, onDiscard, onOpenImage, L, errorText }) {
  return (
    <div className={`message-bubble ${mine ? "mine" : ""} ${m.pending ? "is-pending" : ""} ${m.failed ? "is-failed" : ""}`} data-message-id={m.id}>
      {m.images?.length > 0 && (
        <div className={`msg-images count-${Math.min(m.images.length, 4)}`}>
          {m.images.map((img) => (
            <button
              type="button"
              key={img.id}
              className="msg-thumb"
              onClick={() => onOpenImage(img)}
              aria-label={img.alt ? L("افتح الصورة: ", "Open image: ") + img.alt : L("افتح الصورة", "Open image")}
            >
              <img src={img.url} alt={img.alt || ""} width={img.width || undefined} height={img.height || undefined} loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      )}
      {m.body ? <p dir="auto">{m.body}</p> : null}
      <small>
        {clock(m.createdAt, L)}
        {m.pending ? ` · ${L("جارٍ الإرسال", "Sending")}` : ""}
        {seen ? ` · ${L("شوهدت", "Seen")}` : ""}
      </small>
      {m.failed && (
        <span className="msg-failed" role="alert">
          {errorText || L("تعذّر الإرسال.", "Not sent.")}{" "}
          <button type="button" className="link-button" onClick={() => onRetry(m)}>
            {L("أعد المحاولة", "Try again")}
          </button>{" "}
          <button type="button" className="link-button" onClick={() => onDiscard(m)}>
            {L("احذف", "Discard")}
          </button>
        </span>
      )}
    </div>
  );
}

export function MessagesPage() {
  const { id } = useParams(),
    { user, setToast, onLive } = useApp();
  const [t, L] = useText();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "requests" ? "requests" : "inbox";
  const [refresh, setRefresh] = useState(0);
  const list = useData(`/messages?tab=${tab}`, refresh);
  const peers = useMorePages(`/messages?tab=${tab}`, list.data, refresh);
  // A conversation that moved up while older pages loaded is listed once.
  const conversations = peers.items.filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
  const [requestCount, setRequestCount] = useState(0);
  useEffect(() => {
    if (typeof list.data?.requestCount === "number") setRequestCount(list.data.requestCount);
  }, [list.data]);

  // ---- the open thread: items merged by id (live events, retries and reconnects never duplicate) ----
  const [thread, setThread] = useState({ items: [], meta: null, state: "idle", more: null });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const idRef = useRef(id);
  idRef.current = id;
  const itemsRef = useRef([]);
  itemsRef.current = thread.items;
  const scrollRef = React.useRef(null); // classic JSX runtime needs React in scope
  const headingRef = useRef(null);
  const composeRef = useRef(null);
  const stick = useRef(true);

  const loadLatest = useCallback(async () => {
    const at = idRef.current;
    if (!at) return;
    try {
      const p = await api(`/messages/${at}`);
      if (idRef.current !== at) return;
      setThread((s) => ({
        items: mergeMessages(s.state === "ready" ? s.items : [], p.items),
        meta: { other: p.other, status: p.status, isRequest: p.isRequest, receipts: p.receipts },
        state: "ready",
        more: s.state === "ready" && s.more !== undefined ? s.more : p.nextBefore,
      }));
    } catch {
      if (idRef.current === at) setThread((s) => (s.state === "ready" ? s : { items: [], meta: null, state: "error", more: null }));
    }
  }, []);
  const loadSince = useCallback(async () => {
    const at = idRef.current;
    const cursor = sinceCursor(itemsRef.current);
    if (!at) return;
    if (!cursor) return loadLatest();
    try {
      const p = await api(`/messages/${at}?since=${encodeURIComponent(cursor)}`);
      if (idRef.current !== at) return;
      setThread((s) => ({ ...s, items: mergeMessages(s.items, p.items), meta: { other: p.other, status: p.status, isRequest: p.isRequest, receipts: p.receipts } }));
    } catch {
      /* the next live event or reconnect tries again */
    }
  }, [loadLatest]);

  useEffect(() => {
    setThread({ items: [], meta: null, state: id ? "loading" : "idle", more: undefined });
    setTypingUntil(null);
    setDraft("");
    setUploads([]);
    if (id) loadLatest();
    // Move focus to the conversation heading so keyboard and screen reader users land on it.
    if (id) setTimeout(() => headingRef.current?.focus({ preventScroll: true }), 0);
  }, [id, loadLatest]);

  // ---- typing indicator (received) ----
  const [typingUntil, setTypingUntil] = useState(null);
  const typingTimer = useRef(null);
  useEffect(() => () => clearTimeout(typingTimer.current), []);

  // ---- live events ----
  useEffect(
    () =>
      onLive((kind, data) => {
        if (kind === "ready") {
          // A reconnect: the server replays missed events; also fetch by cursor, de-duplicated by id.
          if (data?.reconnect) {
            setRefresh((x) => x + 1);
            loadSince();
          }
          return;
        }
        if (kind === "typing") {
          if (data?.conversationId !== idRef.current || data.userId === user.id) return;
          setTypingUntil(data.expiresAt);
          clearTimeout(typingTimer.current);
          typingTimer.current = setTimeout(() => setTypingUntil(null), TYPING_TTL_MS);
          return;
        }
        if (kind === "message" || kind === "read" || kind === "request") setRefresh((x) => x + 1);
        if (data?.conversationId === idRef.current) {
          if (kind === "message") {
            if (data.senderId && data.senderId !== user.id) setTypingUntil(null);
            loadSince();
          } else if (kind === "read" || kind === "request") loadLatest();
        }
      }),
    [onLive, user.id, loadSince, loadLatest],
  );

  // Mark read while the thread is open and something new arrived from the other side.
  const unreadHere = conversations.find((c) => c.id === id)?.unread || 0;
  const lastOther = thread.items.filter((m) => m.SenderId !== user.id).at(-1)?.id;
  useEffect(() => {
    if (id && thread.state === "ready" && !thread.meta?.isRequest) api(`/messages/${id}/read`, { method: "PATCH" }).catch(() => {});
  }, [id, unreadHere, lastOther, thread.state, thread.meta?.isRequest]);

  // Keep the newest message in view unless the reader scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [thread.items.length, typingUntil]);
  function onScroll(e) {
    const el = e.currentTarget;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  async function loadOlder() {
    const before = thread.more;
    if (!before) return;
    setLoadingOlder(true);
    stick.current = false;
    try {
      const p = await api(`/messages/${id}?before=${encodeURIComponent(before)}`);
      setThread((s) => ({ ...s, items: mergeMessages(s.items, p.items), more: p.nextBefore || null }));
    } catch (e) {
      setToast(e.message);
    } finally {
      setLoadingOlder(false);
    }
  }

  // ---- composing: draft, uploads, typing signal, optimistic send ----
  const [draft, setDraft] = useState("");
  const [uploads, setUploads] = useState([]);
  const [sendError, setSendError] = useState({});
  const lastTyping = useRef(0);
  function onDraft(e) {
    setDraft(e.target.value);
    const now = Date.now();
    if (e.target.value && now - lastTyping.current > 2500 && thread.meta?.status === "accepted") {
      lastTyping.current = now;
      api(`/messages/${id}/typing`, { method: "POST" }).catch(() => {});
    }
  }
  const errorText = (code) =>
    ({
      messaging_unavailable: L("المراسلة غير متاحة مع هذا العضو", "Messaging is not available with this member"),
      invalid_message: L("اكتب رسالة أولًا", "Write a message first"),
      email_verification_required: L("وثّق بريدك لإرسال الرسائل", "Verify your email to send messages"),
      request_pending: L("رسالتك الأولى بانتظار رد العضو.", "Your first message is waiting for a reply."),
      dm_new_conversation_limit: L("بلغت حد المحادثات الجديدة لهذا اليوم.", "You reached today's limit for new conversations."),
      invalid_image: L("تعذّر إرفاق إحدى الصور.", "One of the images could not be attached."),
    })[code] || L("تعذّر الإرسال.", "Not sent.");

  async function pickImages(e) {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    for (const file of files) {
      if (uploads.length >= MAX_IMAGES) {
        setToast(L("الحد الأقصى 4 صور في الرسالة.", "At most 4 images per message."));
        break;
      }
      if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
        setToast(L("الصور بصيغة PNG أو JPEG أو WebP وحتى 5 ميجابايت.", "Images must be PNG, JPEG or WebP, up to 5 MB."));
        continue;
      }
      const key = newClientId();
      const preview = await readAsDataUrl(file).catch(() => null);
      if (!preview) continue;
      setUploads((u) => [...u, { key, preview, status: "uploading", alt: "" }]);
      try {
        const r = await api(`/messages/${id}/images`, { method: "POST", body: JSON.stringify({ image: preview }) });
        setUploads((u) => u.map((x) => (x.key === key ? { ...x, status: "ready", id: r.id, width: r.width, height: r.height, url: r.url } : x)));
      } catch (err) {
        setUploads((u) => u.filter((x) => x.key !== key));
        setToast(errorText(err.message === "file_too_large" ? "invalid_image" : err.message));
      }
    }
  }
  async function removeUpload(u) {
    setUploads((x) => x.filter((y) => y.key !== u.key));
    if (u.id) api(`/messages/${id}/images/${u.id}`, { method: "DELETE" }).catch(() => {});
  }

  async function deliver(local) {
    try {
      const r = await api(`/messages/${id}`, {
        method: "POST",
        body: JSON.stringify({ body: local.body, clientId: local.clientId, imageIds: local.imageIds, imageAlts: local.imageAlts }),
      });
      setThread((s) => ({
        ...s,
        items: mergeMessages(s.items, [{ ...local, id: r.id, createdAt: r.createdAt, pending: false, failed: false, readAt: null, imageIds: undefined, imageAlts: undefined }]),
      }));
      setRefresh((x) => x + 1);
      loadSince();
    } catch (e) {
      setSendError((m) => ({ ...m, [local.clientId]: errorText(e.message) }));
      setThread((s) => ({ ...s, items: s.items.map((x) => (x.id === local.id ? { ...x, pending: false, failed: true } : x)) }));
    }
  }
  function send(e) {
    e.preventDefault();
    const body = draft.trim();
    const ready = uploads.filter((u) => u.status === "ready");
    if (uploads.some((u) => u.status === "uploading")) return;
    if (!body && !ready.length) return;
    const clientId = newClientId();
    const local = {
      id: `tmp-${clientId}`,
      clientId,
      body,
      SenderId: user.id,
      createdAt: new Date().toISOString(),
      pending: true,
      imageIds: ready.map((u) => u.id),
      imageAlts: Object.fromEntries(ready.filter((u) => u.alt).map((u) => [u.id, u.alt])),
      images: ready.map((u) => ({ id: u.id, url: u.preview, width: u.width, height: u.height, alt: u.alt })),
    };
    stick.current = true;
    setThread((s) => ({ ...s, items: mergeMessages(s.items, [local]) }));
    setDraft("");
    setUploads([]);
    deliver(local);
    composeRef.current?.focus();
  }
  function retry(m) {
    const next = { ...m, pending: true, failed: false };
    setThread((s) => ({ ...s, items: s.items.map((x) => (x.id === m.id ? next : x)) }));
    deliver(next);
  }
  function discard(m) {
    setThread((s) => ({ ...s, items: s.items.filter((x) => x.id !== m.id) }));
    composeRef.current?.focus();
  }

  // ---- requests, block, report ----
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null); // { kind: block | report | image, ... }
  const [reason, setReason] = useState("");
  const reasonRef = useRef(null);
  async function answer(kind) {
    setBusy(true);
    try {
      await api(`/messages/${id}/${kind}`, { method: "POST" });
      setRefresh((x) => x + 1);
      if (kind === "accept") {
        setToast(L("تم قبول الطلب", "Request accepted"));
        await loadLatest();
        composeRef.current?.focus();
      } else {
        setToast(L("تم رفض الطلب بصمت", "Request declined"));
        navigate("/messages?tab=requests", { replace: true });
      }
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function block() {
    setBusy(true);
    try {
      await api(`/members/${thread.meta.other.id}/block`, { method: "PUT" });
      setToast(L("تم حظر العضو", "Member blocked"));
      setDialog(null);
      setRefresh((x) => x + 1);
      navigate("/messages", { replace: true });
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function report(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/messages/${id}/report`, { method: "POST", body: JSON.stringify({ reason: reason.trim(), messageId: dialog.messageId }) });
      setToast(L("تم إرسال البلاغ. شكرًا لك.", "Report sent. Thank you."));
      setDialog(null);
      setReason("");
    } catch (err) {
      setToast(err.message === "invalid_report" ? L("اكتب سببًا من 8 أحرف على الأقل.", "Write a reason of at least 8 characters.") : err.message);
    } finally {
      setBusy(false);
    }
  }

  const items = thread.items;
  const meta = thread.meta;
  const seenId = lastSeenId(items, user.id, meta?.receipts);
  const typing = typingActive(typingUntil);
  const cannotWrite = meta?.isRequest;
  const setTab = (v) => setParams(v === "requests" ? { tab: "requests" } : {}, { replace: true });
  const tabs = [
    ["inbox", L("الوارد", "Inbox")],
    ["requests", requestCount ? L(`الطلبات (${requestCount})`, `Requests (${requestCount})`) : L("الطلبات", "Requests")],
  ];

  return (
    <>
      <AppHeading
        eyebrow={L("تواصل بوضوح", "STAY CONNECTED")}
        title={L("الرسائل", "Messages")}
        description={L("محادثات بين أعضاء وافقوا على التواصل داخل مجتمع مشترك.", "Conversations between opted-in members of a shared community.")}
      />
      <div className={`messages-layout ${id ? "has-thread" : ""}`}>
        <div className="message-list">
          <h2>{L("المحادثات", "Conversations")}</h2>
          <Tabs id="msg-box" label={L("صندوق الرسائل", "Message box")} className="msg-tabs" tabs={tabs} value={tab} onChange={setTab} />
          <div role="tabpanel" id="msg-box-panel" aria-labelledby={`msg-box-tab-${tab}`}>
            <Loadable {...stateOf(list)}>
              {conversations.length ? (
                <>
                {conversations.map((c) => (
                  <Link className={`message-peer ${id === c.id ? "active" : ""}`} to={`/messages/${c.id}${tab === "requests" ? "?tab=requests" : ""}`} key={c.id} aria-current={id === c.id ? "page" : undefined}>
                    <span className="avatar" aria-hidden="true">{c.other?.name?.charAt(0)}</span>
                    <span>
                      <strong dir="auto">{c.other?.name}</strong>
                      {c.lastMessage && (
                        <small className="message-preview">
                          {c.lastMessage.mine ? L("أنت: ", "You: ") : ""}
                          <bdi>{c.lastMessage.body || (c.lastMessage.hasImage ? L("صورة", "Photo") : "")}</bdi>
                        </small>
                      )}
                      <small>{dateTime(c.updatedAt, L)}</small>
                    </span>
                    {c.unread > 0 ? (
                      <span className="unread-badge" aria-label={L(`${c.unread} غير مقروءة`, `${c.unread} unread`)}>
                        {c.unread}
                      </span>
                    ) : (
                      <ArrowUpLeft size={15} aria-hidden="true" />
                    )}
                  </Link>
                ))}
                {(peers.hasMore || conversations.length > 50) && loadMoreRow(peers, L)}
                </>
              ) : tab === "requests" ? (
                <Empty icon={Mail} title={L("لا توجد طلبات رسائل", "No message requests")} body={L("الرسائل من أشخاص لا تتابعهم تظهر هنا أولًا.", "Messages from people you do not follow show up here first.")} />
              ) : (
                <Empty
                  icon={Mail}
                  title={L("لا توجد محادثات بعد", "No conversations yet")}
                  body={L("فعّل استقبال الرسائل واكتشف أعضاء مجتمعك.", "Enable messages and discover members of your communities.")}
                  action={t.members}
                  href="/members"
                />
              )}
            </Loadable>
          </div>
        </div>
        <div className="message-thread">
          {id ? (
            thread.state === "loading" || thread.state === "idle" ? (
              <p className="muted msg-state" role="status">{t.loading}</p>
            ) : meta ? (
              <>
                <header>
                  <Link className="msg-back" to={tab === "requests" ? "/messages?tab=requests" : "/messages"} aria-label={L("العودة إلى المحادثات", "Back to conversations")}>
                    <ArrowUpLeft size={17} aria-hidden="true" />
                  </Link>
                  <span className="avatar" aria-hidden="true">{meta.other?.name?.charAt(0)}</span>
                  <h2 className="msg-title" tabIndex={-1} ref={headingRef} dir="auto">{meta.other?.name}</h2>
                  <span className="msg-actions">
                    <button type="button" className="button button-outline" onClick={() => { setReason(""); setDialog({ kind: "report" }); }}>
                      {L("إبلاغ", "Report")}
                    </button>
                    <button type="button" className="button button-outline" onClick={() => setDialog({ kind: "block" })}>
                      {L("حظر", "Block")}
                    </button>
                    <button type="button" className="icon-btn" onClick={loadLatest} aria-label={t.retry}>
                      <RefreshCcw size={17} aria-hidden="true" />
                    </button>
                  </span>
                </header>
                {cannotWrite && (
                  <div className="msg-request-bar" role="region" aria-label={L("طلب مراسلة", "Message request")}>
                    <p>{L(`${meta.other?.name} لا تتابعه. هل تريد قبول المحادثة؟ لن يعرف المرسل أنك قرأت الرسالة.`, `You do not follow ${meta.other?.name}. Accept this conversation? They will not see that you read it.`)}</p>
                    <button type="button" className="button button-accent" disabled={busy} onClick={() => answer("accept")}>{L("قبول", "Accept")}</button>
                    <button type="button" className="button button-outline" disabled={busy} onClick={() => answer("decline")}>{L("رفض", "Decline")}</button>
                  </div>
                )}
                {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable log must be reachable by keyboard */}
                <div className="message-scroll" ref={scrollRef} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions" aria-label={L("الرسائل", "Messages")} tabIndex={0}>
                  {thread.more && (
                    <button type="button" className="button button-outline load-older" onClick={loadOlder} disabled={loadingOlder}>
                      {L("تحميل رسائل أقدم", "Load older messages")}
                    </button>
                  )}
                  {items.length ? (
                    items.map((m) => (
                      <Bubble
                        key={m.id}
                        m={m}
                        mine={m.SenderId === user.id}
                        seen={m.id === seenId}
                        L={L}
                        errorText={sendError[m.clientId]}
                        onRetry={retry}
                        onDiscard={discard}
                        onOpenImage={(img) => setDialog({ kind: "image", img })}
                      />
                    ))
                  ) : (
                    <p className="muted">{L("ابدأ محادثة مهنية واضحة ومحترمة.", "Start a thoughtful professional conversation.")}</p>
                  )}
                </div>
                <div className="msg-typing" role="status" aria-live="polite">
                  {typing && (
                    <>
                      <span className="msg-dots" aria-hidden="true"><i /><i /><i /></span>
                      {L(`${meta.other?.name} يكتب...`, `${meta.other?.name} is typing...`)}
                    </>
                  )}
                </div>
                {!cannotWrite && (
                  <form onSubmit={send} className="message-compose">
                    {uploads.length > 0 && (
                      <ul className="msg-uploads" aria-label={L("الصور المرفقة", "Attached images")}>
                        {uploads.map((u) => (
                          <li key={u.key}>
                            <img src={u.preview} alt="" width="56" height="56" />
                            <input
                              className="msg-alt"
                              maxLength="300"
                              value={u.alt}
                              onChange={(e) => setUploads((x) => x.map((y) => (y.key === u.key ? { ...y, alt: e.target.value } : y)))}
                              placeholder={L("وصف الصورة (اختياري)", "Describe the image (optional)")}
                              aria-label={L("وصف الصورة (اختياري)", "Describe the image (optional)")}
                            />
                            {u.status === "uploading" && <span className="muted" role="status">{L("جارٍ الرفع", "Uploading")}</span>}
                            <button type="button" className="icon-btn" onClick={() => removeUpload(u)} aria-label={L("إزالة الصورة", "Remove image")}>
                              <X size={15} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="msg-compose-row">
                      <label className="icon-btn msg-attach" title={L("إرفاق صور", "Attach photos")}>
                        <ImagePlus size={18} aria-hidden="true" />
                        <span className="sr-only">{L("إرفاق صور", "Attach photos")}</span>
                        <input type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" onChange={pickImages} disabled={uploads.length >= MAX_IMAGES} />
                      </label>
                      <input
                        ref={composeRef}
                        maxLength="2000"
                        value={draft}
                        onChange={onDraft}
                        dir="auto"
                        placeholder={L("اكتب رسالتك...", "Write your message...")}
                        aria-label={L("اكتب رسالتك", "Write your message")}
                      />
                      <button className="button button-accent" disabled={uploads.some((u) => u.status === "uploading")}>
                        {L("إرسال", "Send")}
                        <Send size={17} aria-hidden="true" />
                      </button>
                    </div>
                  </form>
                )}
              </>
            ) : (
              <Empty title={L("المحادثة غير متاحة", "Conversation unavailable")} />
            )
          ) : (
            <Empty icon={Mail} title={L("اختر محادثة", "Choose a conversation")} body={L("الرسائل تظهر بعد موافقة الطرفين ووجود مجتمع مشترك.", "Messages require consent and a shared community.")} />
          )}
        </div>
      </div>
      {dialog?.kind === "block" && (
        <Modal title={L("حظر هذا العضو؟", "Block this member?")} titleId="msg-block-title" onClose={() => setDialog(null)}>
          <p>{L("لن يتمكن أي منكما من مراسلة الآخر، وستُزال المتابعة بينكما.", "Neither of you will be able to message the other, and any follows between you are removed.")}</p>
          <div className="msg-dialog-actions">
            <button type="button" className="button" disabled={busy} onClick={block}>{L("حظر", "Block")}</button>
            <button type="button" className="button button-outline" onClick={() => setDialog(null)}>{L("إلغاء", "Cancel")}</button>
          </div>
        </Modal>
      )}
      {dialog?.kind === "report" && (
        <Modal title={L("إبلاغ عن هذه المحادثة", "Report this conversation")} titleId="msg-report-title" initialFocusRef={reasonRef} onClose={() => setDialog(null)}>
          <form onSubmit={report}>
            <label>
              {L("ما المشكلة؟ (8 أحرف على الأقل)", "What is wrong? (at least 8 characters)")}
              <textarea required minLength="8" maxLength="400" value={reason} onChange={(e) => setReason(e.target.value)} dir="auto" ref={reasonRef} />
            </label>
            <div className="msg-dialog-actions">
              <button className="button" disabled={busy || reason.trim().length < 8}>{L("إرسال البلاغ", "Send report")}</button>
              <button type="button" className="button button-outline" onClick={() => setDialog(null)}>{L("إلغاء", "Cancel")}</button>
            </div>
          </form>
        </Modal>
      )}
      {dialog?.kind === "image" && (
        <Modal title={L("صورة", "Image")} titleId="msg-image-title" onClose={() => setDialog(null)}>
          <img className="msg-full" src={dialog.img.url} alt={dialog.img.alt || ""} width={dialog.img.width || undefined} height={dialog.img.height || undefined} />
          <div className="msg-dialog-actions">
            <button type="button" className="button button-outline" onClick={() => setDialog(null)}>{L("إغلاق", "Close")}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
