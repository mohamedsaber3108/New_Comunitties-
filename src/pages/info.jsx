// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { legalParagraphs, pickText } from "../siteSettings.js";
import { LockKeyhole, Info, ArrowUpLeft, ExternalLink, Plus, Mail, CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useState } from "react";
import { useText, useApp, TOUR_EVENT, api, PREVIEW_MODE } from "../core.jsx";
import { PageHero } from "./common.jsx";

export function InfoPage({ type }) {
  const [t, L] = useText();
  const { platform, site, lang } = useApp();
  // Terms and privacy text saved in admin Settings replaces the built-in paragraph.
  const legal = type === "terms" || type === "privacy" ? legalParagraphs(pickText(site?.legal?.[type], lang)) : [];
  // From /platform-config (server EVENTS_ENABLED); unknown counts as off.
  const eventsOn = platform.eventsEnabled === true;
  const map = {
    about: [
      L("عن USAM Communities", "About USAM Communities"),
      L(
        "شبكة مهنية لأربع مجتمعات متخصصة.",
        "A professional network for four focused communities.",
      ),
      L(
        "تربط USAM Communities المؤسسين والمستقلين وأصحاب العمل والطلاب حول حوارات وفعاليات وفرص مفيدة. انضم للمجتمع المناسب لك، وشارك برغبتك وبالقدر الذي يناسبك.",
        "USAM Communities brings founders, independents, employers and students together around useful conversations, events and opportunities. Join the space that fits and participate on your terms.",
      ),
    ],
    how: [
      L("كيف تعمل", "How it works"),
      L("ثلاث خطوات بسيطة تبدأ بها.", "Three simple steps to get started."),
      L(
        "أنشئ حسابك، اختر مجتمعًا أو أكثر، وشارك في النقاشات أو احضر فعالية. ملفك في دليل الأعضاء لا يظهر إلا إذا اخترت ذلك من الإعدادات.",
        "Create an account, choose one or more communities and join conversations or events. Your profile appears in the member directory only if you opt in.",
      ),
    ],
    guidelines: [
      L("قواعد المجتمع", "Community guidelines"),
      L(
        "مساحة تحترم وقت الناس وخصوصيتهم.",
        "A space that respects people and privacy.",
      ),
      L(
        "انشر محتوى مهنيًا صادقًا وذا صلة، احترم الآخرين، لا تشارك بياناتهم دون إذن، ولا ترسل رسائل مزعجة أو عروضًا مضللة. يمكنك الإبلاغ عن المحتوى المخالف لتراجعه الإدارة.",
        "Post honest, relevant professional content. Respect others, do not share personal data without consent, and avoid spam or misleading offers. Report content that breaches these rules for moderator review.",
      ),
    ],
    privacy: [
      L("الخصوصية", "Privacy"),
      L("أنت تتحكم في ظهور ملفك.", "You control your profile visibility."),
      L(
        "نحتفظ بالبيانات اللازمة للحساب والمشاركة، مثل الاسم والبريد والمنشورات والتسجيل في الفعاليات. لا يظهر ملفك في دليل الأعضاء إلا باختيارك. تُزال بيانات الموقع والجهاز من الصور قبل حفظها. يمكنك من الإعدادات تنزيل نسخة من بياناتك أو حذف حسابك؛ يُمسح ملفك وعلاقاتك فورًا وتُحذف بقية بياناتك الشخصية خلال ٣٠ يومًا، مع الاحتفاظ بسجلات الدفع للأغراض المحاسبية. للاستفسار عن بياناتك استخدم صفحة التواصل.",
        "We retain account and participation data such as name, email, posts and event registrations. Your member directory visibility is opt in. Location and device metadata is removed from uploaded images before storage. From Settings you can download a copy of your data or delete your account: your profile and connections are removed immediately and remaining personal data within 30 days, while payment records are kept for accounting. For data questions, use the contact page.",
      ),
    ],
    terms: [
      L("شروط الاستخدام", "Terms of use"),
      L(
        "قواعد واضحة لاستخدام مهني وآمن.",
        "Clear rules for safe, professional use.",
      ),
      L(
        "باستخدام المنصة توافق على تقديم معلومات صحيحة، واحترام حقوق الآخرين، وعدم إساءة استخدام الرسائل أو المحتوى أو المزايا. قد تُقيّد الحسابات المخالفة بعد مراجعة بشرية. الاشتراكات المدفوعة لا تُفعّل إلا بعد تأكيد الدفع، وتخضع النسخة النهائية من هذه الشروط لمراجعة قانونية مصرية قبل التشغيل التجاري.",
        "By using the platform you agree to provide accurate information, respect others' rights and avoid misuse of messages, content or benefits. Accounts may be restricted after human review. Paid access activates only after payment confirmation, and the final terms require Egyptian legal review before commercial operation.",
      ),
    ],
    refunds: [
      L("الإلغاء والاسترداد", "Cancellation and refunds"),
      L(
        "اعرف ما يحدث قبل أن تختار خطة مدفوعة.",
        "Know what happens before choosing a paid plan.",
      ),
      L(
        "يمكن إلغاء التجديد في أي وقت مع استمرار المزايا المدفوعة حتى نهاية الفترة المسددة. طلبات الاسترداد تُراجع حسب حالة التفعيل والاستخدام وطريقة الدفع، ولا تُرسل أي بيانات بطاقة إلى USAM. سياسة الاسترداد النهائية والمهل الزمنية تحتاج اعتمادًا قانونيًا ومحاسبيًا قبل تفعيل الدفع الحي.",
        "You can cancel renewal at any time and retain paid benefits until the end of the paid period. Refund requests are reviewed based on activation, usage and payment method, and USAM never receives raw card data. Final refund windows require legal and accounting approval before live payments are enabled.",
      ),
    ],
    accessibility: [
      L("إمكانية الوصول", "Accessibility"),
      L(
        "تجربة يمكن استخدامها بوضوح عبر الأجهزة وطرق الإدخال المختلفة.",
        "A clear experience across devices and input methods.",
      ),
      L(
        "يدعم الموقع العربية والإنجليزية واتجاهي RTL وLTR، والتنقل بلوحة المفاتيح، وروابط تخطي المحتوى، وتباين الألوان، وحالات تركيز واضحة. نواصل اختبار قارئات الشاشة وتقليل الحركة والصفحات الكثيفة؛ أرسل أي عائق عبر صفحة التواصل.",
        "The site supports Arabic and English, RTL and LTR, keyboard navigation, skip links, color contrast and visible focus states. Screen-reader, reduced-motion and dense-page testing continues; report any barrier through the contact page.",
      ),
    ],
  }[type];
  return (
    <>
      <PageHero
        eyebrow="USAM COMMUNITIES"
        title={map[0]}
        body={map[1]}
        icon={
          ["privacy", "terms", "refunds"].includes(type) ? LockKeyhole : Info
        }
      />
      <div className="wrap info-content">
        {legal.length ? legal.map((p, i) => <p key={i} className="legal-paragraph">{p}</p>) : <p>{map[2]}</p>}
        {type === "privacy" && (
          <section id="event-logging" aria-labelledby="event-logging-title" data-testid="event-logging">
            <h2 id="event-logging-title">{L("تسجيل الاستخدام", "Usage logging")}</h2>
            <p>
              {L(
                "قد نعدّ ١٧ حدثًا بسيطًا فقط: التسجيل، تأكيد البريد، الدخول، الانضمام لمجتمع أو مغادرته، نشر منشور أو تعليق، إضافة تفاعل، إرسال رسالة، التسجيل في فعالية أو الحضور، إرسال بلاغ، البحث عن أعضاء، إنهاء الجولة الأولى، تصدير بيانات، نشر محتوى المركز، وإرسال اعتراض.",
                "We may count only 17 simple actions: sign up, verify email, sign in, join or leave a community, post or comment, react, send a message, register for or check in to an event, send a report, search members, finish the first tour, export data, publish hub content, and send an appeal.",
              )}
            </p>
            <p>
              {L(
                "نستخدم إحصاءات استخدام مجمّعة، مثل عدد من سجّلوا وانضموا ونشروا، لتحسين المنصة. لا تتضمن هذه الإحصاءات بيانات شخصية، وتُخفى الأعداد الأقل من ٥.",
                "We use aggregate usage statistics, such as how many people signed up, joined and posted, to improve the platform. They contain no personal data, and counts under 5 are hidden.",
              )}
            </p>
            <p>
              {L(
                "لا نحفظ أبدًا عنوان IP أو المتصفح أو البريد أو الاسم أو نصوصك.",
                "We never store your IP address, browser, email, name or your text.",
              )}
            </p>
            <p>
              {L(
                "الزر «ساعد في تحسين المنصة» في الإعدادات متوقف افتراضيًا. عند إيقافه يُعدّ الحدث دون ربطه بك. عند سحب موافقتك نفصل كل أحداثك السابقة عن حسابك. وعند حذف الحساب نفصلها أيضًا.",
                "The “Help improve the hub” switch in Settings is off by default. When it is off, actions are counted without your name. When you turn it off, we unlink all your past events from your account. Deleting your account unlinks them too.",
              )}
            </p>
            <p>
              {eventsOn
                ? L(
                    "تُحذف السجلات بعد ١٨٠ يومًا. التسجيل مفعّل الآن.",
                    "Records are deleted after 180 days. Logging is on now.",
                  )
                : L(
                    "تُحذف السجلات بعد ١٨٠ يومًا. التسجيل متوقف حتى يشغّله المالك.",
                    "Records are deleted after 180 days. Logging stays off until the owner turns it on.",
                  )}
            </p>
          </section>
        )}
        <div className="info-note">
          <Info size={20} />
          {L(
            "هذا ملخص تشغيلي واضح، وليس بديلًا عن النص القانوني الذي يجب اعتماده قبل تحصيل مدفوعات حية.",
            "This is a clear operational summary, not a substitute for legal text approved before live payment collection.",
          )}
        </div>
        <Link to="/communities" className="button button-accent">
          {t.communities}
          <ArrowUpLeft size={17} />
        </Link>
      </div>
    </>
  );
}
// NF-15 help and NF-16 product links. Only features that exist on main are
// named. A product without a confirmed URL has no href and says Coming soon.
const helpProducts = [
  { name: "USAM", href: "https://usamif.com" },
  { name: "USAM Education", href: "https://edu.usamif.com" },
  { name: "USAM Career & Jobs", href: "https://jobs.usamif.com" },
  { name: "USAM Freelancing", href: "https://freelancing-platform.usamif.com" },
  { name: "USAM Kids", href: null },
];
export function HelpPage() {
  const { user } = useApp();
  const [, L] = useText();
  const sections = [
    {
      id: "start",
      title: L("البدء", "Getting started"),
      items: [
        L(
          "أنشئ حسابًا من صفحة التسجيل ثم أكّد بريدك الإلكتروني. التأكيد مطلوب قبل النشر والانضمام والتسجيل.",
          "Create an account from the sign-up page, then verify your email. Verification is needed before you post, join or register.",
        ),
        L(
          "بعد الدخول تجد صفحتك الرئيسية والأعضاء والبحث والرسائل في القائمة.",
          "After you sign in, your home page, members, search and messages are in the menu.",
        ),
      ],
    },
    {
      id: "groups",
      title: L("المجتمعات والمنشورات", "Groups and posts"),
      items: [
        L(
          "افتح صفحة المجتمعات واختر مجتمعًا ثم اضغط انضمام.",
          "Open Communities, pick one and choose Join.",
        ),
        L(
          "اكتب منشورًا من صفحة المنشورات. يمكنك الإبلاغ عن أي منشور من زر الإبلاغ عليه.",
          "Write a post in the feed. You can report any post with the report button on it.",
        ),
      ],
    },
    {
      id: "events",
      title: L("الفعاليات", "Events"),
      items: [
        L(
          "تصفح الفعاليات وسجّل في أي فعالية من صفحتها. تجد تسجيلاتك في فعالياتي.",
          "Browse events and register from an event page. Your registrations are under My events.",
        ),
      ],
    },
    {
      id: "account",
      title: L("الحساب والتحقق بخطوتين", "Account and two-step sign-in"),
      items: [
        L(
          "من الإعدادات يمكنك تفعيل التحقق بخطوتين بتطبيق مصادقة، وتنزيل نسخة من بياناتك، أو حذف حسابك.",
          "In Settings you can turn on two-step sign-in with an authenticator app, download a copy of your data, or delete your account.",
        ),
        L(
          "عند الدخول اكتب رمز التطبيق، أو رمز استرداد إن فقدت هاتفك.",
          "When you sign in, enter the app code, or a recovery code if you lose your phone.",
        ),
      ],
    },
    {
      id: "privacy",
      title: L("الخصوصية والإبلاغ", "Privacy and reporting"),
      items: [
        L(
          "ملفك لا يظهر في دليل الأعضاء إلا إذا اخترت ذلك.",
          "Your profile shows in the member directory only if you opt in.",
        ),
        L(
          "لا ترسل رسائل مزعجة ولا عروضًا مضللة. المنشورات المبلغ عنها تراجعها الإدارة.",
          "Do not send spam or misleading offers. Moderators review reported posts.",
        ),
      ],
    },
  ];
  return (
    <>
      <PageHero
        eyebrow="USAM / HELP"
        title={L("المساعدة", "Help")}
        body={L(
          "خطوات قصيرة لما هو متاح في المنصة اليوم.",
          "Short steps for what the platform offers today.",
        )}
        icon={Info}
      />
      <div className="wrap help-content">
        {user && (
          <p>
            <button type="button" className="button button-outline" onClick={() => window.dispatchEvent(new Event(TOUR_EVENT))}>
              {L("أظهر الجولة مرة أخرى", "Show the tour again")}
            </button>
          </p>
        )}
        {sections.map((s) => (
          <section key={s.id} className="help-section" aria-labelledby={`help-${s.id}`}>
            <h2 id={`help-${s.id}`}>{s.title}</h2>
            <ul>
              {s.items.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </section>
        ))}
        <section className="help-section" aria-labelledby="help-products">
          <h2 id="help-products">{L("منتجات USAM الأخرى", "Other USAM products")}</h2>
          <p>
            {L(
              "روابط خارجية تفتح في تبويب جديد. لا يتم ربط الحساب ولا تُرسل أي بيانات.",
              "External links that open in a new tab. Accounts are not linked and no data is sent.",
            )}
          </p>
          <ul className="help-products">
            {helpProducts.map((p) => (
              <li key={p.name}>
                {p.href ? (
                  <a href={p.href} target="_blank" rel="noopener noreferrer">
                    {p.name}
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                ) : (
                  <span data-coming-soon="true">
                    {p.name}
                    <small>{L("قريبًا", "Coming soon")}</small>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
        <p>
          {L("لم تجد إجابتك؟", "Did not find your answer?")}{" "}
          <Link to="/contact" className="text-link">
            {L("تواصل معنا", "Contact us")}
          </Link>
        </p>
      </div>
    </>
  );
}
const faqItems = [
  [
    "هل أقدر أنضم لأكثر من مجتمع؟",
    "نعم. حسابك واحد وتقدر تنضم لأي من المجتمعات الأربع حسب اهتماماتك.",
    "Can I join more than one community?",
    "Yes. One account can join any of the four communities.",
  ],
  [
    "هل ملفي ظاهر لكل الأعضاء؟",
    "لا. الظهور في دليل الأعضاء اختياري، وتفعّله بنفسك من الإعدادات.",
    "Is my profile visible to everyone?",
    "No. Member directory visibility is optional and controlled in settings.",
  ],
  [
    "من يستطيع نشر فعالية أو عرض؟",
    "في النسخة الحالية تنشر الإدارة الفعاليات المجانية والعروض بعد المراجعة.",
    "Who can publish an event or offer?",
    "In the current build, admins publish free events and reviewed offers.",
  ],
  [
    "كيف تتم الرسائل؟",
    "يشترط أن يسمح الطرفان بالرسائل، ويشتركا في مجتمع، وألا يحظر أحدهما الآخر.",
    "How do direct messages work?",
    "Both people must enable messages, share a community and have no active block.",
  ],
  [
    "هل التقديم للوظائف هنا؟",
    "الوظائف والتقديم الرسمي في USAM Career & Jobs. هنا روابط واضحة تساعدك على الانتقال.",
    "Do I apply for jobs here?",
    "Formal job applications are on USAM Career & Jobs. This site provides a clear route there.",
  ],
  [
    "هل الفعاليات المدفوعة متاحة؟",
    "التسجيل المجاني مدعوم. التذاكر المدفوعة تحتاج مزود دفع معتمد ولم تُفعّل بعد.",
    "Are paid tickets available?",
    "Free registration is supported. Paid tickets require a verified payment provider and are not enabled.",
  ],
  [
    "هل أقدر أبدأ فورًا؟",
    "نعم. أنشئ مساحتك، اختر مجتمعك، ثم شارك أو سجّل في فعالية. تحفظ النسخة المنشورة اختياراتك على جهازك الحالي.",
    "Can I start immediately?",
    "Yes. Create your space, choose a community, then post or register for an event. The hosted version keeps your choices on your current device.",
  ],
  [
    "إزاي أبلغ عن محتوى؟",
    "من المنشور نفسه استخدم زر الإبلاغ. الإدارة تراجع البلاغات قبل اتخاذ قرار.",
    "How do I report content?",
    "Use the report action on a post. Admins review reports before deciding.",
  ],
];
export function FAQPage() {
  const { lang } = useApp(),
    [t, L] = useText();
  return (
    <>
      <PageHero
        eyebrow="USAM / HELP"
        title={L(
          "أسئلة مهمة، إجابات واضحة.",
          "Clear answers to common questions.",
        )}
        body={L(
          "افهم حدود المنصة وطريقة المشاركة قبل أن تبدأ.",
          "Understand how to participate and what each feature supports.",
        )}
        icon={Info}
      />
      <div className="wrap faq-layout">
        <div className="faq-intro">
          <span className="eyebrow">{L("ابدأ من هنا", "START HERE")}</span>
          <h2>{L("كل إجابة تفتح لك خطوة.", "Find your next step.")}</h2>
          <p>
            {L(
              "لو محتاج تفاصيل أكثر عن قواعد المشاركة والخصوصية، الصفحات المخصصة لها متاحة من أسفل الموقع.",
              "Find more detail in the community guidelines and privacy pages linked below.",
            )}
          </p>
          <Link to="/guidelines" className="text-link">
            {L("قواعد المجتمع", "Community guidelines")}
            <ArrowUpLeft size={16} />
          </Link>
        </div>
        <div className="faq-list">
          {faqItems.map((q, i) => (
            <details key={i}>
              <summary>
                <span>{String(i + 1).padStart(2, "0")}</span>
                {lang === "ar" ? q[0] : q[2]}
                <Plus size={19} />
              </summary>
              <p>{lang === "ar" ? q[1] : q[3]}</p>
            </details>
          ))}
        </div>
      </div>
    </>
  );
}
export function ContactPage() {
  const [t, L] = useText(),
    [form, setForm] = useState({
      name: "",
      email: "",
      topic: "general",
      message: "",
      website: "",
    });
  const [reference, setReference] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await api("/contact", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setReference(result.reference);
      setForm({
        name: "",
        email: "",
        topic: "general",
        message: "",
        website: "",
      });
    } catch (e) {
      setError(
        e.message === "too_many_requests"
          ? L("محاولات كثيرة، جرّب لاحقًا.", "Too many attempts, try later.")
          : L(
              "راجع البيانات وحاول مرة أخرى.",
              "Check the fields and try again.",
            ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHero
        eyebrow={L("تواصل معنا", "GET IN TOUCH")}
        title={L("قول لنا إزاي نقدر نساعد.", "Tell us how we can help.")}
        body={L(
          "استفسار عن المنصة، شراكة محتملة، أو طلب مساعدة. اكتب تفاصيل واضحة ليصل الطلب للإدارة.",
          "Questions about the platform, a possible partnership or a support request. Give enough detail for the team to review.",
        )}
        icon={Mail}
      />
      <div className="wrap contact-layout">
        <div className="contact-side">
          <span className="eyebrow">{L("قبل الإرسال", "BEFORE YOU SEND")}</span>
          <h2>{L("اختَر الموضوع المناسب.", "Choose the right topic.")}</h2>
          <p>
            {L(
              "لو سؤالك عن استخدام المنصة، جرّب الأسئلة الشائعة. أما طلبات الشراكة والخصوصية فتدخل مسار المراجعة.",
              "For how-to questions, start with the FAQ. Partnership and privacy requests enter the review workflow.",
            )}
          </p>
          <Link to="/faq" className="text-link">
            {L("اقرأ الأسئلة الشائعة", "Read the FAQ")}
            <ArrowUpLeft size={16} />
          </Link>
          <div className="contact-note">
            <Info size={18} />
            <span>
              {PREVIEW_MODE
                ? L(
                    "في النسخة المنشورة يُحفظ الطلب ورقم المرجع على جهازك الحالي. للإرسال التشغيلي استخدم قناة USAM الرسمية حتى يكتمل ربط الخادم.",
                    "On the hosted version, the request and reference stay on this device. Use the official USAM channel for operational delivery until the server is connected.",
                  )
                : L(
                    "بعد الإرسال يظهر رقم مرجع يمكنك الاحتفاظ به للمتابعة.",
                    "After submission, keep the reference number for follow-up.",
                  )}
            </span>
          </div>
        </div>
        <div className="contact-panel">
          {reference ? (
            <div className="contact-success" role="status">
              <CheckCircle2 size={37} />
              <h2>
                {PREVIEW_MODE
                  ? L(
                      "تم حفظ الطلب على جهازك.",
                      "Request saved on this device.",
                    )
                  : L("تم استلام طلبك.", "Request received.")}
              </h2>
              <p>
                {L("رقم المرجع", "Reference")}:{" "}
                <strong dir="ltr">{reference}</strong>
              </p>
              <button
                className="button button-outline"
                onClick={() => setReference("")}
              >
                {L("اكتب طلبًا آخر", "Write another request")}
              </button>
            </div>
          ) : (
            <form onSubmit={submit}>
              <div className="form-columns">
                <label>
                  {L("الاسم", "Name")}
                  <input
                    required
                    minLength="2"
                    maxLength="100"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </label>
                <label>
                  {L("البريد الإلكتروني", "Email")}
                  <input
                    required
                    type="email"
                    maxLength="254"
                    dir="ltr"
                    value={form.email}
                    onChange={(e) =>
                      setForm({ ...form, email: e.target.value })
                    }
                  />
                </label>
              </div>
              <label>
                {L("الموضوع", "Topic")}
                <select
                  value={form.topic}
                  onChange={(e) => setForm({ ...form, topic: e.target.value })}
                >
                  <option value="general">
                    {L("استفسار عام", "General question")}
                  </option>
                  <option value="partnership">
                    {L("شراكة محتملة", "Potential partnership")}
                  </option>
                  <option value="support">
                    {L("مساعدة في استخدام المنصة", "Platform support")}
                  </option>
                  <option value="privacy">
                    {L("خصوصية وبيانات", "Privacy and data")}
                  </option>
                </select>
              </label>
              <label>
                {L("التفاصيل", "Details")}
                <textarea
                  required
                  minLength="20"
                  maxLength="3000"
                  value={form.message}
                  onChange={(e) =>
                    setForm({ ...form, message: e.target.value })
                  }
                  placeholder={L(
                    "اكتب السياق والخطوة التي تحتاجها…",
                    "Share the context and what help you need…",
                  )}
                />
              </label>
              <label className="contact-honeypot" aria-hidden="true">
                Website
                <input
                  tabIndex="-1"
                  autoComplete="off"
                  value={form.website}
                  onChange={(e) =>
                    setForm({ ...form, website: e.target.value })
                  }
                />
              </label>
              {error && (
                <p role="alert" className="form-error">
                  {error}
                </p>
              )}
              <button className="button button-accent" disabled={busy}>
                {busy
                  ? L("جارٍ الحفظ…", "Saving…")
                  : L("إرسال الطلب", "Send request")}
                <ArrowUpLeft size={17} />
              </button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
