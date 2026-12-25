// -------------------------------------------------------------------------
// Fixed-window rate limiter with bounded memory.
//
// Single-node EC2 target: an in-process store is correct and fast. Every
// bucket carries its own reset time and a janitor sweeps expired buckets on
// an unref'd timer, so the map cannot grow without bound (the previous
// ad-hoc limiter never pruned login/signup buckets).
//
// Scaling note (documented in PRODUCTION_DEPLOYMENT_GUIDE.md): if the app is
// ever run on >1 instance, swap `store` for a Redis-backed implementation
// with the same get/incr interface; call sites do not change.
//
// RATE_LIMIT_DISABLED=true turns every limiter into a pass-through (used only
// by load tests); it is refused in production by assertProductionConfig.
// -------------------------------------------------------------------------
const store = new Map();

const sweep = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of store) if (bucket.reset <= now) store.delete(key);
}, 60_000);
sweep.unref?.();

export function createLimiter({
  name,
  windowMs,
  max,
  key = (req) => req.ip,
  error = "too_many_requests",
  // skip(req): true means this limiter ignores the request entirely.
  skip = null,
  // countIf(res): when set, a request is counted only after its answer is
  // known and only if countIf says so (for example: not a 400). The limit is
  // still checked before the route runs.
  countIf = null,
}) {
  return function limiter(req, res, next) {
    if (process.env.RATE_LIMIT_DISABLED === "true") return next();
    if (skip && skip(req)) return next();
    const now = Date.now();
    const id = `${name}:${key(req)}`;
    let bucket = store.get(id);
    if (!bucket || bucket.reset <= now) {
      bucket = { count: 0, reset: now + windowMs };
      store.set(id, bucket);
    }
    const resetIn = String(Math.ceil((bucket.reset - now) / 1000));
    res.set("RateLimit-Limit", String(max));
    res.set("RateLimit-Reset", resetIn);
    if (countIf) {
      if (bucket.count >= max) {
        res.set("RateLimit-Remaining", "0");
        res.set("Retry-After", resetIn);
        return res.status(429).json({ error });
      }
      res.set("RateLimit-Remaining", String(Math.max(0, max - bucket.count - 1)));
      res.on("finish", () => {
        if (!countIf(res)) return;
        // The window may have rolled over while the route ran.
        const b = store.get(id);
        if (b && b.reset > Date.now()) b.count += 1;
        else store.set(id, { count: 1, reset: Date.now() + windowMs });
      });
      return next();
    }
    bucket.count += 1;
    res.set("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      res.set("Retry-After", resetIn);
      return res.status(429).json({ error });
    }
    next();
  };
}

// Test helper: clear all counters.
export function resetLimiters() {
  store.clear();
}

// ---- Shared limiter instances -------------------------------------------
const MIN = 60_000;
const num = (v, d) => (v === undefined ? d : Number(v));

// Canonical form of a user-supplied value used inside a rate-limit key:
// trim, strip control and zero-width characters, lowercase, cap the length.
// Without this "a@x.com", " a@x.com" and "a@x.com\u0000" would each get a
// fresh bucket and bypass the limit.
export function normalizeKey(value, max = 254) {
  return String(value ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060\ufeff]/g, "")
    .trim()
    .toLowerCase()
    .slice(0, max);
}

// Broad safety net for every API call, per client IP.
export const apiLimiter = createLimiter({
  name: "api",
  windowMs: MIN,
  max: num(process.env.RATE_LIMIT_API_PER_MIN, 600),
});

// Credential endpoints: login / signup / reset. Keyed by IP + target email so a
// single attacker cannot spray one address, and one IP cannot spray many.
export const authLimiter = createLimiter({
  name: "auth",
  windowMs: 15 * MIN,
  max: num(process.env.RATE_LIMIT_AUTH_PER_15MIN, 30),
  key: (req) => `${req.ip}:${normalizeKey(req.body?.email)}`,
});

// Account creation: a per-IP cap regardless of the email used, so one address
// cannot mass-create accounts by varying the email. Override with
// RATE_LIMIT_SIGNUP_PER_IP_HOUR.
export const signupIpLimiter = createLimiter({
  name: "signup-ip",
  windowMs: 60 * MIN,
  max: num(process.env.RATE_LIMIT_SIGNUP_PER_IP_HOUR, 10),
  key: (req) => req.ip,
});

// Emails sent on behalf of a user (verification, reset): cost + spam vector.
export const emailLimiter = createLimiter({
  name: "email",
  windowMs: 60 * MIN,
  max: num(process.env.RATE_LIMIT_EMAIL_PER_HOUR, 6),
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
});

// Password-reset emails: keyed by the TARGET address (not the caller) so an
// attacker cannot mail-bomb a victim from many IPs. Applies uniformly to
// existing and unknown addresses, so the 429 leaks nothing about accounts.
export const forgotLimiter = createLimiter({
  name: "forgot",
  windowMs: 60 * MIN,
  max: num(process.env.RATE_LIMIT_FORGOT_PER_HOUR, 3),
  key: (req) => normalizeKey(req.body?.email) || req.ip,
});

