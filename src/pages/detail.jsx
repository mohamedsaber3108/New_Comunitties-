/* eslint-disable react/prop-types -- internal components; each one documents its props above it */
// Public detail pages: /programs/:slug, /rooms/:slug, /partners/:slug, /organizations/:slug,
// /mentors/:id and /offers/:id. Each has Back and breadcrumbs (PageHeader), an image with
// explicit width and height, Arabic and English text, related items, a call to action and
// loading, not-found and error states. Text is rendered as React text (escaped). Private data
// (mentor contact details, applicant and claim lists, offer codes) is never sent by the API.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowUpLeft, Gift, Handshake, Layers, SearchX, Target, UserRound } from "lucide-react";
import { useApp, useText, api, personaData } from "../core.jsx";
import { useDocumentMeta } from "../seo/useDocumentMeta.js";
import { Reveal, Stagger } from "../motion/index.js";
import { Empty as StateEmpty } from "../ui.jsx";
import { PageHeader } from "../components/PageHeader.jsx";
import { Loadable, SavedCode, stateOf, useData } from "./common.jsx";
import { programs, rooms, partners } from "../hub-content.js";
import "./detail.css";

const STATIC = { programs, rooms, partners };
const ICON = { programs: Target, rooms: Layers, partners: Handshake };
const LIST = {
  programs: ["/programs", "البرامج", "Programs"],
  rooms: ["/rooms", "الغرف", "Rooms"],
  partners: ["/partners", "الشركاء", "Partners"],
};
const pick = (lang, ar, en) => (lang === "ar" ? ar || en : en || ar) || "";

// The built-in text of an item, in the shape the API returns.
const fromStatic = (x) => ({ ...x, slug: x.id, descriptionAr: "", descriptionEn: "", image: null, imageAltAr: "", imageAltEn: "", published: true });

function useMeta(title, description) {
  const { pathname } = useLocation();
  const { lang, site } = useApp();
  useDocumentMeta({ title, description, pathname, site, lang });
}

