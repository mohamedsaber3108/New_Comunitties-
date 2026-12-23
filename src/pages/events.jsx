// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { CalendarDays, MapPin, Users, CreditCard, Gift, CalendarPlus, Info, ArrowUpLeft, CheckCircle2 } from "lucide-react";
import { Countdown } from "../motion/Countdown.jsx";
import { downloadIcs, googleCalendarUrl } from "../calendar.js";
import { useApp, useText, api } from "../core.jsx";
import { useAskSignIn, useData, couponErrorText, AppHeading, Loadable, formatEgp, CouponField, Empty } from "./common.jsx";

export function EventDetail() {
  // Page-open time, for "is this event still ahead?" (no clock reads while rendering).
  const [openedAt] = useState(() => Date.now());
  const { id } = useParams();
  const { user, setToast, celebrate, lang } = useApp();
  const [t, L] = useText();
  const askSignIn = useAskSignIn();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, stale, updatedAt, reload } = useData(`/events/${id}`, refresh);
  const e = data?.item;
  const mine = e?.myRegistration;
  const own = mine && !["cancelled", "expired"].includes(mine.status) ? mine : null;
  const paid = e?.priceType === "paid";
  const [busy, setBusy] = useState(false);
  const [couponInput, setCouponInput] = useState(""),
    [coupon, setCoupon] = useState(null),
    [couponError, setCouponError] = useState(""),
    [checkingCoupon, setCheckingCoupon] = useState(false);
  async function applyCoupon(ev) {
    ev.preventDefault();
    if (!user) return askSignIn();
    setCheckingCoupon(true);
    setCouponError("");
    try {
      setCoupon(
        await api("/coupons/quote", {
          method: "POST",
          body: JSON.stringify({ code: couponInput.trim(), eventId: id }),
        }),
      );
    } catch (err) {
      setCoupon(null);
      setCouponError(couponErrorText(err.message, L));
    } finally {
      setCheckingCoupon(false);
    }
  }
  const errorText = (code) =>
    ({
      event_full: L("اكتملت المقاعد", "This event is sold out"),
      event_started: L("بدأت الفعالية بالفعل", "This event has already started"),
      paid_ticket_refund_required: L(
        "لإلغاء تذكرة مدفوعة تواصل معنا لطلب استرداد المبلغ.",
        "To cancel a paid ticket, contact us to request a refund.",
      ),
      payments_not_enabled: L(
        "الدفع الإلكتروني غير مفعّل حاليًا. لم يتم خصم أي مبلغ.",
        "Online payment is not active right now. Nothing was charged.",
      ),
      payment_initialization_failed: L(
        "تعذّر فتح صفحة الدفع، حاول مرة أخرى.",
        "Could not open the payment page, please try again.",
      ),
      email_verification_required: L("وثّق بريدك أولًا", "Verify your email first"),
    })[code] || code;
  async function action() {
    if (!user) return askSignIn();
    setBusy(true);
    try {
      const cancelling = own && !(paid && own.status === "pending_payment");
      const r = await api(`/events/${id}/register`, {
        method: cancelling ? "DELETE" : "POST",
        ...(!cancelling && coupon ? { body: JSON.stringify({ couponCode: coupon.code }) } : {}),
      });
      if (r.checkoutUrl) {
        // Paid ticket: the seat is held while the member pays on the bank's page.
        window.location.assign(r.checkoutUrl);
        return;
      }
      if (r.status === "cancelled") setToast(L("تم إلغاء التسجيل", "Registration cancelled"));
      else if (r.status === "waitlisted") setToast(L("أُضيف اسمك إلى قائمة الانتظار", "Added to the waitlist"));
      else celebrate(L("تم تسجيلك", "Registration confirmed"));
      setRefresh((x) => x + 1);
    } catch (e) {
      if (e.message.startsWith("coupon_")) {
        setCoupon(null);
        setCouponError(couponErrorText(e.message, L));
      } else setToast(errorText(e.message));
    } finally {
      setBusy(false);
    }
  }
  async function releaseHold() {
    setBusy(true);
    try {
      await api(`/events/${id}/register`, { method: "DELETE" });
      setRefresh((x) => x + 1);
    } catch (e) {
      setToast(errorText(e.message));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <AppHeading eyebrow={t.events} title={e?.title || t.events} />
      <div className="narrow-content">
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          {e ? (
            <div className="event-detail">
              <div className="event-date-card">
                <CalendarDays size={28} />
                <strong>
                  {new Date(e.startsAt).toLocaleDateString(
                    lang === "ar" ? "ar-EG" : "en-GB",
                    {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    },
                  )}
                </strong>
                <span>
                  {new Date(e.startsAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}{" "}
                  · {e.timezone}
                </span>
                <Countdown
                  to={e.startsAt}
                  locale={lang === "ar" ? "ar-EG" : "en-GB"}
                  title={L("يبدأ بعد", "Starts in")}
                  labels={{ d: L("يوم", "days"), h: L("ساعة", "hours"), m: L("دقيقة", "min") }}
                />
              </div>
              <p dir="auto">{e.description}</p>
              <div className="event-properties">
                <div>
                  <MapPin size={19} />
                  {e.venue || L("سيحدد المكان لاحقًا", "Venue to be confirmed")}
                </div>
                <div>
                  <Users size={19} />
                  {e.registeredCount || 0} / {e.capacity} {L("مقعد", "seats")}
                  {e.seatsLeft === 0 && ` · ${L("مكتملة", "sold out")}`}
                </div>
                <div>
                  {paid ? <CreditCard size={19} /> : <Gift size={19} />}
                  {paid
                    ? `${L("تذكرة", "Ticket")} · ${formatEgp(e.priceEgp, lang)}`
                    : L("تسجيل مجاني", "Free registration")}
                </div>
              </div>
              {/* Add to calendar: an .ics file made in the browser, or Google. */}
              {e.status === "published" && new Date(e.startsAt).getTime() > openedAt && (
                <div className="event-calendar">
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => downloadIcs(e, `${window.location.origin}/events/${e.id}`)}
                  >
                    <CalendarPlus size={17} aria-hidden="true" />
                    {L("أضف إلى التقويم", "Add to calendar")}
                  </button>
                  <a
                    className="button button-outline"
                    href={googleCalendarUrl(e, `${window.location.origin}/events/${e.id}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {L("تقويم جوجل", "Google Calendar")}
                  </a>
                </div>
              )}
              {e.status === "cancelled" && (
                <p className="billing-alert">
                  <Info size={18} />
                  {L(
                    "أُلغيت هذه الفعالية. تُسترد قيمة التذاكر المدفوعة تلقائيًا.",
                    "This event was cancelled. Paid tickets are refunded automatically.",
                  )}
                </p>
              )}
              {paid && !own && e.status === "published" && e.seatsLeft > 0 && (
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
              {e.status !== "cancelled" && !(paid && own?.status === "registered") && (
                <button
                  className="button button-accent"
                  onClick={action}
                  disabled={busy || (!own && paid && e.seatsLeft === 0)}
                >
                  {busy
                    ? t.loading
                    : paid
                      ? own?.status === "pending_payment"
                        ? L("أكمل الدفع", "Complete payment")
                        : coupon && coupon.finalEgp === 0
                          ? L("احصل على تذكرتك بالكود", "Get my ticket with this code")
                          : `${L("اشترِ تذكرة", "Buy ticket")} · ${formatEgp(coupon ? coupon.finalEgp : e.priceEgp, lang)}`
                      : own
                        ? L("إلغاء تسجيلي", "Cancel registration")
                        : L("سجّل الآن", "Register now")}
                  <ArrowUpLeft size={18} />
                </button>
              )}
              {paid && own?.status === "pending_payment" && (
                <button className="button button-outline" onClick={releaseHold} disabled={busy}>
                  {L("إلغاء الحجز المؤقت", "Release my held seat")}
                </button>
              )}
              {own && (
                <p className="success-note">
                  <CheckCircle2 size={17} />
                  {own.status === "waitlisted"
                    ? L("أنت في قائمة الانتظار", "You are on the waitlist")
                    : own.status === "pending_payment"
                      ? L(
                          "مقعدك محجوز مؤقتًا حتى يكتمل الدفع.",
                          "Your seat is held until payment completes.",
                        )
                      : L("أنت مسجّل في الفعالية", "You are registered")}
                </p>
              )}
              {own?.status === "registered" && (
                <Link className="text-link" to="/my-events">
                  {L("عرض تذكرتي", "View my ticket")}
                  <ArrowUpLeft size={15} />
                </Link>
              )}
            </div>
          ) : (
            <Empty title={L("الفعالية غير متاحة", "Event unavailable")} />
          )}
        </Loadable>
      </div>
    </>
  );
}
