import React, { useState, useEffect } from "react";
import { CheckCircle2, Mail, LockKeyhole, ShieldCheck, LogOut, ArrowUpLeft, AlertCircle } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useText, PREVIEW_MODE, useApp, api, endSession, tooManyText } from "../core.jsx";
import { AppHeading, ProfileEditForm, AvatarCard, useData, Loadable, stateOf, moderationWhere, useMorePages, loadMoreRow } from "./common.jsx";

export function SettingsPage() {
  const [t, L] = useText();
  return (
    <>
      <AppHeading
        eyebrow={L("حسابك", "YOUR ACCOUNT")}
        title={t.settings}
        description={L(
          "تحكم في معلوماتك وظهور ملفك الشخصي.",
          "Control your information and profile visibility.",
        )}
      />
      <ProfileEditForm />
      {!PREVIEW_MODE && <AvatarCard />}
      {!PREVIEW_MODE && <EmailVerificationCard />}
      {!PREVIEW_MODE && <ChangePasswordCard />}
      {!PREVIEW_MODE && <MfaCard />}
      {!PREVIEW_MODE && <SessionsCard />}
      {!PREVIEW_MODE && <MyModerationCard />}
      {!PREVIEW_MODE && <BlockedMembersCard />}
      {!PREVIEW_MODE && <DataPrivacyCard />}
    </>
  );
}
// --- Settings: email verification status + resend ------------------------
function EmailVerificationCard() {
  const { user, setToast } = useApp();
  const [, L] = useText();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  if (user.emailVerified) {
    return (
      <div className="settings-form security-box">
        <h2>{L("البريد الإلكتروني", "Email")}</h2>
        <p className="verified-badge">
          <CheckCircle2 size={16} />
          {L("بريدك الإلكتروني مُوثّق", "Your email is verified")}
        </p>
      </div>
    );
  }
  async function resend() {
    setBusy(true);
    try {
      await api("/auth/resend-verification", { method: "POST" });
      setSent(true);
      setToast(L("أرسلنا رابط التوثيق", "We sent a verification link"));
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="settings-form security-box warn-box">
      <h2>{L("وثّق بريدك الإلكتروني", "Verify your email")}</h2>
      <p>
        {L(
          "بعض الميزات تتطلب توثيق البريد الإلكتروني. تحقق من بريدك أو أعد إرسال الرابط.",
          "Some features require a verified email. Check your inbox or resend the link.",
        )}
      </p>
      <button className="button button-accent" onClick={resend} disabled={busy || sent}>
        {sent
          ? L("تم الإرسال", "Sent")
          : L("أعد إرسال رابط التوثيق", "Resend verification link")}
        <Mail size={16} />
      </button>
    </div>
  );
}
// --- Settings: change password -------------------------------------------
function ChangePasswordCard() {
  const { setToast, user } = useApp();
  const [, L] = useText();
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (form.newPassword !== form.confirm)
      return setToast(L("كلمتا المرور غير متطابقتين", "Passwords do not match"));
    setBusy(true);
    try {
      await api("/users/me/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: form.currentPassword,
          newPassword: form.newPassword,
        }),
      });
      setForm({ currentPassword: "", newPassword: "", confirm: "" });
      setToast(L("تم تغيير كلمة المرور", "Password changed"));
    } catch (e) {
      setToast(
        {
          invalid_current_password: L("كلمة المرور الحالية غير صحيحة", "Current password is incorrect"),
          weak_password: L("كلمة المرور ضعيفة (١٠ أحرف وأرقام)", "Weak password (10+ chars, letters & digits)"),
          password_unchanged: L("اختر كلمة مرور مختلفة", "Choose a different password"),
        }[e.message] || e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  if (user && user.hasPassword === false)
    return (
      <div className="settings-form security-box">
        <h2>{L("كلمة المرور", "Password")}</h2>
        <p>
          {L(
            "تسجّل الدخول عبر Google. لإضافة كلمة مرور لحسابك استخدم رابط إعادة التعيين المرسل لبريدك.",
            "You sign in with Google. To add a password, use the reset link we email you.",
          )}
        </p>
        <Link className="button button-outline" to="/forgot-password">
          {L("أرسل رابط تعيين كلمة المرور", "Email me a set-password link")}
        </Link>
      </div>
    );
  return (
    <form className="settings-form security-box" onSubmit={submit}>
      <h2>{L("كلمة المرور", "Password")}</h2>
      <label>
        {L("كلمة المرور الحالية", "Current password")}
        <input
          type="password"
          required
          value={form.currentPassword}
          onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
        />
      </label>
      <div className="form-columns">
        <label>
          {L("كلمة المرور الجديدة", "New password")}
          <input
            type="password"
            required
            minLength="10"
            value={form.newPassword}
            onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
          />
        </label>
        <label>
          {L("تأكيد كلمة المرور", "Confirm password")}
          <input
            type="password"
            required
            minLength="10"
            value={form.confirm}
            onChange={(e) => setForm({ ...form, confirm: e.target.value })}
          />
        </label>
      </div>
      <button className="button button-accent" disabled={busy}>
        {L("تحديث كلمة المرور", "Update password")}
        <LockKeyhole size={16} />
      </button>
    </form>
  );
}
// --- Settings: two-factor authentication (TOTP) --------------------------
function MfaCard() {
  const { setToast, user, setUser } = useApp();
  const [, L] = useText();
  const [refresh, setRefresh] = useState(0);
  const { data: status } = useData("/auth/mfa/status", refresh);
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const errText = (m) =>
    ({
      invalid_mfa_code: L("الرمز غير صحيح", "That code is not valid"),
      invalid_credentials: L("كلمة المرور غير صحيحة", "Wrong password"),
      mfa_required_for_role: L(
        "حسابك يتطلب التحقق بخطوتين ولا يمكن إيقافه",
        "Your role requires two-factor and it cannot be turned off",
      ),
      mfa_unavailable: L(
        "التحقق بخطوتين غير مفعّل على الخادم",
        "Two-factor is not enabled on this server",
      ),
    })[m] || m;
  async function run(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setToast(errText(e.message));
    } finally {
      setBusy(false);
    }
  }
  const startSetup = () =>
    run(async () => setSetup(await api("/auth/mfa/setup", { method: "POST", body: "{}" })));
  const enable = () =>
    run(async () => {
      const r = await api("/auth/mfa/enable", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      setCodes(r.recoveryCodes);
      setSetup(null);
      setCode("");
      setUser({ ...user, mfaEnabled: true });
      setRefresh((x) => x + 1);
      setToast(L("تم تفعيل التحقق بخطوتين", "Two-factor enabled"));
    });
  const disable = () =>
    run(async () => {
      await api("/auth/mfa/disable", {
        method: "POST",
        body: JSON.stringify({ password, code }),
      });
      setPassword("");
      setCode("");
      setCodes(null);
      setUser({ ...user, mfaEnabled: false });
      setRefresh((x) => x + 1);
      setToast(L("تم إيقاف التحقق بخطوتين", "Two-factor turned off"));
    });
  const regen = () =>
    run(async () => {
      const r = await api("/auth/mfa/recovery-codes", {
        method: "POST",
        body: JSON.stringify({ password, code }),
      });
      setCodes(r.recoveryCodes);
      setPassword("");
      setCode("");
      setRefresh((x) => x + 1);
    });
  if (status && status.available === false && !status.enabled) return null;
  return (
    <div className="settings-form security-box">
      <h2>{L("التحقق بخطوتين", "Two-factor authentication")}</h2>
      {status?.required && !status.enabled && (
        <p className="warn-box">
          {L(
            "دورك يتطلب تفعيل التحقق بخطوتين للوصول إلى أدوات الإدارة.",
            "Your role requires two-factor to use admin tools.",
          )}
        </p>
      )}
      {!status?.enabled && !setup && (
        <>
          <p>
            {L(
              "أضف طبقة حماية بتطبيق مصادقة (Google Authenticator أو Microsoft Authenticator أو Authy).",
              "Add a second step with an authenticator app (Google Authenticator, Microsoft Authenticator or Authy).",
            )}
          </p>
          <button className="button button-accent" type="button" onClick={startSetup} disabled={busy}>
            {L("ابدأ الإعداد", "Start setup")}
            <ShieldCheck size={16} />
          </button>
        </>
      )}
      {setup && (
        <>
          <p>
            {L(
              "أضف هذا المفتاح في تطبيق المصادقة (إدخال يدوي، نوع: قائم على الوقت) ثم أدخل الرمز المكوّن من ٦ أرقام.",
              "Add this key in your authenticator app (manual entry, time-based), then enter the 6-digit code.",
            )}
          </p>
          <code dir="ltr" className="mfa-secret">{setup.secret}</code>
          <a className="text-link" href={setup.otpauthUrl}>
            {L("افتح في تطبيق المصادقة", "Open in authenticator app")}
          </a>
          <label>
            {L("رمز التحقق", "Verification code")}
            <input
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength="6"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button className="button button-accent" type="button" onClick={enable} disabled={busy || code.length !== 6}>
            {L("تفعيل", "Enable")}
          </button>
        </>
      )}
      {codes && (
        <div className="warn-box">
          <strong>
            {L(
              "رموز الاسترداد — احفظها الآن، لن تظهر مرة أخرى:",
              "Recovery codes — save them now, they are shown only once:",
            )}
          </strong>
          <pre dir="ltr" className="mfa-codes">{codes.join("\n")}</pre>
        </div>
      )}
      {status?.enabled && (
        <>
          <p>
            {L("التحقق بخطوتين مفعّل.", "Two-factor is on.")}{" "}
            {L("رموز الاسترداد المتبقية: ", "Recovery codes left: ")}
            {status.recoveryCodesLeft}
          </p>
          <div className="form-columns">
            <label>
              {L("كلمة المرور", "Password")}
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>
              {L("رمز من التطبيق أو رمز استرداد", "App code or recovery code")}
              <input dir="ltr" autoComplete="one-time-code" maxLength="32" value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
          </div>
          <div className="form-columns">
            <button className="button button-outline" type="button" onClick={regen} disabled={busy || !password || !code}>
              {L("رموز استرداد جديدة", "New recovery codes")}
            </button>
            {!status.required && (
              <button className="button button-outline" type="button" onClick={disable} disabled={busy || !password || !code}>
                {L("إيقاف التحقق بخطوتين", "Turn off two-factor")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
// --- Settings: active sessions / devices ---------------------------------
function SessionsCard() {
  const [, L] = useText();
  const { setToast } = useApp();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, stale, updatedAt } = useData("/users/me/sessions", refresh);
  async function revoke(id) {
    try {
      await api(`/users/me/sessions/${id}`, { method: "DELETE" });
      setRefresh((x) => x + 1);
      setToast(L("تم إنهاء الجلسة", "Session ended"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="settings-form security-box">
      <h2>{L("الجلسات والأجهزة", "Sessions & devices")}</h2>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={() => setRefresh((x) => x + 1)}>
        <div className="sessions-list">
          {data?.items?.map((s) => (
            <div className="session-row" key={s.id}>
              <div>
                <strong>
                  {s.userAgent?.slice(0, 60) || L("جهاز غير معروف", "Unknown device")}
                  {s.current && (
                    <span className="session-current">
                      {" "}
                      · {L("الجلسة الحالية", "This device")}
                    </span>
                  )}
                </strong>
                <small>
                  {s.ip} · {new Date(s.lastSeenAt || s.createdAt).toLocaleString()}
                </small>
              </div>
              {!s.current && (
                <button className="button button-outline" onClick={() => revoke(s.id)}>
                  {L("إنهاء", "End")}
                </button>
              )}
            </div>
          ))}
        </div>
      </Loadable>
      <button
        className="button button-outline"
        onClick={() => endSession("/auth/logout-all")}
      >
        {L("تسجيل الخروج من كل الأجهزة", "Sign out on all devices")}
        <LogOut size={17} />
      </button>
    </div>
  );
}
function MyModerationCard() {
  const [, L] = useText();
  const { lang, setToast } = useApp();
  const [refresh, setRefresh] = useState(0);
  const mine = useData("/me/moderation", refresh);
  const [writing, setWriting] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const linked = new URLSearchParams(window.location.search).get("tab") === "moderation";
  const headRef = React.useRef(null);
  const items = mine.data?.items || [];
  useEffect(() => {
    if (linked && !mine.loading) headRef.current?.focus();
  }, [linked, mine.loading]);
  if (!linked && !mine.loading && !items.length) return null;
  const when = (iso) => new Date(iso).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
  async function appeal(e, a) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api(`/me/moderation/${a.id}/appeal`, { method: "POST", body: JSON.stringify({ message }) });
      setWriting(null);
      setMessage("");
      setRefresh((x) => x + 1);
      setToast(L("أُرسل اعتراضك. سيراجعه مشرف آخر.", "Your appeal is sent. Another moderator will review it."));
    } catch (err) {
      setToast({
        kind: "error",
        text:
          {
            appeal_exists: L("أرسلت اعتراضًا على هذا الإجراء من قبل.", "You already appealed this action."),
            not_active: L("انتهى هذا الإجراء.", "This action has ended."),
            message_too_short: L("اكتب 20 حرفًا على الأقل.", "Write at least 20 characters."),
            too_many_requests: tooManyText(L),
          }[err.message] || L("تعذّر الإرسال. حاول مرة أخرى.", "Could not send. Try again."),
      });
    } finally {
      setBusy(false);
    }
  }
  const appealState = (ap) =>
    ({
      pending: L("الاعتراض قيد المراجعة", "Appeal under review"),
      upheld: L("رُفض الاعتراض", "Appeal declined"),
      lifted: L("قُبل الاعتراض", "Appeal accepted"),
    })[ap.status];
  return (
    <section className="settings-form security-box" id="moderation" aria-labelledby="my-moderation-title">
      <h2 id="my-moderation-title" tabIndex={-1} ref={headRef}>
        {L("الكتم والحظر", "Mutes and bans")}
      </h2>
      <Loadable {...stateOf(mine)}>
        {items.length ? (
          <ul className="moderation-list">
            {items.map((a) => (
              <li key={a.id} className={`moderation-row${a.active ? " is-active" : ""}`}>
                <div>
                  <strong>
                    {a.kind === "ban" ? L("حظر من", "Banned from") : L("كتم في", "Muted in")} {moderationWhere(a, L, lang)}
                  </strong>
                  <small>
                    {a.active
                      ? a.endsAt
                        ? `${L("ينتهي", "Ends")} ${when(a.endsAt)}`
                        : L("بدون تاريخ انتهاء", "No end date")
                      : a.liftedAt
                        ? `${L("رُفع", "Lifted")} ${when(a.liftedAt)}`
                        : L("انتهى", "Ended")}
                  </small>
                  <p>
                    {L("السبب", "Reason")}: <bdi dir="auto">{a.reason}</bdi>
                  </p>
                  {a.appeal && (
                    <p className="muted">
                      {appealState(a.appeal)}
                      {a.appeal.decisionNote ? (
                        <>
                          {" · "}
                          <bdi dir="auto">{a.appeal.decisionNote}</bdi>
                        </>
                      ) : null}
                    </p>
                  )}
                </div>
                {a.active && !a.appeal && writing !== a.id && (
                  <button className="button button-outline" onClick={() => setWriting(a.id)}>
                    {L("اعترض", "Appeal")}
                  </button>
                )}
                {writing === a.id && (
                  <form className="moderation-appeal" onSubmit={(e) => appeal(e, a)}>
                    <label>
                      {L("لماذا يجب رفع هذا الإجراء؟", "Why should this be lifted?")}
                      <textarea
                        dir="auto"
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        minLength={20}
                        maxLength={2000}
                        required
                      />
                    </label>
                    <small className="muted">{L("20 حرفًا على الأقل. اعتراض واحد لكل إجراء.", "At least 20 characters. One appeal per action.")}</small>
                    <div className="form-actions">
                      <button className="button button-accent" type="submit" disabled={busy || message.trim().length < 20} aria-disabled={busy || message.trim().length < 20}>
                        {L("أرسل الاعتراض", "Send appeal")}
                      </button>
                      <button className="button button-outline" type="button" onClick={() => setWriting(null)}>
                        {L("إلغاء", "Cancel")}
                      </button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{L("لا يوجد كتم أو حظر على حسابك.", "Your account has no mute or ban.")}</p>
        )}
      </Loadable>
    </section>
  );
}
function BlockedMembersCard() {
  const [, L] = useText();
  const { setToast } = useApp();
  const [refresh, setRefresh] = useState(0);
  const blocks = useData("/me/blocks", refresh);
  const { loading, error, stale, updatedAt } = blocks;
  const list = useMorePages("/me/blocks", blocks.data, refresh);
  async function unblock(id) {
    try {
      await api(`/members/${id}/block`, { method: "DELETE" });
      setRefresh((x) => x + 1);
      setToast(L("تم إلغاء الحظر", "Member unblocked"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="settings-form security-box">
      <h2>{L("الأعضاء المحظورون", "Blocked members")}</h2>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={() => setRefresh((x) => x + 1)}>
        {list.items.length ? (
          <>
          <div className="sessions-list">
            {list.items.map((b) => (
              <div className="session-row" key={b.id}>
                <div>
                  <strong dir="auto">{b.name}</strong>
                  <small>@{b.username}</small>
                </div>
                <button className="button button-outline" onClick={() => unblock(b.id)}>
                  {L("إلغاء الحظر", "Unblock")}
                </button>
              </div>
            ))}
          </div>
          {loadMoreRow(list, L)}
          </>
        ) : (
          <p className="muted">
            {L("لا يوجد أعضاء محظورون.", "You have not blocked anyone.")}
          </p>
        )}
      </Loadable>
    </div>
  );
}
// --- Settings: data export + account deletion ----------------------------
function DataPrivacyCard() {
  const { setToast } = useApp();
  const navigate = useNavigate();
  const [, L] = useText();
  const [busy, setBusy] = useState(false);
  async function exportData() {
    try {
      const data = await api("/users/me/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "usam-data-export.json";
      a.click();
      URL.revokeObjectURL(url);
      setToast(L("تم تنزيل بياناتك", "Your data was downloaded"));
    } catch (e) {
      setToast(e.message);
    }
  }
  const { user } = useApp();
  const [deleting, setDeleting] = useState(false);
  const [del, setDel] = useState({ confirm: "", password: "", mfaCode: "", deleteContent: false });
  async function deleteAccount(e) {
    e.preventDefault();
    if (del.confirm !== "DELETE") return;
    setBusy(true);
    try {
      await api("/users/me", {
        method: "DELETE",
        body: JSON.stringify(del),
      });
      setToast(L("تم حذف الحساب", "Account deleted"));
      navigate("/");
      location.reload();
    } catch (e) {
      setToast(
        {
          invalid_current_password: L("كلمة المرور غير صحيحة", "Wrong password"),
          invalid_mfa_code: L("رمز التحقق غير صحيح", "Wrong two-factor code"),
          confirmation_required: L("اكتب DELETE للتأكيد", "Type DELETE to confirm"),
          reauthentication_required: L(
            "سجّل الخروج ثم الدخول عبر Google مرة أخرى، ثم احذف الحساب خلال ١٥ دقيقة.",
            "Sign out and back in with Google, then delete within 15 minutes.",
          ),
        }[e.message] || e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="settings-form security-box">
      <h2>{L("البيانات والخصوصية", "Data & privacy")}</h2>
      <p>
        {L(
          "نزّل نسخة من بياناتك، أو احذف حسابك نهائيًا.",
          "Download a copy of your data, or permanently delete your account.",
        )}
      </p>
      <div className="form-columns">
        <button className="button button-outline" onClick={exportData}>
          {L("تنزيل بياناتي", "Export my data")}
          <ArrowUpLeft size={16} />
        </button>
        <button
          className="button button-danger"
          type="button"
          onClick={() => setDeleting((x) => !x)}
          disabled={busy}
        >
          {L("حذف الحساب", "Delete account")}
          <AlertCircle size={16} />
        </button>
      </div>
      {deleting && (
        <form className="danger-zone" onSubmit={deleteAccount}>
          <p>
            {L(
              "سيُحذف ملفك وجلساتك وعلاقاتك فورًا، وتُلغى اشتراكاتك وتسجيلاتك. تبقى سجلات الدفع لأغراض محاسبية.",
              "Your profile, sessions and connections are removed immediately, and your plans and registrations are cancelled. Payment records are kept for accounting.",
            )}
          </p>
          {user?.hasPassword === false ? (
            <p className="muted">
              {L(
                "للتأكيد، يجب أن تكون قد سجّلت الدخول عبر Google خلال آخر ١٥ دقيقة.",
                "To confirm, you must have signed in with Google within the last 15 minutes.",
              )}
            </p>
          ) : (
            <label>
              {L("كلمة المرور", "Password")}
              <input
                type="password"
                required
                autoComplete="current-password"
                value={del.password}
                onChange={(e) => setDel({ ...del, password: e.target.value })}
              />
            </label>
          )}
          {user?.mfaEnabled && (
            <label>
              {L("رمز التحقق بخطوتين", "Two-factor code")}
              <input
                dir="ltr"
                required
                autoComplete="one-time-code"
                value={del.mfaCode}
                onChange={(e) => setDel({ ...del, mfaCode: e.target.value })}
              />
            </label>
          )}
          <label className="check-row">
            <input
              type="checkbox"
              checked={del.deleteContent}
              onChange={(e) => setDel({ ...del, deleteContent: e.target.checked })}
            />
            {L(
              "احذف أيضًا منشوراتي وتعليقاتي وصوري",
              "Also remove my posts, comments and images",
            )}
          </label>
          <label>
            {L("اكتب DELETE للتأكيد", "Type DELETE to confirm")}
            <input
              dir="ltr"
              required
              value={del.confirm}
              onChange={(e) => setDel({ ...del, confirm: e.target.value })}
            />
          </label>
          <button
            className="button button-danger"
            disabled={busy || del.confirm !== "DELETE" || (user?.hasPassword !== false && !del.password)}
          >
            {L("احذف حسابي نهائيًا", "Permanently delete my account")}
          </button>
        </form>
      )}
    </div>
  );
}
