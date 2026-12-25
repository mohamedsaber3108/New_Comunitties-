// Settings -> Security: passkeys. Adding or removing one asks for the password
// (and the authenticator code when two-factor is on). The browser library is
// loaded only when a button is pressed.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { KeyRound } from "lucide-react";
import { api, useApp, useText } from "../core.jsx";
import { useData } from "./common.jsx";
import "../styles/account-growth.css";

const fmt = (d, lang) => (d ? new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-US", { dateStyle: "medium" }).format(new Date(d)) : "");

export function PasskeysCard() {
  const { setToast, lang, user, setUser } = useApp();
  const [, L] = useText();
  const [tick, setTick] = useState(0);
  const { data } = useData("/auth/passkeys", tick);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [renameTo, setRenameTo] = useState("");
  const [supported, setSupported] = useState(true);
  React.useEffect(() => {
    import("../account/passkeyClient.js").then((m) => setSupported(m.passkeysSupported()));
  }, []);
  const err = (m) =>
    ({
      invalid_credentials: L("كلمة المرور غير صحيحة", "Wrong password"),
      invalid_mfa_code: L("رمز التحقق غير صحيح", "That code is not valid"),
      invalid_passkey: L("تعذّر التحقق من مفتاح المرور", "The passkey could not be verified"),
      passkey_exists: L("هذا المفتاح مضاف من قبل", "That passkey is already added"),
      passkey_limit: L("وصلت إلى الحد الأقصى من مفاتيح المرور (10)", "You reached the limit of 10 passkeys"),
      last_sign_in_method: L("هذا آخر طريقة لتسجيل دخولك. أضف كلمة مرور أو اربط Google أولًا.", "This is your only way to sign in. Add a password or link Google first."),
      mfa_required_for_role: L("دورك يتطلب خطوة تحقق ثانية، فلا يمكن حذف آخر مفتاح.", "Your role needs a second factor, so the last passkey cannot be removed."),
      passkey_required: L("أكّد بمفتاح المرور الحالي.", "Confirm with your existing passkey."),
    })[m] || m;
  async function run(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      const c = await import("../account/passkeyClient.js");
      // Closing the browser sheet is not an error.
      if (!c.wasCancelled(e)) setToast(err(e.message));
    } finally {
      setBusy(false);
    }
  }
  // Password (accounts that have one) + code (two-factor on). Accounts with no password confirm with a passkey.
  const stepUp = async (c) => {
    const body = {};
    if (data?.needsPassword) body.password = password;
    else if (items.length) body.passkey = await c.assertWithPasskey();
    if (data?.totpEnabled && code) body.code = code;
    return body;
  };
  const items = data?.items || [];
  const add = () =>
    run(async () => {
      const c = await import("../account/passkeyClient.js");
      await c.registerPasskey(await stepUp(c), name.trim() || undefined);
      setPassword("");
      setCode("");
      setName("");
      setUser({ ...user, passkeyCount: items.length + 1 });
      setTick((x) => x + 1);
      setToast(L("تمت إضافة مفتاح المرور", "Passkey added"));
    });
  const remove = (p) =>
    run(async () => {
      const c = await import("../account/passkeyClient.js");
      await api(`/auth/passkeys/${p.id}`, { method: "DELETE", body: JSON.stringify(await stepUp(c)) });
      setPassword("");
      setCode("");
      setUser({ ...user, passkeyCount: Math.max(0, items.length - 1) });
      setTick((x) => x + 1);
      setToast(L("تم حذف مفتاح المرور", "Passkey removed"));
    });
  const rename = (p) =>
    run(async () => {
      await api(`/auth/passkeys/${p.id}`, { method: "PATCH", body: JSON.stringify({ name: renameTo }) });
      setRenaming(null);
      setTick((x) => x + 1);
    });
  const needsStep = data?.needsPassword || data?.totpEnabled;
  return (
    <div className="settings-form security-box" data-testid="passkeys-card">
      <h2>{L("مفاتيح المرور (Passkeys)", "Passkeys")}</h2>
      <p>
        {L(
          "سجّل الدخول ببصمتك أو رمز هاتفك دون كتابة كلمة مرور. يبقى تسجيل الدخول بكلمة المرور متاحًا.",
          "Sign in with your fingerprint, face or device PIN instead of typing a password. Password sign-in stays available.",
        )}
      </p>
      {!supported && <p className="warn-box">{L("هذا المتصفح أو الجهاز لا يدعم مفاتيح المرور.", "This browser or device does not support passkeys.")}</p>}
      {items.length > 0 && (
        <ul className="passkey-list">
          {items.map((p) => (
            <li className="passkey-item" key={p.id}>
              {renaming === p.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    rename(p);
                  }}
                >
                  <label>
                    {L("اسم الجهاز", "Name")}
                    <input value={renameTo} maxLength={60} required onChange={(e) => setRenameTo(e.target.value)} />
                  </label>
                  <div className="passkey-actions">
                    <button className="button button-accent" disabled={busy}>
                      {L("حفظ", "Save")}
                    </button>
                    <button className="button button-outline" type="button" onClick={() => setRenaming(null)}>
                      {L("إلغاء", "Cancel")}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div>
                    <strong>{p.name}</strong>
                    <small>
                      {L("أُضيف ", "Added ")}
                      {fmt(p.createdAt, lang)}
                      {p.lastUsedAt ? ` · ${L("آخر استخدام ", "last used ")}${fmt(p.lastUsedAt, lang)}` : ""}
                    </small>
                  </div>
                  <div className="passkey-actions">
                    <button className="button button-outline" type="button" onClick={() => (setRenaming(p.id), setRenameTo(p.name))}>
                      {L("إعادة تسمية", "Rename")}
                    </button>
                    <button className="button button-outline" type="button" disabled={busy || (needsStep && data?.needsPassword && !password)} onClick={() => remove(p)}>
                      {L("حذف", "Remove")}
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {supported && (
        <div className="passkey-form">
          {needsStep && (
            <div className="form-columns">
              {data?.needsPassword && (
                <label>
                  {L("كلمة المرور للتأكيد", "Password to confirm")}
                  <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </label>
              )}
              {data?.totpEnabled && (
                <label>
                  {L("رمز التطبيق أو رمز استرداد", "App code or recovery code")}
                  <input dir="ltr" autoComplete="one-time-code" maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} />
                </label>
              )}
            </div>
          )}
          <label>
            {L("اسم لهذا الجهاز (اختياري)", "A name for this device (optional)")}
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="button button-accent" type="button" onClick={add} disabled={busy || items.length >= (data?.max || 10) || (data?.needsPassword && !password) || (data?.totpEnabled && !code)}>
            <KeyRound size={16} aria-hidden="true" /> {L("إضافة مفتاح مرور", "Add a passkey")}
          </button>
        </div>
      )}
      <p>
        {L(
          "إن فقدت جهازك: سجّل الدخول بكلمة المرور (ورموز الاسترداد إن فعّلت التحقق بخطوتين) ثم احذف المفتاح.",
          "If you lose the device: sign in with your password (and a recovery code if two-factor is on), then remove the passkey.",
        )}
      </p>
    </div>
  );
}
