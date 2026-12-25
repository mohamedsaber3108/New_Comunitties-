// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useParams, useLocation, useNavigate, Link } from "react-router-dom";
import { useState, useRef, useEffect } from "react";
import { ArrowUpLeft, BadgeCheck, Info, CreditCard } from "lucide-react";
import { useApp, useText, api } from "../core.jsx";
import { LottieStage } from "../motion/LottieStage.jsx";
import { useData, couponErrorText, Loadable, AppHeading, formatEgp, CouponField, Empty } from "./common.jsx";
import { day, dateTime } from "../dates.js";

export function CheckoutPage() {
  const { planCode } = useParams(),
    location = useLocation(),
    navigate = useNavigate(),
    { lang, setToast } = useApp(),
    [t, L] = useText(),
    { data, loading, error } = useData("/plans"),
    [accepted, setAccepted] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    // One key per page visit: a double-click or retry replays the SAME payment
    // instead of creating a second one (server dedupes on this key).
    [idempotencyKey] = useState(() => crypto.randomUUID()),
    [couponInput, setCouponInput] = useState(""),
    [coupon, setCoupon] = useState(null),
    [couponError, setCouponError] = useState(""),
    [checkingCoupon, setCheckingCoupon] = useState(false);
  const cycle =
    new URLSearchParams(location.search).get("cycle") === "monthly"
      ? "monthly"
      : "yearly";
  const plan = data?.items?.find((x) => x.code === planCode);
  async function applyCoupon(e) {
    e.preventDefault();
    if (!couponInput.trim() || !plan) return;
    setCheckingCoupon(true);
    setCouponError("");
    try {
      const q = await api("/coupons/quote", {
        method: "POST",
        body: JSON.stringify({ code: couponInput.trim(), planCode: plan.code, billingCycle: cycle }),
      });
      setCoupon(q);
    } catch (err) {
      setCoupon(null);
      setCouponError(couponErrorText(err.message, L));
    } finally {
      setCheckingCoupon(false);
    }
  }
  async function submit() {
    if (!accepted || !plan) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await api("/subscriptions", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          planCode: plan.code,
          billingCycle: cycle,
          ...(coupon ? { couponCode: coupon.code } : {}),
        }),
      });
      if (result.cancelsAt) {
        // Free was chosen while a paid term runs: the term is kept to its end.
        setToast(
          L(
            `ستبقى عضويتك فعّالة حتى ${day(result.cancelsAt, L)}`,
            `Your membership stays active until ${day(result.cancelsAt, L)}`,
          ),
        );
        navigate("/billing", { replace: true });
        return;
      }
      if (result.status === "active") {
        // A 100% promo code: active immediately, nothing to pay.
        setToast(L("تم تفعيل عضويتك", "Your membership is active"));
        navigate("/billing", { replace: true });
        return;
      }
      // Paid plan with a live provider: send the member to the hosted payment
      // page. Nothing is activated here; only the server (after a verified
      // provider callback) can activate a paid plan.
      if (result.status === "pending_payment" && result.checkout?.checkoutUrl) {
        navigate(result.checkout.checkoutUrl);
        return;
      }
      if (result.status === "pending_payment") {
        setToast(
          result.checkout?.error
            ? L(
                "تعذر فتح صفحة الدفع الآن. جرّب من صفحة الفوترة.",
                "Could not open the payment page right now. Retry from Billing.",
              )
            : L(
                "تم حفظ طلبك. الدفع الإلكتروني غير مفعّل بعد.",
                "Request saved. Online payment is not active yet.",
              ),
        );
      } else {
        setToast(L("تم تفعيل خطتك المجانية", "Your free plan is active"));
      }
      navigate("/billing", { replace: true });
    } catch (e) {
      if (e.message.startsWith("coupon_")) {
        setCoupon(null);
        setCouponError(couponErrorText(e.message, L));
        return;
      }
      setMessage(
        e.message === "idempotency_key_required"
          ? L(
              "تعذر إنشاء مرجع آمن. حاول مرة أخرى.",
              "Could not create a secure reference. Try again.",
            )
          : e.message === "email_verification_required"
            ? L(
                "وثّق بريدك الإلكتروني أولًا من الإعدادات.",
                "Please verify your email first (Settings).",
              )
            : t.error,
      );
    } finally {
      setBusy(false);
    }
  }
  if (loading || error || !plan)
    return (
      <Loadable
        loading={loading}
        error={error || (!loading && !plan ? "not_found" : null)}
      />
    );
  // No price set for this plan or cycle: never show it as free. (The server refuses it too.)
  if ((cycle === "yearly" ? plan.yearlyAvailable : plan.monthlyAvailable) === false)
    return (
      <Empty
        icon={CreditCard}
        title={L("هذه الخطة غير متاحة بهذه الدورة", "This plan is not available for this billing cycle")}
        body={L("لم يُحدد سعر لهذه الدورة بعد. اختر خطة أخرى.", "No price has been set for this cycle yet. Choose another plan.")}
        action={L("عرض الخطط", "View plans")}
        href="/pricing"
      />
    );
  const listAmount = cycle === "yearly" ? plan.yearlyEgp : plan.monthlyEgp;
  const amount = coupon ? coupon.finalEgp : listAmount;
  return (
    <div className="checkout-page">
      <AppHeading
        eyebrow={L("تأكيد الخطة", "CONFIRM PLAN")}
        title={L(
          "راجع اختيارك قبل المتابعة.",
          "Review your choice before continuing.",
        )}
        description={L(
          "لن نطلب أو نخزن بيانات بطاقة داخل هذه الصفحة.",
          "This page never asks for or stores card details.",
        )}
      />
      <div className="checkout-grid">
        <section className="checkout-summary">
          <span className="resource-kind">{plan.code.toUpperCase()}</span>
          <h2>{lang === "ar" ? plan.nameAr : plan.nameEn}</h2>
          <p>{lang === "ar" ? plan.descriptionAr : plan.descriptionEn}</p>
          <div className="checkout-total">
            <span>
              {cycle === "yearly"
                ? L("اشتراك سنوي", "Annual membership")
                : L("اشتراك شهري", "Monthly membership")}
            </span>
            <strong>
              {coupon && <s className="muted">{formatEgp(listAmount, lang)}</s>}{" "}
              {formatEgp(amount, lang)}
            </strong>
          </div>
          {listAmount > 0 && (
            <CouponField
              value={couponInput}
              onChange={setCouponInput}
              onApply={applyCoupon}
              onRemove={() => {
                setCoupon(null);
                setCouponInput("");
              }}
              applied={coupon}
              error={couponError}
              busy={checkingCoupon}
            />
          )}
          <Link className="text-link" to="/pricing">
            {L("غيّر الخطة", "Change plan")}
            <ArrowUpLeft size={16} />
          </Link>
        </section>
        <section className="checkout-confirm">
          <BadgeCheck size={30} />
          <h3>
            {amount
              ? L("طلب تفعيل مدفوع", "Paid activation request")
              : L("تفعيل مجاني", "Free activation")}
          </h3>
          <p>
            {amount
              ? L(
                  "ستنتقل إلى صفحة دفع آمنة لدى بنك الإسكندرية. لا نطلب ولا نخزن بيانات بطاقتك، ولا تُفعَّل العضوية إلا بعد تأكيد الدفع من البنك.",
                  "You'll be taken to Bank of Alexandria's secure payment page. We never see or store your card, and membership activates only after the bank confirms payment.",
                )
              : L(
                  "يمكنك استخدام الخطة المجانية فورًا والانتقال لخطة أخرى لاحقًا.",
                  "Use the free plan immediately and upgrade later.",
                )}
          </p>
          <label className="consent-row">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            <span>
              {L(
                "قرأت الشروط وسياسة الإلغاء وأوافق عليهما.",
                "I have read and accept the terms and cancellation policy.",
              )}
            </span>
          </label>
          <div className="checkout-links">
            <Link to="/terms">{L("الشروط", "Terms")}</Link>
            <Link to="/refund-policy">
              {L("الإلغاء والاسترداد", "Cancellation & refunds")}
            </Link>
          </div>
          {message && (
            <p className="form-error" role="alert">
              {message}
            </p>
          )}
          <button
            className="button button-accent"
            disabled={!accepted || busy}
            onClick={submit}
          >
            {busy
              ? t.loading
              : amount
                ? L("المتابعة إلى الدفع", "Continue to payment")
                : coupon
                  ? L("فعّل العضوية بالكود", "Activate with this code")
                  : L("فعّل الخطة المجانية", "Activate free plan")}
            <ArrowUpLeft size={17} />
          </button>
        </section>
      </div>
    </div>
  );
}
// Loads the bank gateway's Checkout.js. Called only from the pay page, only
// after OUR server created a session, and only with the script URL the server
// returned (the gateway host the CSP allows). No card field exists in our own
// pages: the card is typed on the bank's page.
function loadGatewayScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Checkout) return resolve();
    if (!/^https?:\/\//.test(String(src))) return reject(new Error("gateway_script_failed"));
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => (window.Checkout ? resolve() : reject(new Error("gateway_script_failed")));
    s.onerror = () => reject(new Error("gateway_script_failed"));
    document.head.appendChild(s);
  });
}
// /pay/:attemptId. Creates the gateway session through OUR server, then hands
// the browser to the bank's secure page (Hosted Checkout).
// A payment id is always a UUID. Anything else (for example "../../x" in a
// crafted link) is refused before any API call is made.
const PAY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function PayPage() {
  const { attemptId } = useParams(),
    [, L] = useText(),
    [state, setState] = useState("starting"),
    started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!PAY_ID_RE.test(String(attemptId || ""))) {
      setState("not_found");
      return;
    }
    (async () => {
      try {
        const r = await api(`/payments/checkout/${encodeURIComponent(attemptId)}`, { method: "POST" });
        if (r.configured === false) return setState("not_enabled");
        await loadGatewayScript(r.scriptUrl);
        window.Checkout.configure({
          session: { id: r.sessionId },
          ...(r.successIndicator ? { merchant: r.merchant } : {}),
        });
        setState("ready");
        window.Checkout.showPaymentPage();
      } catch (e) {
        setState(
          e.message === "payment_not_pending"
            ? "not_pending"
            : e.message === "seat_hold_expired"
              ? "expired"
              : e.message === "gateway_script_failed"
                ? "script"
                : e.message === "payment_attempt_not_found"
                  ? "not_found"
                  : "error",
        );
      }
    })();
  }, [attemptId]);
  const text = {
    starting: L("نجهّز صفحة الدفع الآمنة…", "Preparing the secure payment page…"),
    ready: L(
      "سننقلك الآن إلى صفحة الدفع الآمنة لدى بنك الإسكندرية. لا تُدخل بيانات البطاقة إلا هناك.",
      "Taking you to Bank of Alexandria's secure payment page. Enter card details only there.",
    ),
    not_enabled: L(
      "الدفع الإلكتروني غير مفعّل حاليًا. لم يتم خصم أي مبلغ.",
      "Online payment is not active right now. Nothing was charged.",
    ),
    not_pending: L(
      "هذا الطلب لم يعد بانتظار الدفع. راجع صفحة الفوترة.",
      "This request is no longer waiting for payment. Check your billing page.",
    ),
    expired: L("انتهت مهلة حجز المقعد. ابدأ التسجيل من جديد.", "The seat hold expired. Please start the registration again."),
    script: L(
      "تعذّر تحميل صفحة الدفع من البنك. جرّب مرة أخرى بعد قليل.",
      "Could not load the bank's payment page. Please try again shortly.",
    ),
    not_found: L("لم نجد طلب الدفع هذا.", "We could not find this payment request."),
    error: L("تعذّر فتح صفحة الدفع، حاول مرة أخرى.", "Could not open the payment page, please try again."),
  }[state];
  const bad = ["script", "error", "expired", "not_found"].includes(state);
  return (
    <div className="billing-page">
      <AppHeading
        eyebrow={L("الدفع", "PAYMENT")}
        title={L("الدفع الآمن بالبطاقة", "Secure card payment")}
        description={L("لا نطلب ولا نخزن بيانات بطاقتك داخل هذا الموقع.", "We never ask for or store your card details on this site.")}
      />
      <div className="billing-card">
        <div className="billing-alert" role={bad ? "alert" : "status"} data-pay-state={state}>
          <Info size={19} />
          <p style={{ overflowWrap: "anywhere" }}>{text}</p>
        </div>
        <div className="checkout-links">
          {state === "ready" && (
            <button className="button button-accent" onClick={() => window.Checkout?.showPaymentPage()}>
              {L("افتح صفحة الدفع", "Open the payment page")}
            </button>
          )}
          {bad && state !== "expired" && state !== "not_found" && (
            <button className="button button-accent" onClick={() => window.location.reload()}>
              {L("حاول مرة أخرى", "Try again")}
            </button>
          )}
          <Link className="button button-outline" to="/billing">
            {L("الفوترة", "Billing")}
          </Link>
        </div>
      </div>
    </div>
  );
}
export // /pay/return?attempt=<id>. The bank sends the browser back here. The URL says
// nothing we trust: the server retrieves the order from the gateway and tells
// us the real state. While it is still pending we ask again for about 30 s.
function PayReturnPage() {
  const q = new URLSearchParams(useLocation().search),
    attemptId = q.get("attempt") || "",
    validId = PAY_ID_RE.test(attemptId),
    cancelledHint = q.get("cancelled") === "1",
    [, L] = useText(),
    [res, setRes] = useState(null),
    [failed, setFailed] = useState(false),
    headingRef = useRef(null);
  useEffect(() => {
    if (!validId) return;
    let stop = false,
      tries = 0,
      timer;
    const run = async () => {
      try {
        const r = await api(`/payments/mpgs/return/${encodeURIComponent(attemptId)}`, { method: "POST" });
        if (stop) return;
        setRes(r);
        // The URL (including ?cancelled=1) proves nothing: keep asking the
        // server while the bank has not given a final answer.
        if (r.state === "pending" && r.configured !== false && r.status !== "canceled" && ++tries < 10) timer = setTimeout(run, 3000);
      } catch {
        if (!stop) setFailed(true);
      }
    };
    run();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [attemptId, validId]);
  let kind = "checking";
  if (attemptId && !validId) kind = "not_found";
  else if (!attemptId || failed) kind = "error";
  else if (res?.configured === false) kind = "not_enabled";
  else if (res)
    kind =
      res.state === "paid"
        ? "success"
        : res.state === "mismatch"
          ? "review"
          : res.state === "failed" || res.status === "canceled"
            ? cancelledHint || res.status === "canceled"
              ? "cancelled"
              : "failure"
            : cancelledHint
              ? "cancel_check"
              : "pending";
  // Move focus to the result heading whenever the state changes, so a screen
  // reader user hears the outcome and keyboard users start from it.
  useEffect(() => {
    if (kind !== "checking") headingRef.current?.focus();
  }, [kind]);
  const copy = {
    checking: [L("نتأكد من الدفع…", "Confirming your payment…"), L("لحظات ونعرض لك النتيجة.", "One moment while we check with the bank.")],
    success: [L("تم الدفع بنجاح", "Payment successful"), L("تم تأكيد الدفع من البنك وتفعيل طلبك.", "The bank confirmed your payment and your request is active.")],
    failure: [L("لم تتم عملية الدفع", "Payment was not completed"), L("رفض البنك العملية ولم يُخصم أي مبلغ. يمكنك المحاولة ببطاقة أخرى.", "The bank declined the payment and nothing was charged. You can try another card.")],
    cancelled: [L("أُلغيت عملية الدفع", "Payment cancelled"), L("أكّد البنك أنه لم يتم خصم أي مبلغ. يمكنك البدء من جديد في أي وقت.", "The bank confirmed that nothing was charged. You can start again any time.")],
    cancel_check: [L("نتأكد من حالة الدفع", "Checking your payment"), L("غادرتَ صفحة البنك. نتأكد من البنك إن كان قد تم أي خصم، وتتحدّث هذه الصفحة تلقائيًا.", "You left the bank's page. We are checking with the bank whether anything was charged. This page updates by itself.")],
    not_found: [L("لم نجد طلب الدفع", "Payment request not found"), L("رابط الدفع غير صالح. راجع صفحة الفوترة لمعرفة حالة طلبك.", "This payment link is not valid. Check your billing page for the status of your request.")],
    pending: [L("الدفع قيد التأكيد", "Payment is being confirmed"), L("لم يصلنا تأكيد البنك بعد. ستتفعّل عضويتك تلقائيًا فور وصوله، ولا حاجة لإعادة الدفع.", "We have not received the bank's confirmation yet. Your request activates automatically once it arrives; do not pay again.")],
    review: [L("الدفع تحت المراجعة", "Payment under review"), L("تعذّر التحقق من الدفع تلقائيًا. إن خُصم مبلغ من بطاقتك فتواصل مع الدعم وزوّدنا برقم المرجع أدناه.", "We could not verify this payment automatically. If money left your card, contact support with the reference below.")],
    not_enabled: [L("الدفع غير مفعّل", "Payments are not enabled"), L("الدفع الإلكتروني غير مفعّل حاليًا. لم يتم خصم أي مبلغ.", "Online payment is not active right now. Nothing was charged.")],
    error: [L("تعذّر عرض النتيجة", "Could not show the result"), L("راجع صفحة الفوترة لمعرفة حالة طلبك.", "Check your billing page for the status of your request.")],
  }[kind];
  const done = res?.status === "paid" || res?.status === "refunded";
  // Only while we do not know yet whether the member paid and the page does not
  // say "do not pay again": going back to the bank page is safe (same order).
  const retryable = kind === "cancel_check" && validId;
  return (
    <div className="billing-page">
      <AppHeading eyebrow={L("الدفع", "PAYMENT")} title={copy[0]} description={copy[1]} headingRef={headingRef} />
      <div className="billing-card">
        {kind === "success" && <LottieStage name="success" size={96} className="pay-success-mark" />}
        <div
          className="billing-alert"
          role={["failure", "review", "error", "not_found"].includes(kind) ? "alert" : "status"}
          data-pay-result={kind}
        >
          {kind === "success" ? <BadgeCheck size={19} /> : <Info size={19} />}
          <p style={{ overflowWrap: "anywhere" }}>
            {copy[1]}
            {validId && (
              <>
                <br />
                <small>
                  {L("رقم المرجع", "Reference")}: <bdi>{attemptId}</bdi>
                </small>
              </>
            )}
          </p>
        </div>
        <div className="checkout-links">
          {done && res?.kind === "event" && res.eventId ? (
            <Link className="button button-accent" to={`/events/${res.eventId}`}>
              {L("عرض التذكرة", "View your ticket")}
            </Link>
          ) : (
            <Link className="button button-accent" to="/billing">
              {L("الفوترة", "Billing")}
            </Link>
          )}
          {retryable && (
            <Link className="button button-outline" to={`/pay/${attemptId}`}>
              {L("العودة إلى صفحة الدفع", "Return to the payment page")}
            </Link>
          )}
          {(kind === "failure" || kind === "cancelled") && (
            <Link className="button button-outline" to="/pricing">
              {L("حاول مرة أخرى", "Try again")}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
export function BillingPage() {
  const { lang, setToast } = useApp(),
    [t, L] = useText(),
    [refresh, setRefresh] = useState(0),
    { data, loading, error, stale, updatedAt, reload } = useData("/billing", refresh),
    history = useData("/payments/mine", refresh),
    [busy, setBusy] = useState(false),
    [resuming, setResuming] = useState(false),
    navigate = useNavigate(),
    returnedFromPayment =
      new URLSearchParams(useLocation().search).get("payment") === "return";
  // After the bank redirects back, the URL says nothing we can trust. Poll OUR
  // server (which only changes state after it retrieved the order from the
  // gateway) for up to ~1 minute until the subscription flips to active.
  useEffect(() => {
    if (!returnedFromPayment || data?.subscription?.status !== "pending_payment")
      return;
    let tries = 0;
    const id = setInterval(() => {
      tries += 1;
      setRefresh((x) => x + 1);
      if (tries >= 20) clearInterval(id);
    }, 3000);
    return () => clearInterval(id);
  }, [returnedFromPayment, data?.subscription?.status]);
  async function cancel() {
    setBusy(true);
    try {
      const r = await api("/subscriptions/current", { method: "DELETE" });
      setToast(
        r.cancelsAt
          ? L(
              `ستبقى عضويتك فعّالة حتى ${day(r.cancelsAt, L)}`,
              `Your membership stays active until ${day(r.cancelsAt, L)}`,
            )
          : L("تم إلغاء الخطة الحالية", "Current plan canceled"),
      );
      setRefresh((x) => x + 1);
    } catch (e) {
      setToast(
        e.message === "no_active_subscription"
          ? L("لا توجد خطة نشطة", "No active plan")
          : t.error,
      );
    } finally {
      setBusy(false);
    }
  }
  async function resumeCheckout() {
    setResuming(true);
    try {
      const attemptId = history.data?.items?.find(
        (p) => ["created", "pending"].includes(p.status),
      )?.id;
      if (!attemptId) throw new Error("payment_attempt_not_found");
      if (!data?.paymentsConfigured)
        setToast(
          L(
            "الدفع الإلكتروني غير مفعّل بعد.",
            "Online payment is not active yet.",
          ),
        );
      else navigate(`/pay/${attemptId}`);
    } catch (e) {
      setToast(t.error);
    } finally {
      setResuming(false);
    }
  }
  return (
    <div className="billing-page">
      <AppHeading
        eyebrow={L("الفوترة", "BILLING")}
        title={L("خطتك واشتراكك.", "Your plan and membership.")}
        description={L(
          "راجع الحالة، دورة الفوترة، وسياسة الإلغاء من مكان واحد.",
          "Review status, billing cycle and cancellation in one place.",
        )}
        action={
          <Link className="button button-outline" to="/pricing">
            {L("عرض الخطط", "View plans")}
          </Link>
        }
      />
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {!data?.subscription ? (
          <Empty
            icon={CreditCard}
            title={L("لم تختَر خطة بعد", "No plan selected yet")}
            body={L(
              "ابدأ بالخطة المجانية أو اختر عضوية مدفوعة تناسب مرحلتك.",
              "Start free or choose a paid membership that fits your stage.",
            )}
            action={L("عرض الاشتراكات", "View pricing")}
            href="/pricing"
          />
        ) : (
          <div className="billing-card">
            <div className="billing-plan">
              <BadgeCheck size={28} />
              <div>
                <span>{L("الخطة الحالية", "CURRENT PLAN")}</span>
                <h2>
                  {lang === "ar"
                    ? data.subscription.plan.nameAr
                    : data.subscription.plan.nameEn}
                </h2>
              </div>
            </div>
            <div className="billing-status">
              <span className={`status-pill ${data.subscription.status}`}>
                {{
                  free: L("مجانية نشطة", "Free active"),
                  active: L("نشطة", "Active"),
                  pending_payment: L(
                    "بانتظار تأكيد الدفع",
                    "Payment confirmation pending",
                  ),
                  canceled: L("ملغاة", "Canceled"),
                  expired: L("منتهية", "Expired"),
                }[data.subscription.status] || data.subscription.status}
              </span>
              <strong>{formatEgp(data.subscription.amountEgp, lang)}</strong>
              <small>
                {data.subscription.billingCycle === "yearly"
                  ? L("سنوي", "Annual")
                  : L("شهري", "Monthly")}
              </small>
            </div>
            {data.subscription.status === "pending_payment" && (
              <div className="billing-alert">
                <Info size={19} />
                <p>
                  {returnedFromPayment
                    ? L(
                        "نتأكد من الدفع مع البنك… ستتفعّل عضويتك تلقائيًا فور التأكيد.",
                        "Confirming your payment with the bank… your membership activates automatically once confirmed.",
                      )
                    : data.paymentsConfigured
                      ? L(
                          "لم يكتمل الدفع بعد. أكمل الدفع لتفعيل عضويتك.",
                          "Payment is not complete yet. Finish paying to activate your membership.",
                        )
                      : L(
                          "لم يتم تحصيل أي مبلغ. الدفع الإلكتروني غير مفعّل حاليًا؛ سيؤكد فريقنا الدفع يدويًا بعد التحقق.",
                          "Nothing has been charged. Online payment is not active right now; our team confirms payment manually after verification.",
                        )}
                </p>
                {data.paymentsConfigured && (
                  <button
                    className="button button-accent"
                    disabled={resuming}
                    onClick={resumeCheckout}
                  >
                    {resuming ? t.loading : L("أكمل الدفع", "Complete payment")}
                  </button>
                )}
              </div>
            )}
            {data.subscription.status === "active" && data.subscription.endsAt && (
              <p className="muted">
                {data.subscription.cancelsAt
                  ? L(
                      `أُلغي التجديد. تبقى عضويتك فعّالة حتى ${day(data.subscription.endsAt, L)}.`,
                      `Cancelled. Your membership stays active until ${day(data.subscription.endsAt, L)}.`,
                    )
                  : L(
                      `تنتهي الفترة الحالية في ${day(data.subscription.endsAt, L)}.`,
                      `Current term ends ${day(data.subscription.endsAt, L)}.`,
                    )}
              </p>
            )}
            {["free", "active", "pending_payment"].includes(
              data.subscription.status,
            ) &&
              !data.subscription.cancelsAt && (
                <button
                  className="button button-outline danger"
                  disabled={busy}
                  onClick={cancel}
                >
                  {busy
                    ? t.loading
                    : data.subscription.status === "active" &&
                        data.subscription.endsAt
                      ? L("إلغاء التجديد", "Cancel at end of term")
                      : L("إلغاء الخطة", "Cancel plan")}
                </button>
              )}
          </div>
        )}
      </Loadable>
      {history.data?.items?.length > 0 && (
        <section className="settings-form" style={{ marginTop: 24 }}>
          <h2>{L("سجل المدفوعات", "Payment history")}</h2>
          <div className="sessions-list">
            {history.data.items.map((p) => (
              <div className="session-row" key={p.id}>
                <div>
                  <strong>
                    {p.plan ? (
                      lang === "ar" ? p.plan.nameAr : p.plan.nameEn
                    ) : p.event ? (
                      <Link to={`/events/${p.event.id}`}>
                        {L("تذكرة", "Ticket")}: {p.event.title}
                      </Link>
                    ) : (
                      "—"
                    )}{" "}
                    · {formatEgp(p.amountEgp, lang)}
                  </strong>
                  <small>
                    {dateTime(p.createdAt, L)} ·{" "}
                    {{
                      paid: L("مدفوعة", "Paid"),
                      pending: L("قيد الانتظار", "Pending"),
                      created: L("قيد الانتظار", "Pending"),
                      failed: L("فشلت", "Failed"),
                      refunded: L("مستردة", "Refunded"),
                      canceled: L("ملغاة", "Canceled"),
                    }[p.status] || p.status}
                    {p.refundedAmountEgp > 0 &&
                      ` · ${L("مسترد", "refunded")} ${formatEgp(p.refundedAmountEgp, lang)}`}
                  </small>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
