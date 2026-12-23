import { useParams, Link } from "react-router-dom";
import React, { useState, useEffect } from "react";
import { ArrowUpLeft, Mail, RefreshCcw, Send } from "lucide-react";
import { useApp, useText, api } from "../core.jsx";
import { useData, AppHeading, Loadable, stateOf, Empty } from "./common.jsx";

export function MessagesPage() {
  const { id } = useParams(),
    { user, setToast } = useApp();
  const [t, L] = useText();
  const { onLive } = useApp();
  const [refresh, setRefresh] = useState(0),
    [body, setBody] = useState(""),
    [sending, setSending] = useState(false),
    [older, setOlder] = useState([]),
    [olderCursor, setOlderCursor] = useState(undefined),
    [loadingOlder, setLoadingOlder] = useState(false);
  const list = useData("/messages", refresh),
    thread = useData(id ? `/messages/${id}` : null, refresh);
  // Live: refresh the list on any message/read event, and the open thread
  // when the event belongs to it.
  useEffect(
    () =>
      onLive((kind, data) => {
        if (kind === "message" || kind === "read") setRefresh((x) => x + 1);
      }),
    [id],
  );
  useEffect(() => {
    setOlder([]);
    setOlderCursor(undefined);
  }, [id]);
  const cursor = olderCursor === undefined ? thread.data?.nextBefore : olderCursor;
  async function loadOlder() {
    if (!cursor) return;
    setLoadingOlder(true);
    try {
      const p = await api(`/messages/${id}?before=${encodeURIComponent(cursor)}`);
      setOlder((x) => [...p.items, ...x]);
      setOlderCursor(p.nextBefore || null);
    } catch (e) {
      setToast(e.message);
    } finally {
      setLoadingOlder(false);
    }
  }
  async function send(e) {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    try {
      await api(`/messages/${id}`, {
        method: "POST",
        body: JSON.stringify({ body }),
      });
      setBody("");
      setRefresh((x) => x + 1);
    } catch (e) {
      setToast(
        {
          messaging_unavailable: L("المراسلة غير متاحة مع هذا العضو", "Messaging is not available with this member"),
          invalid_message: L("اكتب رسالة أولًا", "Write a message first"),
          email_verification_required: L("وثّق بريدك لإرسال الرسائل", "Verify your email to send messages"),
        }[e.message] || e.message,
      );
    } finally {
      setSending(false);
    }
  }
  const unreadHere = list.data?.items?.find((c) => c.id === id)?.unread || 0;
  useEffect(() => {
    if (id)
      api(`/messages/${id}/read`, { method: "PATCH" }).catch(() => {});
  }, [id, unreadHere]);
  const shown = [...older, ...(thread.data?.items || [])];
  const scrollRef = React.useRef(null);
  const lastId = thread.data?.items?.at(-1)?.id;
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId]);
  return (
    <>
      <AppHeading
        eyebrow={L("تواصل بوضوح", "STAY CONNECTED")}
        title={L("الرسائل", "Messages")}
        description={L(
          "محادثات بين أعضاء وافقوا على التواصل داخل مجتمع مشترك.",
          "Conversations between opted-in members of a shared community.",
        )}
      />
      <div className="messages-layout">
        <div className="message-list">
          <h2>{L("المحادثات", "Conversations")}</h2>
          <Loadable {...stateOf(list)}>
            {list.data?.items?.length ? (
              list.data.items.map((c) => (
                <Link
                  className={`message-peer ${id === c.id ? "active" : ""}`}
                  to={`/messages/${c.id}`}
                  key={c.id}
                >
                  <span className="avatar">{c.other?.name?.charAt(0)}</span>
                  <span>
                    <strong dir="auto">{c.other?.name}</strong>
                    {c.lastMessage && (
                      <small className="message-preview">
                        {c.lastMessage.mine ? L("أنت: ", "You: ") : ""}
                        <bdi>{c.lastMessage.body}</bdi>
                      </small>
                    )}
                    <small>{new Date(c.updatedAt).toLocaleString()}</small>
                  </span>
                  {c.unread > 0 ? (
                    <span
                      className="unread-badge"
                      aria-label={L(`${c.unread} غير مقروءة`, `${c.unread} unread`)}
                    >
                      {c.unread}
                    </span>
                  ) : (
                    <ArrowUpLeft size={15} />
                  )}
                </Link>
              ))
            ) : (
              <Empty
                icon={Mail}
                title={L("لا توجد محادثات بعد", "No conversations yet")}
                body={L(
                  "فعّل استقبال الرسائل واكتشف أعضاء مجتمعك.",
                  "Enable messages and discover members of your communities.",
                )}
                action={t.members}
                href="/members"
              />
            )}
          </Loadable>
        </div>
        <div className="message-thread">
          {id ? (
            <Loadable {...stateOf(thread)}>
              {thread.data?.items ? (
                <>
                  <header>
                    <span className="avatar">
                      {thread.data.other?.name?.charAt(0)}
                    </span>
                    <strong dir="auto">{thread.data.other?.name}</strong>
                    <button
                      className="icon-btn"
                      onClick={() => setRefresh((x) => x + 1)}
                      aria-label={t.retry}
                    >
                      <RefreshCcw size={17} />
                    </button>
                  </header>
                  <div className="message-scroll" ref={scrollRef}>
                    {cursor && (
                      <button
                        type="button"
                        className="button button-outline load-older"
                        onClick={loadOlder}
                        disabled={loadingOlder}
                      >
                        {L("تحميل رسائل أقدم", "Load older messages")}
                      </button>
                    )}
                    {shown.length ? (
                      shown.map((m) => (
                        <div
                          key={m.id}
                          className={`message-bubble ${m.SenderId === user.id ? "mine" : ""}`}
                        >
                          <p dir="auto">{m.body}</p>
                          <small>
                            {new Date(m.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </small>
                        </div>
                      ))
                    ) : (
                      <p className="muted">
                        {L(
                          "ابدأ محادثة مهنية واضحة ومحترمة.",
                          "Start a thoughtful professional conversation.",
                        )}
                      </p>
                    )}
                  </div>
                  <form onSubmit={send} className="message-compose">
                    <input
                      required
                      maxLength="2000"
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      placeholder={L("اكتب رسالتك...", "Write your message...")}
                    />
                    <button className="button button-accent" disabled={sending}>
                      {L("إرسال", "Send")}
                      <Send size={17} />
                    </button>
                  </form>
                </>
              ) : (
                <Empty
                  title={L("المحادثة غير متاحة", "Conversation unavailable")}
                />
              )}
            </Loadable>
          ) : (
            <Empty
              icon={Mail}
              title={L("اختر محادثة", "Choose a conversation")}
              body={L(
                "الرسائل تظهر بعد موافقة الطرفين ووجود مجتمع مشترك.",
                "Messages require consent and a shared community.",
              )}
            />
          )}
        </div>
      </div>
    </>
  );
}
