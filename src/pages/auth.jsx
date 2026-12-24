// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState, useEffect } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { safeReturnPath, landingFor } from "../auth/authFlow.js";
import { AuthBackLinks, SignedInPanel } from "../auth/AuthParts.jsx";
import { LottieStage } from "../motion/LottieStage.jsx";
import { Parallax } from "../motion/Parallax.jsx";
import { AlertCircle, ArrowUpLeft, CheckCircle2 } from "lucide-react";
import { useApp, useText, PREVIEW_MODE, api, tooManyText, Brand, endSession, personaData } from "../core.jsx";
import { useData } from "./common.jsx";
import { InvitedNote, REF_KEY } from "./invite.jsx";
import "../styles/account-growth.css";

export function Auth({ mode = "login" }) {
  const { user, ready, setUser, onboarding, setOnboarding, setToast } = useApp();
  const [t, L] = useText();
  const [form, setForm] = useState({
      name: "",
      email: "",
      password: "",
      persona: "launchpad",
      location: "",
      mfaCode: "",
    }),
    [error, setError] = useState(""),
    [needMfa, setNeedMfa] = useState(false),
    [sent, setSent] = useState(false),
    [busy, setBusy] = useState(false),
    // True once a sign-in from this form succeeded: the page is leaving, so
    // the "already signed in" panel must not flash in between.
    [leaving, setLeaving] = useState(false);
  const navigate = useNavigate(),
    location = useLocation();
  const signup = mode === "signup";
  const prompt = location.state?.protectedPage
    ? L("سجّل الدخول للمتابعة إلى هذه المساحة.", "Sign in to continue to this space.")
    : "";
  // Where to go after signing in: the page the visitor came from, never an
  // auth page (the reset page passes itself as "from"). Only a same-site
  // path: one leading "/", no "//", and no backslash or control character
  // (browsers read "/\\host" like "//host"). It is also sent as the Google
  // next= value, which the server checks again (server/google.js).
  const from = location.state?.from;
  const nextPath = safeReturnPath(from);
  // Already signed in: no automatic redirect. The page offers Continue and
  // Sign out. Only a successful submit() navigates by itself.
  // Google sign-in is offered only when the server has it configured.
  const providers = useData("/auth/providers", 0, !PREVIEW_MODE).data;
  const oauthError = new URLSearchParams(location.search).get("error");
  useEffect(() => {
    if (!oauthError) return;
    setError(
      {
        google_cancelled: L("أُلغي تسجيل الدخول عبر Google", "Google sign-in was cancelled"),
        google_email_unverified: L("بريد Google غير موثّق", "Your Google email is not verified"),
        google_link_unverified_account: L(
          "هذا البريد مسجّل عندنا ولم يُوثَّق بعد. سجّل الدخول بكلمة السر ووثّق بريدك أولًا.",
          "This email already has an account that is not verified. Sign in with your password and verify your email first.",
        ),
        mfa_password_login_required: L(
          "حسابك محمي بالتحقق بخطوتين؛ سجّل الدخول بكلمة المرور والرمز.",
          "Your account uses two-factor; sign in with your password and code.",
        ),
        account_suspended: L("الحساب موقوف", "This account is suspended"),
        account_deleted: L("الحساب محذوف", "This account was deleted"),
        registration_unavailable: L("إنشاء الحسابات متوقف مؤقتًا", "Registration is temporarily unavailable"),
      }[oauthError] || L("تعذّر تسجيل الدخول عبر Google", "Google sign-in failed"),
    );
  }, [oauthError]);
  const googleHref = `/api/v1/auth/google/start?next=${encodeURIComponent(nextPath)}`;
  // Passkeys: the browser code is loaded only on the sign-in page, after first paint.
  const [passkeys, setPasskeys] = useState(false);
  const done = (result) => {
    setLeaving(true);
    setUser(result.user);
    setOnboarding(result.onboarding || null);
    setToast(L("أهلًا بعودتك", "Welcome back"));
    navigate(landingFor(result.user, from, result.onboarding), { replace: true });
  };
  useEffect(() => {
    if (signup || PREVIEW_MODE) return undefined;
    let live = true;
    import("../account/passkeyClient.js").then(async (c) => {
      if (!live || !c.passkeysSupported()) return;
      setPasskeys(true);
      // Autofill: the browser lists my passkeys in the email field; no popup.
      if (await c.conditionalAvailable()) {
        try {
          const r = await c.passkeyLogin({ conditional: true });
          if (live) done(r);
        } catch {
          /* cancelled or not used: the password form is still there */
        }
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per page mode
  }, [signup]);
  async function passkeySignIn() {
    setError("");
    setBusy(true);
    try {
      const c = await import("../account/passkeyClient.js");
      done(await c.passkeyLogin());
    } catch (e) {
      const c = await import("../account/passkeyClient.js");
      setError(
        c.wasCancelled(e)
          ? L("لم يكتمل الدخول بمفتاح المرور. يمكنك الدخول بكلمة المرور.", "Passkey sign-in did not finish. You can sign in with your password.")
          : L("تعذّر الدخول بمفتاح المرور. يمكنك الدخول بكلمة المرور.", "Passkey sign-in failed. You can sign in with your password."),
      );
    } finally {
      setBusy(false);
    }
  }
  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const endpoint = PREVIEW_MODE
        ? "/auth/local"
        : signup
          ? "/auth/signup"
          : "/auth/login";
      // A kept invite code goes along with sign-up only.
      let ref;
      if (signup) {
        try {
          ref = localStorage.getItem(REF_KEY) || undefined;
        } catch {
          ref = undefined;
        }
      }
      const result = await api(endpoint, {
        method: "POST",
        body: JSON.stringify(ref ? { ...form, ref } : form),
      });
      if (signup && ref) {
        try {
          localStorage.removeItem(REF_KEY);
        } catch {
          /* ignore */
        }
      }
      if (result?.next === "check_email") {
        // Same reply for new and existing addresses (no email enumeration).
        // "verify" when the site sends a verification mail, else "signin".
        setSent(result.emailVerification === false ? "signin" : "verify");
        return;
      }
      setLeaving(true);
      setUser(result.user);
      setOnboarding(result.onboarding || null);
      setToast(
        signup || PREVIEW_MODE
          ? L("مرحبًا بك في USAM Communities", "Welcome to USAM Communities")
          : L("أهلًا بعودتك", "Welcome back"),
      );
      navigate(landingFor(result.user, from, result.onboarding), { replace: true });
    } catch (e) {
      if (e.message === "mfa_required") setNeedMfa(true);
      setError(
        {
          mfa_required: L(
            "أدخل رمز التحقق من تطبيق المصادقة (أو رمز استرداد).",
            "Enter the code from your authenticator app (or a recovery code).",
          ),
          invalid_mfa_code: L(
            "رمز التحقق غير صحيح أو مستخدم من قبل",
            "That code is wrong or was already used",
          ),
          passkey_required: L(
            "حسابك يستخدم مفتاح مرور؛ اضغط «الدخول بمفتاح مرور».",
            "Your account uses a passkey. Use “Sign in with a passkey”.",
          ),
          invalid_passkey: L(
            "تعذّر التحقق من مفتاح المرور. يمكنك الدخول بكلمة المرور.",
            "The passkey could not be verified. You can sign in with your password.",
          ),
          invalid_credentials: L(
            "بيانات الدخول غير صحيحة",
            "Incorrect email or password",
          ),
          account_suspended: L("هذا الحساب موقوف", "This account is suspended"),
          account_deleted: L("هذا الحساب محذوف", "This account was deleted"),
          account_locked: L(
            "محاولات كثيرة؛ حاول بعد ١٥ دقيقة",
            "Too many attempts; try again in 15 minutes",
          ),
          invalid_signup: L(
            "راجع البيانات؛ كلمة المرور ١٠ أحرف على الأقل",
            "Check your details; password needs at least 10 characters",
          ),
          registration_unavailable: L(
            "إنشاء الحسابات متوقف مؤقتًا",
            "Registration is temporarily unavailable",
          ),
          origin_rejected: L(
            "تعذّر التحقق من مصدر الطلب. افتح الموقع من العنوان الرسمي وأعد المحاولة.",
            "We could not verify where this request came from. Open the site from its official address and try again.",
          ),
          too_many_requests: tooManyText(L),
          sign_in_required: L("سجّل الدخول أولًا.", "Sign in first."),
        }[e.message] || t.error,
      );
    } finally {
      setBusy(false);
    }
  }
  const signedInPanel = ready && user && !leaving;
  if (!ready || leaving)
    return (
      <div className="auth-page" role="main">
        <div className="auth-loading">{t.loading}</div>
      </div>
    );
  return (
    <div className="auth-page" role="main">
      <div className="auth-panel">
        <div className="auth-top">
          <Brand />
          <AuthBackLinks L={L} />
        </div>
        {signedInPanel ? (
          <SignedInPanel
            user={user}
            L={L}
            busy={busy}
            onContinue={() => navigate(landingFor(user, from, onboarding), { replace: true })}
            onSignOut={() => {
              setBusy(true);
              endSession("/auth/logout");
            }}
          />
        ) : (
        <div className="auth-form">
          <span className="eyebrow">
            <span className="eyebrow-line" />
            USAM COMMUNITIES
          </span>
          <h1>
            {PREVIEW_MODE
              ? L("ابدأ مساحتك المهنية.", "Start your professional space.")
              : signup
                ? L("ابدأ من هنا.", "Start here.")
                : L("أهلًا بعودتك.", "Welcome back.")}
          </h1>
          <p>
            {prompt ||
              L(
                "ملف واحد، وأربع مساحات تفتح لك أبوابًا جديدة.",
                "One profile. Four spaces for what comes next.",
              )}
          </p>
          {sent && (
            <div className="auth-sent" role="status" data-testid="signup-check-email">
              <LottieStage name="success" size={56} className="auth-sent-mark" />
              <p>
                {sent === "signin"
                  ? L(
                      "تم. سجّل الدخول الآن بالبريد وكلمة المرور. إذا كان لديك حساب بهذا البريد من قبل، فسجّل الدخول بكلمة مرورك القديمة أو أعد تعيينها.",
                      "Done. Sign in now with your email and password. If you already had an account with this address, sign in with your old password or reset it.",
                    )
                  : L(
                      "تحقّق من بريدك الإلكتروني لتكمل. إذا كان لديك حساب بهذا البريد، فسجّل الدخول أو أعد تعيين كلمة المرور.",
                      "Check your email to continue. If you already have an account with this address, sign in or reset your password.",
                    )}
              </p>
              <p>
                <Link className="button button-dark" to="/login" state={location.state}>
                  {L("تسجيل الدخول", "Sign in")}
                </Link>{" "}
                <Link className="text-link" to="/forgot-password">
                  {L("نسيت كلمة المرور؟", "Forgot your password?")}
                </Link>
              </p>
            </div>
          )}
          {signup && !PREVIEW_MODE && <InvitedNote />}
          <form onSubmit={submit} hidden={sent}>
            {(signup || PREVIEW_MODE) && (
              <label>
                {L("الاسم الكامل", "Full name")}
                <input
                  required
                  minLength="2"
                  maxLength="100"
                  autoComplete="name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={L("اسمك الكامل", "Your full name")}
                />
              </label>
            )}
            {!PREVIEW_MODE && (
              <>
                <label>
                  {L("البريد الإلكتروني", "Email address")}
                  <input
                    required
                    type="email"
                    autoComplete={signup ? "email" : "username webauthn"}
                    dir="ltr"
                    value={form.email}
                    onChange={(e) =>
                      setForm({ ...form, email: e.target.value })
                    }
                    placeholder="you@example.com"
                  />
                </label>
                <label>
                  {L("كلمة المرور", "Password")}
                  <input
                    required
                    type="password"
                    minLength={signup ? 10 : 1}
                    autoComplete={signup ? "new-password" : "current-password"}
                    value={form.password}
                    onChange={(e) =>
                      setForm({ ...form, password: e.target.value })
                    }
                    placeholder={
                      signup
                        ? L("١٠ أحرف على الأقل", "At least 10 characters")
                        : "••••••••••"
                    }
                  />
                </label>
                {needMfa && !signup && (
                  <label>
                    {L("رمز التحقق بخطوتين", "Two-factor code")}
                    <input
                      required
                      autoFocus
                      dir="ltr"
                      inputMode="text"
                      autoComplete="one-time-code"
                      maxLength="32"
                      value={form.mfaCode}
                      onChange={(e) =>
                        setForm({ ...form, mfaCode: e.target.value })
                      }
                      placeholder="123456"
                    />
                  </label>
                )}
              </>
            )}
            {(signup || PREVIEW_MODE) && (
              <>
                <label>
                  {L("أقرب مجال لك", "Your starting space")}
                  <select
                    value={form.persona}
                    onChange={(e) =>
                      setForm({ ...form, persona: e.target.value })
                    }
                  >
                    {personaData.map((x) => (
                      <option key={x.slug} value={x.slug}>
                        {x.name} — {L(x.ar, x.en)}
                      </option>
                    ))}
                  </select>
                </label>
                {PREVIEW_MODE && (
                  <label>
                    {L("المدينة أو الدولة", "City or country")}
                    <input
                      maxLength="100"
                      value={form.location}
                      onChange={(e) =>
                        setForm({ ...form, location: e.target.value })
                      }
                      placeholder={L("مثال: القاهرة", "Example: Cairo")}
                    />
                  </label>
                )}
              </>
            )}
            {error && (
              <div className="form-error usam-shake" role="alert" key={error}>
                <AlertCircle size={17} />
                {error}
              </div>
            )}
            <button
              className="button button-accent auth-submit"
              disabled={busy}
            >
              {busy
                ? t.loading
                : PREVIEW_MODE
                  ? L("أنشئ مساحتي", "Create my space")
                  : signup
                    ? t.signup
                    : t.login}
              <ArrowUpLeft size={18} />
            </button>
          </form>
          {!PREVIEW_MODE && !signup && passkeys && (
            <div className="passkey-login">
              <button className="button button-outline" type="button" onClick={passkeySignIn} disabled={busy} data-testid="passkey-signin">
                {L("الدخول بمفتاح مرور", "Sign in with a passkey")}
              </button>
              <p>{L("أو استخدم البريد وكلمة المرور أعلاه.", "Or use your email and password above.")}</p>
            </div>
          )}
          {!PREVIEW_MODE && providers?.google && (
            <>
              <div className="auth-divider">
                <span>{L("أو", "or")}</span>
              </div>
              {/* A plain link: the server answers with a redirect to Google. */}
              <a className="button button-outline auth-google" href={googleHref}>
                <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                  <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                  <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                  <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
                </svg>
                {L("المتابعة باستخدام Google", "Continue with Google")}
              </a>
            </>
          )}
          {!PREVIEW_MODE && !signup && (
            <div className="auth-switch">
              <Link to="/forgot-password">
                {L("نسيت كلمة المرور؟", "Forgot your password?")}
              </Link>
            </div>
          )}
          {!PREVIEW_MODE && (
            <div className="auth-switch">
              {signup
                ? L("عندك حساب بالفعل؟", "Already have an account?")
                : L("جديد هنا؟", "New here?")}{" "}
              <Link to={signup ? "/login" : "/signup"} state={location.state}>
                {signup ? t.login : t.signup}
              </Link>
            </div>
          )}
          <p className="auth-legal">
            {PREVIEW_MODE
              ? L(
                  "تُحفظ هذه المساحة على جهازك الحالي. يمكنك تصفح المحتوى والمشاركة والتسجيل في الفعاليات مباشرة.",
                  "This space is saved on your current device. You can browse, post and register for events immediately.",
                )
              : L(
                  "باستخدام المنصة، توافق على قواعد المجتمع وسياسة الخصوصية.",
                  "By using the platform, you agree to its community guidelines and privacy policy.",
                )}
          </p>
        </div>
        )}
      </div>
      <div className="auth-art">
        {/* Motion PR 6a: the same slow mesh as the landing hero. */}
        <div className="hero-mesh auth-mesh" aria-hidden="true">
          <span className="mesh-blob mesh-a" />
          <span className="mesh-blob mesh-b" />
          <span className="mesh-blob mesh-c" />
          <span className="mesh-grain" />
        </div>
        <div className="auth-art-ring" />
        <Parallax className="auth-art-content">
          <span>✳</span>
          <h2>
            {L(
              "مساحة للأفكار التي لا تنمو وحدها.",
              "Good ideas grow together.",
            )}
          </h2>
          <p>
            {L(
              "أشخاص، معرفة، وفرص في مكان واحد.",
              "People, knowledge and opportunity in one place.",
            )}
          </p>
          <div className="auth-art-names">
            LaunchPad <i /> FreelanceSpace <i /> HR Connect <i /> StudentZone
          </div>
        </Parallax>
      </div>
    </div>
  );
}
export function ForgotPasswordPage() {
  const [t, L] = useText();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/auth/password/forgot", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
    } catch {
      // Deliberately ignored: the backend always returns 200 here to avoid
      // leaking which emails have accounts. Any network error still shows
      // the same confirmation so behavior can't be used to enumerate users.
    } finally {
      setSent(true);
      setBusy(false);
    }
  }
  return (
    <div className="auth-page" role="main">
      <div className="auth-panel">
        <div className="auth-top">
          <Brand />
          <AuthBackLinks L={L} home={false} />
          <Link to="/login" className="text-link auth-home-link">
            {L("العودة لتسجيل الدخول", "Back to sign in")}
            <ArrowUpLeft size={16} />
          </Link>
        </div>
        <div className="auth-form">
          <span className="eyebrow">
            <span className="eyebrow-line" />
            USAM COMMUNITIES
          </span>
          <h1>{L("استعد الوصول لحسابك.", "Recover your account.")}</h1>
          <p>
            {L(
              "أدخل بريدك الإلكتروني وسنرسل رابطًا لإعادة تعيين كلمة المرور إذا وُجد حساب مطابق.",
              "Enter your email and we'll send a password reset link if a matching account exists.",
            )}
          </p>
          {sent ? (
            <div className="form-error" role="status" style={{ background: "var(--soft)", color: "var(--accent-dark)" }}>
              <CheckCircle2 size={17} />
              {L(
                "إذا وُجد حساب بهذا البريد، ستصلك رسالة بخطوات إعادة التعيين.",
                "If an account exists for that email, a reset link is on its way.",
              )}
            </div>
          ) : (
            <form onSubmit={submit}>
              <label>
                {L("البريد الإلكتروني", "Email")}
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <button className="button button-accent auth-submit" disabled={busy}>
                {busy ? t.loading : L("أرسل رابط الاستعادة", "Send reset link")}
                <ArrowUpLeft size={18} />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
export function ResetPasswordPage() {
  const [t, L] = useText();
  const navigate = useNavigate();
  const token = new URLSearchParams(useLocation().search).get("token") || "";
  const [form, setForm] = useState({ password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setError("");
    if (form.password !== form.confirm) {
      setError(L("كلمتا المرور غير متطابقتين", "Passwords do not match"));
      return;
    }
    setBusy(true);
    try {
      await api("/auth/password/reset", {
        method: "POST",
        body: JSON.stringify({ token, password: form.password }),
      });
      navigate("/login", {
        state: { from: "/reset-password" },
        replace: true,
      });
    } catch (e) {
      setError(
        {
          invalid_or_expired_token: L(
            "الرابط غير صالح أو منتهي الصلاحية. اطلب رابطًا جديدًا.",
            "This link is invalid or expired. Request a new one.",
          ),
          weak_password: L(
            "كلمة المرور ضعيفة (١٠ أحرف على الأقل، حروف وأرقام)",
            "Weak password (10+ chars, letters & digits)",
          ),
        }[e.message] || t.error,
      );
    } finally {
      setBusy(false);
    }
  }
  if (!token) {
    return (
      <div className="not-found">
        <span>!</span>
        <h1>{L("رابط إعادة التعيين غير مكتمل.", "This reset link is incomplete.")}</h1>
        <Link to="/forgot-password" className="button button-accent">
          {L("اطلب رابطًا جديدًا", "Request a new link")}
          <ArrowUpLeft size={17} />
        </Link>
      </div>
    );
  }
  return (
    <div className="auth-page" role="main">
      <div className="auth-panel">
        <div className="auth-top">
          <Brand />
          <AuthBackLinks L={L} />
        </div>
        <div className="auth-form">
          <span className="eyebrow">
            <span className="eyebrow-line" />
            USAM COMMUNITIES
          </span>
          <h1>{L("عيّن كلمة مرور جديدة.", "Set a new password.")}</h1>
          <form onSubmit={submit}>
            <label>
              {L("كلمة المرور الجديدة", "New password")}
              <input
                type="password"
                required
                minLength="10"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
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
            {error && (
              <div className="form-error" role="alert">
                <AlertCircle size={17} />
                {error}
              </div>
            )}
            <button className="button button-accent auth-submit" disabled={busy}>
              {busy ? t.loading : L("تحديث كلمة المرور", "Update password")}
              <ArrowUpLeft size={18} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
export function VerifyEmailPage() {
  const [t, L] = useText();
  const { user, setUser } = useApp();
  const token = new URLSearchParams(useLocation().search).get("token") || "";
  const [state, setState] = useState("checking"); // checking | ok | error
  useEffect(() => {
    if (!token) {
      setState("error");
      return;
    }
    api(`/auth/verify-email/${token}`)
      .then(() => {
        setState("ok");
        if (user) setUser({ ...user, emailVerified: true });
      })
      .catch(() => setState("error"));
  }, [token]);
  return (
    <div className="not-found">
      {state === "checking" && (
        <>
          <span>…</span>
          <h1>{L("جارٍ توثيق بريدك الإلكتروني…", "Verifying your email…")}</h1>
        </>
      )}
      {state === "ok" && (
        <>
          <span>✓</span>
          <h1>{L("تم توثيق بريدك الإلكتروني.", "Your email is verified.")}</h1>
          <Link to={user ? "/home" : "/login"} className="button button-accent">
            {user ? t.dashboard : t.login}
            <ArrowUpLeft size={17} />
          </Link>
        </>
      )}
      {state === "error" && (
        <>
          <span>!</span>
          <h1>
            {L(
              "رابط التوثيق غير صالح أو منتهي الصلاحية.",
              "This verification link is invalid or expired.",
            )}
          </h1>
          <Link to="/settings" className="button button-accent">
            {L("أعد الإرسال من الإعدادات", "Resend from settings")}
            <ArrowUpLeft size={17} />
          </Link>
        </>
      )}
    </div>
  );
}
