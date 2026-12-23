// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { Compass, Users, MessageCircle, CalendarDays, Lightbulb, Target, Gift, Building2, BriefcaseBusiness, Search, BookOpen, Mail, ArrowUpLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { useText } from "../core.jsx";
import { PageHero } from "./common.jsx";

export function Explore() {
  const [t, L] = useText();
  return (
    <>
      <PageHero
        eyebrow={L("خريطتك داخل USAM", "YOUR MAP INSIDE USAM")}
        title={t.explore}
        body={L(
          "كل باب يقود إلى أشخاص وتجارب وفرص مختلفة. اختر ما يناسبك الآن.",
          "Every door leads to different people, experiences and opportunities. Choose what fits today.",
        )}
        icon={Compass}
      />
      <div className="wrap explore-grid">
        {[
          [
            Users,
            t.communities,
            L(
              "مجتمعات متخصصة تجمع أصحاب الاهتمام نفسه.",
              "Focused communities with shared interests.",
            ),
            "/communities",
          ],
          [
            MessageCircle,
            t.feed,
            L(
              "شارك خبرة أو سؤالًا وابدأ نقاشًا.",
              "Share an insight or question and start a conversation.",
            ),
            "/feed",
          ],
          [
            CalendarDays,
            t.events,
            L(
              "لقاءات مهنية وحوارات مباشرة.",
              "Professional gatherings and live conversations.",
            ),
            "/events",
          ],
          [
            Lightbulb,
            t.mentors,
            L(
              "خبراء يشاركون رؤيتهم معك.",
              "Experts sharing perspectives with you.",
            ),
            "/mentors",
          ],
          [
            Target,
            L("التحديات", "Challenges"),
            L(
              "شارك بأفكارك في تحديات المجتمع.",
              "Contribute your ideas to community challenges.",
            ),
            "/challenges",
          ],
          [
            Gift,
            t.offers,
            L(
              "مزايا تنشرها الجهات المعتمدة.",
              "Perks published by reviewed issuers.",
            ),
            "/offers",
          ],
          [
            Building2,
            t.organizations,
            L("مؤسسات داخل شبكة USAM.", "Organizations in the USAM network."),
            "/organizations",
          ],
          [
            BriefcaseBusiness,
            t.jobs,
            L(
              "الوظائف والتقديم عبر USAM Career & Jobs.",
              "Jobs and applications through USAM Career & Jobs.",
            ),
            "/opportunities",
          ],
          [
            Search,
            t.search,
            L(
              "اعثر على الأشخاص والمحتوى المناسب.",
              "Find people and relevant content.",
            ),
            "/search",
          ],
          [
            BookOpen,
            L("الموارد", "Resources"),
            L(
              "أدلة وقوالب عملية لكل مسار.",
              "Practical guides and templates for every path.",
            ),
            "/resources",
          ],
          [
            Mail,
            L("تواصل معنا", "Contact"),
            L(
              "استفسار أو شراكة أو طلب مساعدة.",
              "Questions, partnerships or support.",
            ),
            "/contact",
          ],
        ].map(([Icon, title, body, href], i) => (
          <Link to={href} key={href} className="explore-card">
            <span className="explore-card-top">
              <Icon size={25} />
              <small>0{i + 1}</small>
            </span>
            <h2>{title}</h2>
            <p>{body}</p>
            <ArrowUpLeft size={20} />
          </Link>
        ))}
      </div>
    </>
  );
}
