// Invite friends (spec section 10, feature 47): the member's personal link,
// copy and WhatsApp share, and counts. /join?ref=CODE keeps the code for sign-up.
// The reward is a counter and a profile badge: no money, no plan change.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useState } from "react";
import { Navigate, useLocation, Link } from "react-router-dom";
import { Copy, Share2, UserPlus } from "lucide-react";
import { api, useApp, useText } from "../core.jsx";
import { useData, AppHeading } from "./common.jsx";
import "../styles/account-growth.css";

export const REF_KEY = "usam-ref";
const CODE_RE = /^[A-Za-z0-9_-]{8,24}$/;

// A visitor arrives from a shared link: remember the code, then go to sign up.
export function JoinPage() {
  const { search } = useLocation();
  const ref = new URLSearchParams(search).get("ref") || "";
  if (CODE_RE.test(ref)) {
    try {
      localStorage.setItem(REF_KEY, ref);
    } catch {
      /* storage blocked: sign-up still works without the code */
    }
  }
  return <Navigate to="/signup" replace />;
}

export function InvitePage() {
  const { setToast } = useApp();
  const [, L] = useText();
  const [tick, setTick] = useState(0);
  const { data, error } = useData("/referrals/me", tick);
  const [busy, setBusy] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(data.link);
      setToast(L("تم نسخ الرابط", "Link copied"));
    } catch {
      setToast(L("انسخ الرابط يدويًا من المربع.", "Copy the link by hand from the box."));
    }
  }
  async function revoke() {
    if (busy) return;
    setBusy(true);
    try {
      await api("/referrals/me/revoke", { method: "POST", body: "{}" });
      setTick((x) => x + 1);
      setToast(L("أُلغي الرابط القديم وأُنشئ رابط جديد", "The old link was cancelled and a new one created"));
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function visibility(visible) {
    try {
      await api("/referrals/me/visibility", { method: "PATCH", body: JSON.stringify({ visible }) });
      setTick((x) => x + 1);
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <main className="invite-page" data-testid="invite-page">
      <AppHeading title={L("ادعُ أصدقاءك", "Invite friends")} />
      {error === "feature_disabled" && <p role="status">{L("الدعوات متوقفة مؤقتًا.", "Invitations are paused for now.")}</p>}
      {error && error !== "feature_disabled" && <p role="alert">{L("تعذّر التحميل. حاول مرة أخرى.", "Could not load this. Try again.")}</p>}
      {data && (
        <>
          <p>
            {L(
              "شارك رابطك الشخصي. عندما ينضم عضو جديد ويوثّق بريده يزداد عدّاد «الأعضاء المدعوّون» وتظهر شارة على ملفك. لا توجد مكافآت مالية.",
              "Share your personal link. When a new member joins and verifies their email, your “Invited members” counter goes up and a badge appears on your profile. There are no cash rewards.",
            )}
          </p>
          <code className="invite-link" dir="ltr" data-testid="invite-link">
            {data.link}
          </code>
          <div className="invite-actions">
            <button className="button button-accent" type="button" onClick={copy}>
              <Copy size={16} aria-hidden="true" /> {L("نسخ الرابط", "Copy link")}
            </button>
            <a className="button button-outline" href={data.whatsappUrl} target="_blank" rel="noopener noreferrer">
              <Share2 size={16} aria-hidden="true" /> {L("مشاركة عبر واتساب", "Share on WhatsApp")}
            </a>
            <button className="button button-outline" type="button" onClick={revoke} disabled={busy}>
              {L("إلغاء الرابط وإنشاء جديد", "Cancel link and make a new one")}
            </button>
          </div>
          <p className="invite-count" data-testid="invite-count">
            <UserPlus size={18} aria-hidden="true" /> {L("الأعضاء المدعوّون: ", "Invited members: ")}
            <strong>{data.invited}</strong>
            {data.pending > 0 && (
              <small>
                {" "}
                · {L(`${data.pending} بانتظار توثيق البريد`, `${data.pending} waiting for email verification`)}
              </small>
            )}
          </p>
          <small>
            {L(
              `الحد اليومي ${data.dailyCap} دعوة محتسبة. لا نُظهر لك أسماء المدعوّين إلا من اختار ذلك.`,
              `Up to ${data.dailyCap} counted invites per day. You only see the names of people who chose to show them.`,
            )}
          </small>
          {data.named.length > 0 && (
            <ul>
              {data.named.map((p) => (
                <li key={p.username}>
                  <Link to={`/members/${p.username}`}>{p.name}</Link>
                </li>
              ))}
            </ul>
          )}
          {data.referredBy.exists && (
            <label className="toggle-row">
              <input type="checkbox" checked={data.referredBy.nameVisible} onChange={(e) => visibility(e.target.checked)} />
              <span>
                <strong>{L("اسمح لمن دعاني برؤية اسمي", "Let the person who invited me see my name")}</strong>
                <small>{L("بدون ذلك يرى فقط أن عضوًا جديدًا انضم.", "Without this they only see that a new member joined.")}</small>
              </span>
            </label>
          )}
        </>
      )}
    </main>
  );
}

// A link card for Settings -> Account.
export function InviteLinkCard() {
  const [, L] = useText();
  return (
    <div className="settings-form">
      <h2>{L("ادعُ أصدقاءك", "Invite friends")}</h2>
      <p>{L("رابط دعوة شخصي وعدّاد للأعضاء المدعوّين.", "A personal invite link and a count of invited members.")}</p>
      <Link className="button button-outline" to="/invite">
        {L("افتح صفحة الدعوة", "Open the invite page")}
      </Link>
    </div>
  );
}

// Shown on the sign-up page when a valid invite code was kept.
export function InvitedNote() {
  const [, L] = useText();
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let code = "";
    try {
      code = localStorage.getItem(REF_KEY) || "";
    } catch {
      return;
    }
    if (!CODE_RE.test(code)) return;
    api(`/referrals/code/${code}`)
      .then((r) => setOk(!!r.valid))
      .catch(() => {});
  }, []);
  return ok ? <p className="auth-invited" role="status">{L("وصلتَ عبر دعوة من أحد الأعضاء.", "You arrived through a member's invitation.")}</p> : null;
}
