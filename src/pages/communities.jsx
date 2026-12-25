import { Link, useParams, useNavigate } from "react-router-dom";
import { ICON } from "../styles/icons.js";
import { ArrowUpLeft, Users, Check, MessageCircle } from "lucide-react";
import { useStagger } from "../ui.jsx";
import React, { useState } from "react";
import { PageNav } from "../components/PageHeader.jsx";
import { MorphButton } from "../motion/index.js";
import { useApp, useText, personaData, NotFound, api, SectionHead } from "../core.jsx";
import { PageHero, useData, Loadable, stateOf, PostList, Empty } from "./common.jsx";

function PersonaCard({ item, large = false, st }) {
  const { lang } = useApp();
  const [t, L] = useText();
  const Icon = item.icon;
  return (
    <Link
      to={`/communities/${item.slug}`}
      className={`persona-card ${item.color} ${large ? "large" : ""}${st?.className || ""}`}
      style={st?.style}
    >
      <div className="persona-card-top">
        <span>{item.num} / 04</span>
        <span className="persona-icon">
          <Icon size={ICON.md} />
        </span>
      </div>
      <div className="persona-card-body">
        <span className="persona-mini">
          {lang === "ar" ? item.ar : item.en}
        </span>
        {/* On the Communities page the cards sit right under the h1, so they are level 2. */}
        <h3 aria-level={large ? 2 : undefined}>{item.name}</h3>
        <p>{lang === "ar" ? item.descAr : item.descEn}</p>
      </div>
      <div className="persona-card-bottom">
        <div className="persona-tags">
          {(lang === "ar" ? item.tagsAr : item.tagsEn).map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
        <span className="round-arrow">
          <ArrowUpLeft size={ICON.sm} />
        </span>
      </div>
    </Link>
  );
}
export function Communities() {
  const [t, L] = useText();
  const st = useStagger(personaData.map((p) => ({ id: p.slug })), "communities");
  return (
    <>
      <PageHero
        eyebrow={L("أربع مساحات · شبكة واحدة", "FOUR SPACES · ONE NETWORK")}
        title={t.communities}
        body={L(
          "اكتشف المساحة اللي تشبه طموحك. يمكنك الانضمام لأكثر من مجتمع بنفس الحساب.",
          "Find the space that fits your ambition. One account can join more than one community.",
        )}
        icon={Users}
      />
      <div className="wrap page-content">
        <div className="persona-grid listing">
          {personaData.map((item, i) => (
            <PersonaCard large key={item.slug} item={item} st={st(item.slug, i)} />
          ))}
        </div>
      </div>
    </>
  );
}
export function CommunityDetail() {
  const { slug } = useParams(),
    navigate = useNavigate();
  const item = personaData.find((p) => p.slug === slug);
  const { user, setToast, celebrate, lang } = useApp();
  const [t, L] = useText();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error } = useData(`/communities/${slug}`, refresh);
  const feed = useData(`/posts?community=${slug}`, refresh);
  // In-flight guard: a double click sends one request and shows one toast.
  // The ref blocks a second click in the same tick; the state disables the button.
  const joinBusy = React.useRef(false);
  const [joining, setJoining] = useState(false);
  // Motion PR 5: joining bursts confetti from the button.
  const [joinedBurst, setJoinedBurst] = useState(0);
  if (!item) return <NotFound />;
  const Icon = item.icon;
  async function membership() {
    if (!user)
      return navigate("/login", { state: { from: `/communities/${slug}` } });
    if (joinBusy.current) return;
    joinBusy.current = true;
    setJoining(true);
    try {
      await api(`/communities/${slug}/join`, {
        method: data?.joined ? "DELETE" : "POST",
      });
      setRefresh((x) => x + 1);
      if (data?.joined) setToast(L("غادرت المجتمع", "You left the community"));
      else {
        setJoinedBurst((n) => n + 1);
        celebrate(L("أهلًا بك في المجتمع", "Welcome to the community"));
      }
    } catch (e) {
      setToast(e.message);
    } finally {
      joinBusy.current = false;
      setJoining(false);
    }
  }
  return (
    <>
      <div className="wrap page-nav-wrap">
        <PageNav lang={lang} signedIn={!!user} crumbTitle={item.name} />
      </div>
      <div className={`community-banner ${item.color}`}>
        <div className="wrap community-banner-inner">
          <span className="eyebrow">
            <span className="eyebrow-line" />
            USAM COMMUNITIES / {item.num}
          </span>
          <div className="community-banner-title">
            <div>
              <span>{L(item.ar, item.en)}</span>
              <h1>{item.name}</h1>
              <p>{L(item.descAr, item.descEn)}</p>
              <MorphButton
                className="button button-dark join-button"
                onClick={membership}
                done={!!data?.joined}
                label={t.join}
                doneLabel={t.leave}
                idle={<ArrowUpLeft size={17} />}
                doneIcon={<Check size={17} />}
                burst={joinedBurst}
                pending={joining}
              />
            </div>
            <div className="big-community-icon">
              <Icon size={104} strokeWidth={0.9} />
            </div>
          </div>
        </div>
      </div>
      <div className="wrap detail-layout">
        <div className="detail-main">
          <SectionHead
            eyebrow={L("داخل المجتمع", "IN THIS COMMUNITY")}
            title={L("أحدث النقاشات", "Latest conversations")}
          />
          <Loadable {...stateOf(feed)}>
            {feed.data?.items?.length ? (
              <PostList
                posts={feed.data.items}
                onChange={() => setRefresh((x) => x + 1)}
              />
            ) : (
              <Empty
                icon={MessageCircle}
                title={L(
                  "أول محادثة تبدأ منك",
                  "The first conversation starts with you",
                )}
                body={L(
                  "انضم للمجتمع ثم شارك سؤالًا أو تجربة مهنية.",
                  "Join the community and share a question or professional insight.",
                )}
                action={
                  data?.joined ? (
                    t.write
                  ) : (
                    <button type="button" className="button button-outline" onClick={membership} disabled={joining}>
                      {t.join}
                    </button>
                  )
                }
                href={data?.joined ? `/feed?community=${slug}` : undefined}
              />
            )}
          </Loadable>
        </div>
        <aside className="detail-aside">
          <div className="aside-card">
            <span className="eyebrow">
              {L("عن المساحة", "ABOUT THIS SPACE")}
            </span>
            <h3>{L(item.ar, item.en)}</h3>
            <p>{L(item.descAr, item.descEn)}</p>
            <div className="aside-stat">
              <Users size={17} />
              <span>
                {loading || !data ? "—" : (data.membersCount ?? 0)}{" "}
                {L("عضو", "members")}
              </span>
            </div>
          </div>
          <div className="aside-card">
            <h3>{L("مسارات يمكن أن تبدأ بها", "Ways to get started")}</h3>
            {(lang === "ar" ? item.tagsAr : item.tagsEn).map((x, i) => (
              <div className="aside-link" key={x}>
                <span>0{i + 1}</span>
                {x}
                <ArrowUpLeft size={16} />
              </div>
            ))}
          </div>
        </aside>
      </div>
    </>
  );
}