// State-changing calls from a signed-in member (posting, commenting, etc.).
export const writeLimiter = createLimiter({
  name: "write",
  windowMs: MIN,
  max: num(process.env.RATE_LIMIT_WRITE_PER_MIN, 120),
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
});

// Payment initialization: protects the gateway quota and prevents order spam.
export const paymentLimiter = createLimiter({
  name: "payment",
  windowMs: 10 * MIN,
  max: num(process.env.RATE_LIMIT_PAYMENT_PER_10MIN, 20),
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
});

// Return page polling and the admin reconcile button: each call makes one
// gateway lookup. Separate bucket from checkout (the return page polls up to
// 10 times per payment, so it must not eat the checkout allowance).
export const paymentReturnLimiter = createLimiter({
  name: "payment_return",
  windowMs: 10 * MIN,
  max: num(process.env.RATE_LIMIT_PAYMENT_RETURN_PER_10MIN, 60),
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
});

// Staff moderation writes (mute, ban, lift, appeal decision), per staff
// member. Tighter than the general write limit: each one notifies a member
// and may email them. Only staff are counted (anyone else is refused by the
// route itself), and a refused or invalid request (status 400 or more) does
// not use up the staff member's count.
const STAFF = new Set(["moderator", "admin", "super_admin"]);
export const moderationLimiter = createLimiter({
  name: "moderation",
  windowMs: 10 * MIN,
  max: num(process.env.RATE_LIMIT_MODERATION_PER_10MIN, 30),
  key: (req) => `u:${req.user.id}`,
  skip: (req) => !req.user || !STAFF.has(req.user.role),
  countIf: (res) => res.statusCode < 400,
});

// Admin user management writes (create, edit, verify, reset link, force logout,
// unlock, notes), per staff member. Several of them send email. Refused or
// invalid requests (400 or more) are not counted.
export const adminUsersLimiter = createLimiter({
  name: "admin_users",
  windowMs: 10 * MIN,
  max: num(process.env.RATE_LIMIT_ADMIN_USERS_PER_10MIN, 60),
  key: (req) => `u:${req.user.id}`,
  skip: (req) => !req.user || !STAFF.has(req.user.role),
  countIf: (res) => res.statusCode < 400,
});

// Broadcast reads (list, detail, config, segment count and preview), per staff
// member. The segment routes run COUNT queries over the members table.
export const adminBroadcastReadLimiter = createLimiter({
  name: "admin_broadcast_read",
  windowMs: MIN,
  max: num(process.env.RATE_LIMIT_ADMIN_BROADCAST_READ_PER_MIN, 120),
  key: (req) => `u:${req.user.id}`,
  skip: (req) => !req.user || !STAFF.has(req.user.role),
});

// Hub content writes (save draft, publish, roll back), per staff member
// (COM-ADM-11). Refused or invalid requests (400 or more) are not counted.
export const hubContentLimiter = createLimiter({
  name: "hub-content",
  windowMs: 10 * MIN,
  max: num(process.env.RATE_LIMIT_HUB_CONTENT_PER_10MIN, 30),
  key: (req) => `u:${req.user.id}`,
  skip: (req) => !req.user || !STAFF.has(req.user.role),
  countIf: (res) => res.statusCode < 400,
});

// A member sending an appeal. One appeal per action is already enforced;
// this stops a member probing many action ids.
export const appealLimiter = createLimiter({
  name: "appeal",
  windowMs: 60 * MIN,
  max: num(process.env.RATE_LIMIT_APPEAL_PER_HOUR, 5),
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
});

// The browser's tour_done event (COM-SHC-05b): 10 per member per hour.
// Poll votes: 30 per member per 10 minutes (one vote per poll is final, so
// this only stops probing many poll ids).
export const pollVoteLimiter = createLimiter({
  name: "poll-vote",
  windowMs: 10 * MIN,
  max: num(process.env.RATE_LIMIT_POLL_VOTE_PER_10MIN, 30),
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
});

export const eventsLimiter = createLimiter({
  name: "events",
  windowMs: 60 * MIN,
  max: num(process.env.RATE_LIMIT_EVENTS_PER_HOUR, 10),
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
});

// Browser CSP violation reports (no sign-in): 60 per IP per 10 minutes.
export const cspReportLimiter = createLimiter({
  name: "csp-report",
  windowMs: 10 * MIN,
  max: num(process.env.RATE_LIMIT_CSP_REPORT_PER_10MIN, 60),
});

// A member proposing a new community (flag communities.member_create): 3 per day.
export const communityCreateLimiter = createLimiter({
  name: "community-create",
  windowMs: 24 * 60 * MIN,
  max: num(process.env.RATE_LIMIT_COMMUNITY_CREATE_PER_DAY, 3),
  key: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`),
  countIf: (res) => res.statusCode < 400,
});

export default { cspReportLimiter, communityCreateLimiter, createLimiter, normalizeKey, signupIpLimiter, pollVoteLimiter, eventsLimiter, apiLimiter, authLimiter, emailLimiter, forgotLimiter, writeLimiter, paymentLimiter, paymentReturnLimiter, moderationLimiter, adminUsersLimiter, adminBroadcastReadLimiter, hubContentLimiter, appealLimiter, resetLimiters };
