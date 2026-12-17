// -------------------------------------------------------------------------
// Platform analytics for admins: GET /api/v1/admin/analytics?days=30
//
// Every number is a count or sum over real rows; nothing is estimated or
// sampled. Periods are rolling windows ending now. Bucketing by day is done
// in JS over the (bounded) rows of the window so the same code is correct on
// SQLite and PostgreSQL.
//
//   growth      new members per day, total / verified / active members
//   revenue     net paid (minus refunds) per day + by source (plans, events),
//               discount given through coupons, refunds
//   engagement  posts, comments, messages, event registrations, check-ins;
//               active members (did anything in the window)
//   segments    members by community, by persona, by current plan, by role
//   funnel      signed up -> verified -> joined a community -> posted -> paid
// -------------------------------------------------------------------------
// Metric dictionary (COM-ADM-05, matrix ADM-08): what each number counts,
// over which period, from which table. Sent with every response so the page
// can show the definition beside the number. "window" = the chosen period.
export const METRICS = {
  totalMembers: { en: "Accounts that are not deleted", ar: "الحسابات غير المحذوفة", period: "all time", source: "Users (isDeleted = false)" },
  verifiedMembers: { en: "Accounts with a verified email", ar: "حسابات ببريد موثّق", period: "all time", source: "Users (emailVerified = true)" },
  newMembers: { en: "Accounts created in the window and not deleted", ar: "حسابات أُنشئت خلال الفترة ولم تُحذف", period: "window", source: "Users.createdAt" },
  activeMembers: { en: "Members who posted, commented, messaged or registered for an event in the window", ar: "أعضاء نشروا أو علّقوا أو راسلوا أو سجّلوا في فعالية خلال الفترة", period: "window", source: "Posts, Comments, Messages, Registrations" },
  netEgp: { en: "Plan and event-ticket payments, paid or refunded and last changed in the window: paid minus refunded", ar: "مدفوعات الخطط وتذاكر الفعاليات، المدفوعة أو المستردة وآخر تغيير لها خلال الفترة: المدفوع ناقص المسترد", period: "window", source: "PaymentAttempts (paid or refunded, updatedAt)" },
  payingMembers: { en: "Members with a net payment above 0 in the window", ar: "أعضاء لديهم دفعة صافية أكبر من صفر خلال الفترة", period: "window", source: "PaymentAttempts" },
  couponDiscountEgp: { en: "Discount given by redeemed promo codes in the window", ar: "الخصم الممنوح بأكواد مستخدمة خلال الفترة", period: "window", source: "CouponRedemptions (redeemed)" },
  posts: { en: "Published posts created in the window", ar: "منشورات منشورة أُنشئت خلال الفترة", period: "window", source: "Posts (published)" },
  comments: { en: "Comments created in the window", ar: "تعليقات خلال الفترة", period: "window", source: "Comments" },
  messages: { en: "Direct messages sent in the window", ar: "رسائل مباشرة خلال الفترة", period: "window", source: "Messages" },
  eventRegistrations: { en: "Event registrations made in the window (not waitlist)", ar: "تسجيلات فعاليات خلال الفترة (بدون الانتظار)", period: "window", source: "Registrations (registered)" },
  eventCheckIns: { en: "Tickets checked in during the window", ar: "تذاكر سُجّل حضورها خلال الفترة", period: "window", source: "Registrations.checkedInAt" },
};

// COM-ADM-10: what each community health number counts (shown beside it).
export const HEALTH_METRICS = {
  weeklyActive: { en: "Members who posted, commented, messaged or registered for an event in the last 7 days", ar: "أعضاء نشروا أو علّقوا أو راسلوا أو سجّلوا في فعالية خلال آخر 7 أيام", period: "last 7 days", source: "Posts, Comments, Messages, Registrations" },
  week4Return: { en: "Of the members who joined 28 to 35 days ago, the share who did any of those in days 21 to 28 after joining", ar: "من الأعضاء الذين انضموا قبل 28 إلى 35 يومًا، نسبة من قاموا بأي من ذلك في الأيام 21 إلى 28 بعد انضمامهم", period: "one joining week", source: "Users.createdAt, Posts, Comments, Messages, Registrations" },
  reportsPer100Posts: { en: "Reports made in the last 28 days for every 100 posts published in the same days", ar: "البلاغات خلال آخر 28 يومًا لكل 100 منشور نُشر في الأيام نفسها", period: "last 28 days", source: "Reports, Posts (published)" },
};