function Paragraphs({ text }) {
  const parts = String(text || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.map((p, i) => <p key={i}>{p}</p>);
}

function Img({ image, alt }) {
  if (!image?.url) return null;
  return <img className="detail-image" src={image.url} alt={alt || ""} width={image.width || 1200} height={image.height || 675} loading="eager" decoding="async" />;
}

// The page when the item does not exist (or is not public): a heading, Back and one way out.
function MissingState({ listTo, listAr, listEn, hero = false }) {
  const { lang, user } = useApp();
  const [, L] = useText();
  useMeta(L("غير موجود", "Not found"), "");
  const body = (
    <div className="detail-page" data-testid="detail-not-found">
      <StateEmpty
        icon={SearchX}
        title={L("العنصر غير متاح", "This item is not available")}
        action={
          <Link className="button button-outline" to={listTo}>
            {L(listAr, listEn)}
            <ArrowUpLeft size={16} aria-hidden="true" />
          </Link>
        }
      />
    </div>
  );
  const header = (
    <PageHeader
      variant={hero ? "hero" : "app"}
      lang={lang}
      signedIn={!!user}
      title={L("لم نجد هذه الصفحة", "We could not find this page")}
      description={L("قد يكون العنصر غير منشور أو أُزيل.", "It may be unpublished or removed.")}
      back={{ to: listTo, ar: listAr, en: listEn }}
      crumbs={false}
    />
  );
  return hero ? (
    <>
      {header}
      <div className="wrap">{body}</div>
    </>
  ) : (
    <>
      {header}
      {body}
    </>
  );
}

function Related({ title, items }) {
  if (!items?.length) return null;
  return (
    <section className="detail-related" aria-label={title} data-testid="detail-related">
      <Reveal as="h2">{title}</Reveal>
      <Stagger className="detail-related-grid">
        {items.map((x) => (
          <Link key={x.key} className="detail-related-card" to={x.to}>
            <strong dir="auto">{x.title}</strong>
            {x.line && <span dir="auto">{x.line}</span>}
          </Link>
        ))}
      </Stagger>
    </section>
  );
}

// ---- programs, rooms, partners ---------------------------------------------------------------------------
// Falls back to the built-in text when the API is unreachable, or when it has nothing published at all
// (a site that has not been migrated yet). A real "not found" from a filled API stays a 404 page.
function useCmsItem(type, slug) {
  const q = useData(`/cms/${type}/${encodeURIComponent(slug)}`);
  const failed = !!q.error && !q.data;
  const key = `${type}/${slug}`;
  const [list, setList] = useState({ key: "", total: 0 });
  const local = STATIC[type].find((x) => x.id === slug);
  const builtin = local ? fromStatic(local) : null;
  const askList = failed && q.error === "not_found";
  useEffect(() => {
    if (!askList) return undefined;
    let live = true;
    api(`/cms/${type}`)
      .then((d) => live && setList({ key, total: Number(d.total) || 0 }))
      .catch(() => live && setList({ key, total: 0 }));
    return () => {
      live = false;
    };
  }, [askList, type, key]);
  // fb: undefined while the question "is the API empty?" is open, else the built-in item or null.
  let fb = null;
  if (failed) fb = !askList ? builtin : list.key === key ? (list.total > 0 ? null : builtin) : undefined;
  return { q, fb, failed };
}

export function CmsDetail({ type }) {
  const { slug } = useParams();
  const { lang, user } = useApp();
  const [, L] = useText();
  const { q, fb, failed } = useCmsItem(type, slug);
  const item = q.data?.item || fb;
  const related = q.data?.related || (fb ? STATIC[type].filter((x) => x.id !== slug).slice(0, 3).map(fromStatic) : []);
  const [listTo, listAr, listEn] = LIST[type];
  const title = item ? pick(lang, item.titleAr, item.titleEn) : "";
  const summary = item ? pick(lang, item.summaryAr, item.summaryEn) : "";
  useMeta(title, summary);
  if (failed && fb === undefined) return <div className="wrap detail-page"><Loadable loading error="" /></div>;
  if (!item) {
    if (failed && q.error !== "not_found") return <div className="wrap detail-page"><Loadable {...stateOf(q)} /></div>;
    if (q.loading) return <div className="wrap detail-page"><Loadable loading error="" /></div>;
    return <MissingState hero listTo={listTo} listAr={listAr} listEn={listEn} />;
  }
  const Icon = ICON[type];
  const persona = personaData.find((p) => p.slug === item.persona);
  const description = pick(lang, item.descriptionAr, item.descriptionEn);
  const date = (d) => (d ? new Date(d).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium" }) : "");
  const facts = [];
  if (type === "programs") {
    facts.push([L("المدة", "Length"), pick(lang, item.lengthAr, item.lengthEn)]);
    facts.push([L("الحالة", "Status"), item.status === "upcoming" ? L("قريبًا", "Upcoming") : L("التسجيل مفتوح", "Open")]);
    facts.push([L("يبدأ", "Starts"), date(item.startsAt)]);
    facts.push([L("ينتهي", "Ends"), date(item.endsAt)]);
  } else if (type === "rooms") {
    facts.push([L("الصيغة", "Format"), pick(lang, item.formatAr, item.formatEn)]);
    facts.push([L("الموعد", "Date"), date(item.startsAt)]);
  } else if (item.websiteUrl) facts.push([L("الموقع", "Website"), item.websiteUrl]);
  if (persona) facts.unshift([L("المجتمع", "Community"), persona.name]);
  const shown = facts.filter(([, v]) => v);
  const cta =
    type === "partners"
      ? { to: "/contact", label: L("قدّم طلب شراكة", "Start a partnership request") }
      : user
        ? { to: `/communities/${item.persona || "launchpad"}`, label: type === "rooms" ? L("اطلب المشاركة", "Apply to join") : L("ابدأ من مجتمعك", "Start in your community") }
        : { to: "/signup", label: type === "rooms" ? L("سجّل لتطلب المشاركة", "Sign up to apply") : L("سجّل لتبدأ", "Sign up to start") };
  return (
    <>
      <PageHeader
        variant="hero"
        lang={lang}
        signedIn={!!user}
        eyebrow={persona ? `${persona.name} · ${L(listAr, listEn)}` : L(listAr, listEn)}
        title={title}
        description={summary}
        icon={Icon}
        crumbTitle={title}
      />
      <div className="wrap detail-page" data-testid="detail-page" data-kind={type}>
        <div className="detail-main">
          <Reveal className="detail-body">
            <Img image={item.image} alt={pick(lang, item.imageAltAr, item.imageAltEn)} />
            <h2>{L("نبذة", "About")}</h2>
            <Paragraphs text={description || summary} />
          </Reveal>
          <Reveal className="detail-card" delay={0.05}>
            {shown.length > 0 && (
              <dl className="detail-facts">
                {shown.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd dir="auto">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="detail-actions">
              <Link className="button button-accent" to={cta.to}>
                {cta.label}
                <ArrowUpLeft size={16} aria-hidden="true" />
              </Link>
              {type === "partners" && item.websiteUrl && (
                <a className="button button-outline" href={item.websiteUrl} target="_blank" rel="noopener noreferrer">
                  {L("زيارة الموقع", "Visit website")}
                </a>
              )}
            </div>
          </Reveal>
        </div>
        <Related
          title={L("المزيد", "More")}
          items={related.map((r) => ({ key: r.slug, to: `${listTo}/${r.slug}`, title: pick(lang, r.titleAr, r.titleEn), line: pick(lang, r.summaryAr, r.summaryEn) }))}
        />
      </div>
    </>
  );
}

export const ProgramDetail = () => <CmsDetail type="programs" />;
export const RoomDetail = () => <CmsDetail type="rooms" />;
export const PartnerDetail = () => <CmsDetail type="partners" />;

// ---- organizations -------------------------------------------------------------------------------------
export function OrganizationDetail() {
  const { slug } = useParams();
  const { lang, user } = useApp();
  const [t, L] = useText();
  const q = useData(`/organizations/${encodeURIComponent(slug)}`);
  const item = q.data?.item;
  useMeta(item?.name || "", item?.description?.slice(0, 200) || "");
  if (q.error === "not_found") return <MissingState listTo="/organizations" listAr="المؤسسات" listEn="Organizations" />;
  if (!item) return <div className="detail-page"><Loadable {...stateOf(q)} /></div>;
  return (
    <>
      <PageHeader lang={lang} signedIn={!!user} eyebrow={t.organizations} title={item.name} description={item.sector} crumbTitle={item.name} />
      <div className="detail-page" data-testid="detail-page" data-kind="organization">
        <div className="detail-main">
          <Reveal className="detail-body">
            <h2>{L("نبذة", "About")}</h2>
            <Paragraphs text={item.description || L("لا توجد نبذة بعد.", "No description yet.")} />
          </Reveal>
          <Reveal className="detail-card" delay={0.05}>
            <dl className="detail-facts">
              <div>
                <dt>{L("القطاع", "Sector")}</dt>
                <dd dir="auto">{item.sector || "-"}</dd>
              </div>
            </dl>
            <div className="detail-actions">
              <Link className="button button-accent" to={user ? "/contact" : "/signup"}>
                {user ? L("تواصل معنا بخصوص الشراكة", "Contact us about a partnership") : L("سجّل للتواصل", "Sign up to get in touch")}
                <ArrowUpLeft size={16} aria-hidden="true" />
              </Link>
            </div>
          </Reveal>
        </div>
        <Related title={L("مؤسسات أخرى", "Other organizations")} items={(q.data?.related || []).map((o) => ({ key: o.id, to: `/organizations/${o.slug || o.id}`, title: o.name, line: o.sector }))} />
      </div>
    </>
  );
}

// ---- mentors -------------------------------------------------------------------------------------------
export function MentorDetail() {
  const { id } = useParams();
  const { lang, user, setToast, celebrate } = useApp();
  const [, L] = useText();
  const navigate = useNavigate();
  const q = useData(`/mentors/${encodeURIComponent(id)}`);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const item = q.data?.item;
  const name = item?.user?.name || "";
  useMeta(name, item?.expertise || "");
  if (q.error === "not_found") return <MissingState listTo="/mentors" listAr="المرشدون" listEn="Mentors" />;
  if (!item) return <div className="detail-page"><Loadable {...stateOf(q)} /></div>;
  async function send(e) {
    e.preventDefault();
    if (message.trim().length < 10) return setToast(L("اكتب 10 أحرف على الأقل", "Write at least 10 characters"));
    setBusy(true);
    try {
      await api(`/mentors/${id}/request`, { method: "POST", body: JSON.stringify({ message: message.trim() }) });
      celebrate(L("أُرسل طلب الإرشاد", "Mentorship request sent"));
      setMessage("");
    } catch (err) {
      setToast(
        { request_exists: L("طلبك السابق لم يُرد عليه بعد", "Your earlier request is still waiting for an answer"), request_cooldown: L("يمكنك الطلب من هذا المرشد مرة أخرى بعد 30 يومًا من رده الأخير", "You can ask this mentor again 30 days after their last answer"), email_verification_required: L("وثّق بريدك أولًا", "Verify your email first"), not_found: L("لا يمكنك طلب الإرشاد من نفسك", "You cannot request yourself") }[err.message] || err.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader lang={lang} signedIn={!!user} eyebrow={L("المرشدون", "Mentors")} title={name} description={item.expertise} crumbTitle={name} icon={UserRound} />
      <div className="detail-page" data-testid="detail-page" data-kind="mentor">
        <div className="detail-main">
          <Reveal className="detail-body">
            <h2>{L("عن المرشد", "About the mentor")}</h2>
            <Paragraphs text={item.user?.bio || L("لا توجد نبذة بعد.", "No bio yet.")} />
          </Reveal>
          <Reveal className="detail-card" delay={0.05}>
            <dl className="detail-facts">
              <div>
                <dt>{L("الخبرة", "Expertise")}</dt>
                <dd dir="auto">{item.expertise || "-"}</dd>
              </div>
              {item.availability && (
                <div>
                  <dt>{L("التوفر", "Availability")}</dt>
                  <dd dir="auto">{item.availability}</dd>
                </div>
              )}
              {item.user?.location && (
                <div>
                  <dt>{L("الموقع", "Location")}</dt>
                  <dd dir="auto">{item.user.location}</dd>
                </div>
              )}
            </dl>
            {user ? (
              <form className="detail-form" onSubmit={send}>
                <label>
                  {L("رسالتك للمرشد", "Your message to the mentor")}
                  <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} required minLength={10} />
                </label>
                <button className="button button-accent" disabled={busy}>
                  {L("اطلب الإرشاد", "Request mentorship")}
                </button>
                <p className="detail-note">{L("لا تُعرض بيانات التواصل. يردّ المرشد من داخل المنصة.", "Contact details are not shown. The mentor replies inside the platform.")}</p>
              </form>
            ) : (
              <div className="detail-actions">
                <button type="button" className="button button-accent" onClick={() => navigate("/login", { state: { from: `/mentors/${id}` } })}>
                  {L("سجّل الدخول لطلب الإرشاد", "Sign in to request mentorship")}
                </button>
              </div>
            )}
          </Reveal>
        </div>
        <Related title={L("مرشدون آخرون", "Other mentors")} items={(q.data?.related || []).map((m) => ({ key: m.id, to: `/mentors/${m.id}`, title: m.user?.name || "", line: m.expertise }))} />
      </div>
    </>
  );
}

// ---- offers --------------------------------------------------------------------------------------------
export function OfferDetail() {
  const { id } = useParams();
  const { lang, user, setToast, celebrate } = useApp();
  const [, L] = useText();
  const navigate = useNavigate();
  const q = useData(`/offers/${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false);
  const [claim, setClaim] = useState(null);
  const item = q.data?.item;
  useMeta(item?.title || "", item?.description?.slice(0, 200) || "");
  if (q.error === "not_found") return <MissingState listTo="/perks?tab=offers" listAr="المزايا" listEn="Perks" />;
  if (!item) return <div className="detail-page"><Loadable {...stateOf(q)} /></div>;
  const unavailable = item.expired || item.remaining < 1;
  async function doClaim() {
    if (!user) return navigate("/login", { state: { from: `/offers/${id}` } });
    setBusy(true);
    try {
      const r = await api(`/offers/${id}/claim`, { method: "POST" });
      setClaim(r);
      celebrate(L("تم الحصول على الميزة", "Offer claimed"));
    } catch (err) {
      setToast(
        { offer_full: L("نفدت الكمية", "This offer is fully claimed"), offer_unavailable: L("العرض غير متاح", "This offer is not available"), email_verification_required: L("وثّق بريدك أولًا", "Verify your email first") }[err.message] || err.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader lang={lang} signedIn={!!user} eyebrow={L("العروض", "Offers")} title={item.title} crumbTitle={item.title} icon={Gift} />
      <div className="detail-page" data-testid="detail-page" data-kind="offer">
        <div className="detail-main">
          <Reveal className="detail-body">
            <h2>{L("تفاصيل العرض", "Offer details")}</h2>
            <Paragraphs text={item.description || L("لا توجد تفاصيل بعد.", "No details yet.")} />
            {item.terms && (
              <>
                <h2>{L("الشروط", "Terms")}</h2>
                <Paragraphs text={item.terms} />
              </>
            )}
          </Reveal>
          <Reveal className="detail-card" delay={0.05}>
            <dl className="detail-facts">
              <div>
                <dt>{L("المتبقي", "Remaining")}</dt>
                <dd>{item.remaining}</dd>
              </div>
              {item.expiresAt && (
                <div>
                  <dt>{L("ينتهي", "Expires")}</dt>
                  <dd>{new Date(item.expiresAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium" })}</dd>
                </div>
              )}
            </dl>
            {claim ? (
              <div role="status">
                <SavedCode label={claim.code ? L("الكود", "Code") : L("رقم المطالبة", "Claim ID")} code={claim.code || claim.claimId} />
                <Link className="text-link" to="/perks?tab=mine">
                  {L("محفوظ في «مزاياي»", "Saved in My perks")}
                </Link>
              </div>
            ) : (
              <div className="detail-actions">
                <button type="button" className="button button-accent" onClick={doClaim} disabled={busy || unavailable}>
                  {unavailable ? (item.expired ? L("انتهى العرض", "Offer ended") : L("نفدت الكمية", "Fully claimed")) : user ? L("احصل على الميزة", "Claim this offer") : L("سجّل الدخول للحصول عليها", "Sign in to claim")}
                </button>
              </div>
            )}
          </Reveal>
        </div>
        <Related title={L("عروض أخرى", "Other offers")} items={(q.data?.related || []).map((o) => ({ key: o.id, to: `/offers/${o.id}`, title: o.title, line: o.description?.slice(0, 120) }))} />
      </div>
    </>
  );
}
