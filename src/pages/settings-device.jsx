// Settings cards that belong to this device: web push and "Install the app".
// Nothing here asks the browser for anything until the person clicks.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useState } from "react";
import { Bell, Download } from "lucide-react";
import { api, useApp, useText } from "../core.jsx";
import { useData } from "./common.jsx";
import "../styles/account-growth.css";

const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function keyBytes(b64u) {
  const pad = "=".repeat((4 - (b64u.length % 4)) % 4);
  const raw = atob((b64u + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const current = async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  return { reg, sub: reg ? await reg.pushManager.getSubscription() : null };
};

// Hidden while push is off on the server (keys missing or flag off).
export function PushCard() {
  const { setToast } = useApp();
  const [, L] = useText();
  const cfg = useData("/push/config").data;
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const supported = pushSupported();
  const denied = supported && Notification.permission === "denied";
  useEffect(() => {
    if (!supported || !cfg?.enabled) return;
    current().then(({ sub }) => setOn(!!sub)).catch(() => {});
  }, [supported, cfg?.enabled]);
  if (!cfg?.enabled) return null;
  async function turnOn() {
    setBusy(true);
    setNote("");
    try {
      // The permission prompt appears here, after the click, and only here.
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setNote(L("لم يُسمح بالإشعارات في المتصفح.", "Notifications were not allowed in the browser."));
        return;
      }
      const { reg } = await current();
      if (!reg) {
        setNote(L("الإشعارات تعمل من الموقع الرسمي (HTTPS) بعد تحميله بالكامل.", "Push works on the official HTTPS site once it has fully loaded."));
        return;
      }
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.publicKey) }));
      await api("/push/subscriptions", { method: "POST", body: JSON.stringify(sub.toJSON()) });
      setOn(true);
      setToast(L("تم تفعيل الإشعارات على هذا الجهاز", "Push is on for this device"));
    } catch (e) {
      setNote(e.message === "push_disabled" ? L("الإشعارات غير مفعّلة على الخادم.", "Push is not enabled on the server.") : L("تعذّر التفعيل. حاول مرة أخرى.", "Could not turn it on. Try again."));
    } finally {
      setBusy(false);
    }
  }
  async function turnOff() {
    setBusy(true);
    try {
      const { sub } = await current();
      if (sub) {
        await api("/push/subscriptions", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
        await sub.unsubscribe();
      }
      setOn(false);
      setToast(L("تم إيقاف الإشعارات على هذا الجهاز", "Push is off for this device"));
    } finally {
      setBusy(false);
    }
  }
  async function test() {
    setBusy(true);
    try {
      const r = await api("/push/test", { method: "POST", body: "{}" });
      setNote(r.sent ? L("أُرسل إشعار تجريبي.", "A test notification was sent.") : L("لا توجد أجهزة لإرسال الإشعار إليها.", "No device to send it to."));
    } catch (e) {
      setNote(e.message === "too_many_requests" ? L("حاول بعد ساعة.", "Try again in an hour.") : L("تعذّر الإرسال.", "Could not send it."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="settings-form push-card" data-testid="push-card">
      <h2>{L("إشعارات على هذا الجهاز", "Push on this device")}</h2>
      {!supported ? (
        <p>{L("هذا المتصفح لا يدعم الإشعارات.", "This browser does not support push notifications.")}</p>
      ) : (
        <>
          <p>
            {L(
              "نرسل تنبيهًا قصيرًا دون نص رسائلك. يمكنك إيقافه في أي وقت.",
              "We send a short alert without the text of your messages. You can turn it off at any time.",
            )}
          </p>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={on}
              disabled={busy || denied}
              onChange={(e) => (e.target.checked ? turnOn() : turnOff())}
            />
            <span>
              <strong>{L("تفعيل الإشعارات على هذا الجهاز", "Turn on push for this device")}</strong>
              {denied && <small>{L("المتصفح يمنع الإشعارات لهذا الموقع. غيّر ذلك من إعدادات الموقع في المتصفح.", "The browser blocks notifications for this site. Change it in the browser's site settings.")}</small>}
            </span>
          </label>
          {on && (
            <button className="button button-outline" type="button" onClick={test} disabled={busy}>
              <Bell size={16} aria-hidden="true" /> {L("إرسال إشعار تجريبي", "Send a test")}
            </button>
          )}
          {note && <p role="status">{note}</p>}
        </>
      )}
    </div>
  );
}

// Hidden where the browser never offers installation (or the app is installed).
export function InstallCard() {
  const [, L] = useText();
  const [ready, setReady] = useState(!!window.__installPrompt);
  useEffect(() => {
    const on = () => setReady(!!window.__installPrompt);
    window.addEventListener("usam:install-ready", on);
    return () => window.removeEventListener("usam:install-ready", on);
  }, []);
  if (!ready) return null;
  async function install() {
    const p = window.__installPrompt;
    if (!p) return;
    window.__installPrompt = null;
    setReady(false);
    await p.prompt();
  }
  return (
    <div className="settings-form install-card" data-testid="install-card">
      <h2>{L("ثبّت التطبيق", "Install the app")}</h2>
      <p>{L("افتح USAM من شاشتك الرئيسية كأي تطبيق.", "Open USAM from your home screen like any app.")}</p>
      <button className="button button-accent" type="button" onClick={install}>
        <Download size={16} aria-hidden="true" /> {L("تثبيت", "Install")}
      </button>
    </div>
  );
}