import { config } from "./config.js";

// Smallest count shown as a number in the funnel; anything lower is "<5".
export const FUNNEL_MIN_CELL = 5;
export const FUNNEL_DEFAULT_DAYS = 30;
export const FUNNEL_MAX_DAYS = 180;
export const FUNNEL_STEPS = ["signedUp", "verified", "joinedCommunity", "firstPost", "firstComment"];

// Missing -> 30. Otherwise a whole number 1..180, else null (invalid).
export function parseFunnelDays(raw) {
  if (raw === undefined || raw === "") return FUNNEL_DEFAULT_DAYS;
  if (typeof raw !== "string" || !/^\d{1,3}$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  return n >= 1 && n <= FUNNEL_MAX_DAYS ? n : null;
}

export const maskCount = (n) => (n >= FUNNEL_MIN_CELL ? n : "<5");
const pct = (a, b) => (b >= FUNNEL_MIN_CELL && a >= FUNNEL_MIN_CELL ? Math.round((a / b) * 1000) / 10 : null);

// Pure aggregation. cohort: [{ id, createdAt, emailVerified }]; the other
// inputs are Sets of user ids that reached the step. Output has counts only.
export function buildFunnel({ cohort, joined, posted, commented, days, eventsEnabled }) {
  const reached = {
    signedUp: () => true,
    verified: (u) => u.emailVerified === true || u.emailVerified === 1,
    joinedCommunity: (u) => joined.has(u.id),
    firstPost: (u) => posted.has(u.id),
    firstComment: (u) => commented.has(u.id),
  };
  const now = Date.now();
  const dayKeys = [];
  for (let i = days - 1; i >= 0; i--) dayKeys.push(new Date(now - i * 86400_000).toISOString().slice(0, 10));
  const perDay = new Map(dayKeys.map((k) => [k, Object.fromEntries(FUNNEL_STEPS.map((s) => [s, 0]))]));
  const total = Object.fromEntries(FUNNEL_STEPS.map((s) => [s, 0]));
  for (const u of cohort) {
    const day = perDay.get(new Date(u.createdAt).toISOString().slice(0, 10));
    for (const s of FUNNEL_STEPS) {
      if (!reached[s](u)) continue;
      total[s]++;
      if (day) day[s]++;
    }
  }
  return {
    periodDays: days,
    since: new Date(now - days * 86400_000).toISOString(),
    generatedAt: new Date(now).toISOString(),
    minCell: FUNNEL_MIN_CELL,
    eventsEnabled: eventsEnabled === true,
    basis: "accounts created in the period; each step = reached it by now",
    steps: FUNNEL_STEPS.map((s, i) => ({
      step: s,
      count: maskCount(total[s]),
      pctOfSignups: s === "signedUp" ? null : pct(total[s], total.signedUp),
      pctOfPrevious: i === 0 ? null : pct(total[s], total[FUNNEL_STEPS[i - 1]]),
    })),
    byDay: dayKeys.map((k) => ({ day: k, ...Object.fromEntries(FUNNEL_STEPS.map((s) => [s, maskCount(perDay.get(k)[s])])) })),
  };
}

export function registerAnalyticsRoutes(app, deps) {
  const { sequelize, Op, auth, admin, fail } = deps;
  const M = () => sequelize.models;

  app.get("/api/v1/admin/analytics", auth, admin, async (req, res, next) => {
    try {
      const days = Number.parseInt(req.query.days, 10);
      if (![7, 30, 90].includes(days)) return fail(res, 400, "invalid_period");
      const { User, Post, Comment, Message, Registration, PaymentAttempt, Subscription, Plan, Membership, Community, CouponRedemption } = M();
      const since = new Date(Date.now() - days * 86400_000);
      const inWindow = { createdAt: { [Op.gte]: since } };
      const liveUser = { isDeleted: false };

      const dayKeys = [];
      for (let i = days - 1; i >= 0; i--) dayKeys.push(new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10));
      const bucket = (rows, valueOf = () => 1, dateOf = (r) => r.createdAt) => {
        const m = new Map(dayKeys.map((k) => [k, 0]));
        for (const r of rows) {
          const k = new Date(dateOf(r)).toISOString().slice(0, 10);
          if (m.has(k)) m.set(k, m.get(k) + valueOf(r));
        }
        return dayKeys.map((k) => ({ day: k, value: m.get(k) }));
      };

      const [
        totalMembers, verifiedMembers, newUsers,
        posts, comments, messages, registrations, checkIns,
        paidAttempts, couponRows,
        memberships, communities, activeSubs, roleRows, personaRows,
        joinedIds, postedIds, paidIds,
      ] = await Promise.all([
        User.count({ where: liveUser }),
        User.count({ where: { ...liveUser, emailVerified: true } }),
        User.findAll({ where: { ...liveUser, ...inWindow }, attributes: ["id", "createdAt", "emailVerified"], raw: true }),
        Post.findAll({ where: { ...inWindow, status: "published" }, attributes: ["UserId", "createdAt"], raw: true }),
        Comment.findAll({ where: inWindow, attributes: ["UserId", "createdAt"], raw: true }),
        Message.findAll({ where: inWindow, attributes: ["SenderId", "createdAt"], raw: true }),
        Registration.findAll({ where: { ...inWindow, status: "registered" }, attributes: ["UserId", "createdAt"], raw: true }),
        Registration.count({ where: { checkedInAt: { [Op.gte]: since } } }),
        PaymentAttempt.findAll({
          where: { status: { [Op.in]: ["paid", "refunded"] }, updatedAt: { [Op.gte]: since } },
          attributes: ["amountEgp", "refundedAmountEgp", "SubscriptionId", "RegistrationId", "updatedAt", "UserId"],
          raw: true,
        }),
        CouponRedemption
          ? CouponRedemption.findAll({ where: { ...inWindow, status: "redeemed" }, attributes: ["discountEgp", "createdAt"], raw: true })
          : [],
        Membership.findAll({ attributes: ["CommunityId", "UserId"], raw: true }),
        Community.findAll({ attributes: ["id", "slug", "nameEn", "nameAr"], raw: true }),
        Subscription.findAll({
          where: { status: { [Op.in]: ["active", "free"] }, [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gt]: new Date() } }] },
          include: [{ model: Plan, attributes: ["code"] }],
          attributes: ["UserId", "status"],
        }),
        User.findAll({ where: liveUser, attributes: ["role", [sequelize.fn("COUNT", sequelize.col("id")), "n"]], group: ["role"], raw: true }),
        User.findAll({ where: liveUser, attributes: ["persona", [sequelize.fn("COUNT", sequelize.col("id")), "n"]], group: ["persona"], raw: true }),
        Membership.findAll({ attributes: ["UserId"], group: ["UserId"], raw: true }),
        Post.findAll({ attributes: ["UserId"], group: ["UserId"], raw: true }),
        PaymentAttempt.findAll({ where: { status: "paid" }, attributes: ["UserId"], group: ["UserId"], raw: true }),
      ]);

      const net = (p) => p.amountEgp - (p.refundedAmountEgp || 0);
      const planRevenue = paidAttempts.filter((p) => p.SubscriptionId).reduce((s, p) => s + net(p), 0);
      const eventRevenue = paidAttempts.filter((p) => p.RegistrationId).reduce((s, p) => s + net(p), 0);
      const refunds = paidAttempts.reduce((s, p) => s + (p.refundedAmountEgp || 0), 0);

      const active = new Set([
        ...posts.map((r) => r.UserId),
        ...comments.map((r) => r.UserId),
        ...messages.map((r) => r.SenderId),
        ...registrations.map((r) => r.UserId),
      ]);

      const slugOf = new Map(communities.map((c) => [c.id, c.slug]));
      const byCommunity = {};
      for (const m of memberships) {
        const s = slugOf.get(m.CommunityId);
        if (s) byCommunity[s] = (byCommunity[s] || 0) + 1;
      }
      const byPlan = {};
      const withPlan = new Set();
      for (const s of activeSubs) {
        const code = s.Plan?.code || "unknown";
        byPlan[code] = (byPlan[code] || 0) + 1;
        withPlan.add(s.UserId);
      }
      byPlan.none = Math.max(0, totalMembers - withPlan.size);

      res.json({
        periodDays: days,
        since: since.toISOString(),
        generatedAt: new Date().toISOString(),
        definitions: METRICS,
        growth: {
          totalMembers,
          verifiedMembers,
          newMembers: newUsers.length,
          newMembersByDay: bucket(newUsers),
        },
        revenue: {
          currency: "EGP",
          netEgp: planRevenue + eventRevenue,
          plansEgp: planRevenue,
          eventsEgp: eventRevenue,
          refundsEgp: refunds,
          couponDiscountEgp: couponRows.reduce((s, r) => s + r.discountEgp, 0),
          payingMembers: new Set(paidAttempts.filter((p) => net(p) > 0).map((p) => p.UserId)).size,
          netByDay: bucket(paidAttempts, net, (p) => p.updatedAt),
        },
        engagement: {
          activeMembers: active.size,
          posts: posts.length,
          comments: comments.length,
          messages: messages.length,
          eventRegistrations: registrations.length,
          eventCheckIns: checkIns,
          postsByDay: bucket(posts),
        },
        segments: {
          byCommunity,
          byPersona: Object.fromEntries(personaRows.map((r) => [r.persona, Number(r.n)])),
          byPlan,
          byRole: Object.fromEntries(roleRows.map((r) => [r.role, Number(r.n)])),
        },
        funnel: {
          signedUp: totalMembers,
          verified: verifiedMembers,
          joinedCommunity: joinedIds.length,
          posted: postedIds.length,
          paid: paidIds.length,
        },
      });
    } catch (e) {
      next(e);
    }
  });

  // Product funnel (item 19): AGGREGATE only. Cohort = accounts created in the
  // window and not deleted; each step counts cohort members who reached it by
  // now. Built from Users, Memberships, Posts and Comments, so it does not
  // depend on EVENTS_ENABLED. No ids or per-user rows leave the server, and
  // any count under FUNNEL_MIN_CELL is shown as "<5".
  app.get("/api/v1/admin/analytics/funnel", auth, admin, async (req, res, next) => {
    try {
      const days = parseFunnelDays(req.query.days);
      if (days === null) return fail(res, 400, "invalid_period");
      const { User, Post, Comment, Membership } = M();
      const since = new Date(Date.now() - days * 86400_000);
      const inWindow = { createdAt: { [Op.gte]: since } };
      const [cohort, joined, posted, commented] = await Promise.all([
        User.findAll({ where: { isDeleted: false, ...inWindow }, attributes: ["id", "createdAt", "emailVerified"], raw: true }),
        Membership.findAll({ where: inWindow, attributes: ["UserId"], group: ["UserId"], raw: true }),
        Post.findAll({ where: { ...inWindow, status: "published" }, attributes: ["UserId"], group: ["UserId"], raw: true }),
        Comment.findAll({ where: inWindow, attributes: ["UserId"], group: ["UserId"], raw: true }),
      ]);
      const asSet = (rows) => new Set(rows.map((r) => r.UserId));
      res.json(buildFunnel({
        cohort,
        joined: asSet(joined),
        posted: asSet(posted),
        commented: asSet(commented),
        days,
        eventsEnabled: config.events.enabled === true,
      }));
    } catch (e) {
      next(e);
    }
  });

  // COM-ADM-10 (matrix ADM-10, O19-11n): community health baseline. No target
  // is set: these are the first numbers to compare against later.
  app.get("/api/v1/admin/health", auth, admin, async (req, res, next) => {
    try {
      const { User, Post, Comment, Message, Registration, Report } = M();
      const DAY = 86400_000;
      const now = Date.now();
      const at = (daysAgo) => new Date(now - daysAgo * DAY);
      const inLast = (d) => ({ createdAt: { [Op.gte]: at(d) } });
      // What counts as activity: [model, member column, extra filter].
      const SOURCES = [
        [Post, "UserId", { status: "published" }],
        [Comment, "UserId", {}],
        [Message, "SenderId", {}],
        [Registration, "UserId", { status: "registered" }],
      ];
      // Distinct members active in [from, to): one GROUP BY query per table,
      // so only member ids come back, never every activity row.
      const activeBetween = async (from, to) => {
        const who = new Set();
        for (const [Model, col, extra] of SOURCES) {
          const rows = await Model.findAll({
            where: { ...extra, createdAt: { [Op.gte]: from, [Op.lt]: to } },
            attributes: [col],
            group: [col],
            raw: true,
          });
          for (const r of rows) who.add(r[col]);
        }
        return who;
      };
      const [cohort, reports, recentPosts] = await Promise.all([
        User.findAll({
          where: { isDeleted: false, createdAt: { [Op.gte]: at(35), [Op.lt]: at(28) } },
          attributes: ["id", "createdAt"],
          raw: true,
        }),
        Report.count({ where: inLast(28) }),
        Post.count({ where: { ...inLast(28), status: "published" } }),
      ]);
      // Eight 7-day weeks ending now, oldest first (UTC dates).
      const weeks = [];
      for (let i = 7; i >= 0; i--) {
        const end = now - i * 7 * DAY;
        const start = end - 7 * DAY;
        const who = await activeBetween(new Date(start), new Date(end));
        weeks.push({ from: new Date(start).toISOString().slice(0, 10), to: new Date(end).toISOString().slice(0, 10), value: who.size });
      }
      // Week-4 return: the cohort joined 28 to 35 days ago, so their days 21 to
      // 28 fall in the last 14 days. Read activity for cohort members only.
      const ids = cohort.map((m) => m.id);
      const byUser = new Map();
      if (ids.length)
        for (const [Model, col, extra] of SOURCES) {
          const rows = await Model.findAll({
            where: { ...extra, [col]: { [Op.in]: ids }, createdAt: { [Op.gte]: at(14) } },
            attributes: [col, "createdAt"],
            raw: true,
          });
          for (const r of rows) (byUser.get(r[col]) || byUser.set(r[col], []).get(r[col])).push(new Date(r.createdAt).getTime());
        }
      let returned = 0;
      for (const m of cohort) {
        const joined = new Date(m.createdAt).getTime();
        if ((byUser.get(m.id) || []).some((t) => t >= joined + 21 * DAY && t < joined + 28 * DAY)) returned++;
      }
      res.json({
        generatedAt: new Date(now).toISOString(),
        timezone: "UTC",
        definitions: HEALTH_METRICS,
        target: null,
        weeklyActive: weeks.at(-1).value,
        weeklyActiveByWeek: weeks,
        week4Return: {
          cohortFrom: at(35).toISOString().slice(0, 10),
          cohortTo: at(28).toISOString().slice(0, 10),
          cohortSize: cohort.length,
          returned,
          ratePct: cohort.length ? Math.round((returned / cohort.length) * 1000) / 10 : null,
          // Fewer than 20 members: one person moves the share a lot.
          smallCohort: cohort.length < 20,
        },
        reportsPer100Posts: {
          periodDays: 28,
          reports,
          posts: recentPosts,
          value: recentPosts ? Math.round((reports / recentPosts) * 1000) / 10 : null,
        },
      });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAnalyticsRoutes };
