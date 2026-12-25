// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Bell } from "lucide-react";
import { api, useApp, useText } from "../core.jsx";
import { Empty, Loadable, stateOf, useData } from "./common.jsx";
import { SettingsFrame } from "./settings-frame.jsx";
import { PushCard } from "./settings-device.jsx";

// The same preferences the old "Notification preferences" tab of My activity
// saves (GET and PUT /notification-preferences).
function PreferencesForm() {
  const { setToast } = useApp();
  const [, L] = useText();
  const data = useData("/notification-preferences");
  const [edit, setPrefs] = useState(null);
  const prefs = edit || data.data?.item || null;
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api("/notification-preferences", { method: "PUT", body: JSON.stringify(prefs) });
      setToast(L("تم حفظ التفضيلات", "Preferences saved"));
    } catch (err) {
      setToast(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Loadable {...stateOf(data)}>
      {prefs ? (
        <form className="settings-form" onSubmit={save}>
          <h2>{L("كيف تريد استقبال التحديثات؟", "How should updates reach you?")}</h2>
          <label className="toggle-row">
            <input type="checkbox" checked={!!prefs.inApp} onChange={(e) => setPrefs({ ...prefs, inApp: e.target.checked })} />
            <span>
              <strong>{L("داخل المنصة", "In-app notifications")}</strong>
            </span>
          </label>
          <label className="toggle-row">
            <input type="checkbox" checked={!!prefs.email} onChange={(e) => setPrefs({ ...prefs, email: e.target.checked })} />
            <span>
              <strong>{L("إشعارات بالبريد الإلكتروني", "Email notifications")}</strong>
              <small>
                {L(
                  "إن كان الملخص «متوقف» نرسل بريدًا فور حدوث النشاط، وإلا نجمعها في الملخص.",
                  "With the digest set to Off we email you right away; otherwise updates are batched into the digest.",
                )}
              </small>
            </span>
          </label>
          <label className="toggle-row">
            <input type="checkbox" checked={prefs.push !== false} onChange={(e) => setPrefs({ ...prefs, push: e.target.checked })} />
            <span>
              <strong>{L("إشعارات الجهاز (Push)", "Push notifications")}</strong>
              <small>{L("تصل إلى الأجهزة التي فعّلتها أدناه.", "They reach the devices you turned on below.")}</small>
            </span>
          </label>
          <label>
            {L("ملخص الإشعارات", "Digest")}
            <select value={prefs.digest} onChange={(e) => setPrefs({ ...prefs, digest: e.target.value })}>
              <option value="off">{L("متوقف", "Off")}</option>
              <option value="daily">{L("يومي", "Daily")}</option>
              <option value="weekly">{L("أسبوعي", "Weekly")}</option>
            </select>
          </label>
          <button className="button button-accent" disabled={busy}>
            {L("حفظ التفضيلات", "Save preferences")}
          </button>
        </form>
      ) : (
        <Empty icon={Bell} title={L("لا توجد تفضيلات بعد", "No preferences yet")} body={L("حاول مرة أخرى بعد قليل.", "Try again in a moment.")} />
      )}
    </Loadable>
  );
}

export function SettingsNotifications() {
  return (
    <SettingsFrame section="notifications">
      <PreferencesForm />
      <PushCard />
    </SettingsFrame>
  );
}
