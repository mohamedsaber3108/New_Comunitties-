// -------------------------------------------------------------------------
// Centralized runtime configuration.
// Reads process.env once, applies safe defaults, and exposes a typed-ish
// config object. Nothing here throws at import time so tests and local dev
// keep working without any .env file; production-only requirements are
// validated explicitly via assertProductionConfig().
// -------------------------------------------------------------------------

const bool = (v, fallback = false) =>
  v === undefined ? fallback : String(v).toLowerCase() === "true";
const num = (v, fallback) => (v === undefined ? fallback : Number(v));
const finite = (v, fallback) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? fallback : Number(v));
const str = (v, fallback = "") => (v === undefined ? fallback : String(v));
const list = (v) =>
  str(v)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export const config = {
  env: str(process.env.NODE_ENV, "development"),
  isProduction: process.env.NODE_ENV === "production",
  isTest: process.env.NODE_ENV === "test",
  port: num(process.env.PORT, 3001),
  // Bind address. Loopback by default: nginx is the only public listener.
  host: str(process.env.HOST, "127.0.0.1"),

  // Public origin of the app (used in email links, CORS/origin checks).
  appOrigin: str(process.env.APP_ORIGIN, "http://127.0.0.1:3001"),
  frontendUrl: str(
    process.env.FRONTEND_URL || process.env.APP_ORIGIN,
    "http://127.0.0.1:3001",
  ),

  // Security
  cookieSecure: bool(process.env.COOKIE_SECURE, process.env.NODE_ENV === "production"),
  sessionDays: num(process.env.SESSION_DAYS, 30),
  registrationEnabled: process.env.REGISTRATION_ENABLED !== "false",
  // When true, email verification is required before protected access.
  requireEmailVerification: bool(process.env.REQUIRE_EMAIL_VERIFICATION, true),
  trustedOrigins: list(process.env.TRUSTED_ORIGINS),

  // Google sign-in (OIDC). Both values come from a Google Cloud OAuth client.
  google: {
    clientId: str(process.env.GOOGLE_CLIENT_ID),
    clientSecret: str(process.env.GOOGLE_CLIENT_SECRET),
  },

  // Two-factor auth (TOTP). The per-user secret is encrypted at rest with
  // AES-256-GCM using MFA_ENCRYPTION_KEY (64 hex chars = 32 bytes).
  // When REQUIRE_ADMIN_MFA=true, moderator/admin/super_admin accounts without
  // MFA enrolled are refused on privileged routes until they enrol.
  mfa: {
    encryptionKey: str(process.env.MFA_ENCRYPTION_KEY),
    requireForAdmins: bool(process.env.REQUIRE_ADMIN_MFA, false),
    issuer: str(process.env.MFA_ISSUER, "USAM Communities"),
    // Owner recovery switch: lets production start without staff MFA so a
    // locked-out staff account can be recovered. Logs a loud warning at boot.
    allowStaffWithoutMfa: bool(process.env.ALLOW_STAFF_WITHOUT_MFA, false),
  },

  // Web push (VAPID). Push stays OFF unless all three are set AND the
  // feature flag push.enabled is switched on. Generate keys with
  // `node scripts/generate-vapid-keys.mjs`.
  push: {
    publicKey: str(process.env.VAPID_PUBLIC_KEY),
    privateKey: str(process.env.VAPID_PRIVATE_KEY),
    subject: str(process.env.VAPID_SUBJECT),
  },
  // Referrals: most rewarded invites one member can earn per rolling day.
  referralDailyCap: Math.max(1, Math.floor(finite(process.env.REFERRAL_DAILY_CAP, 20))),

  // Staff (moderator/admin/super_admin) sessions are shorter than member
  // sessions (SESSION_DAYS): idle timeout and absolute lifetime.
  staffSession: {
    idleMin: num(process.env.STAFF_SESSION_IDLE_MIN, 30),
    maxHours: num(process.env.STAFF_SESSION_MAX_HOURS, 8),
  },

  // Coupon guardrails (P-05, PRICING_RESEARCH s.8 and 12a). Defaults taken,
  // owner may change: a partial discount is at most 40% of the price, and a
  // discounted price that is still paid may not drop below the floor (gateway
  // fee plus cost; 10 EGP is a placeholder until real costs are known).
  // A 100% code (price 0) is a scholarship grant: no gateway fee, audited.
  coupons: {
    // A bad value falls back to the default; the cap is kept within 0-100.
    maxDiscountPct: Math.min(100, Math.max(0, finite(process.env.COUPON_MAX_DISCOUNT_PCT, 40))),
    priceFloorEgp: Math.max(0, finite(process.env.COUPON_PRICE_FLOOR_EGP, 10)),
  },

  // Email (AWS SES by default; console transport in dev/test)
  email: {
    provider: str(process.env.EMAIL_PROVIDER, "console"), // console | ses | smtp
    from: str(process.env.EMAIL_FROM, "USAM Communities <no-reply@usam.local>"),
    replyTo: str(process.env.EMAIL_REPLY_TO, ""),
    sesRegion: str(process.env.AWS_SES_REGION || process.env.AWS_REGION, "us-east-1"),
    // SES credentials come from the standard AWS SDK provider chain
    // (env vars, shared config, or EC2 instance role). We never read raw
    // secrets here beyond what the SDK resolves.
    configured: !!(
      process.env.EMAIL_PROVIDER === "ses" ||
      process.env.EMAIL_PROVIDER === "smtp"
    ),
    smtp: {
      host: str(process.env.SMTP_HOST),
      port: num(process.env.SMTP_PORT, 587),
      user: str(process.env.SMTP_USER),
      pass: str(process.env.SMTP_PASS),
      secure: bool(process.env.SMTP_SECURE, false),
    },
  },

  // Card payments: Mastercard Payment Gateway Services (MPGS) of Bank of
  // Alexandria, Hosted Checkout. Everything comes from the environment.
  // PAYMENTS_ENABLED defaults to false; the MPGS_* values are REQUIRED only
  // when it is true (see mpgsConfigErrors).
  mpgs: {
    enabled: bool(process.env.PAYMENTS_ENABLED, false),
    merchantId: str(process.env.MPGS_MERCHANT_ID),
    apiPassword: str(process.env.MPGS_API_PASSWORD),
    gatewayUrl: str(process.env.MPGS_GATEWAY_URL),
    webhookSecret: str(process.env.MPGS_WEBHOOK_SECRET),
    apiVersion: str(process.env.MPGS_API_VERSION, "100"),
    currency: str(process.env.MPGS_CURRENCY, "EGP").toUpperCase(),
    // Pending attempts older than this are re-checked by the reconcile job.
    reconcileAfterMin: Math.max(1, finite(process.env.MPGS_RECONCILE_AFTER_MIN, 10)),
    configured: !!(
      process.env.MPGS_MERCHANT_ID &&
      process.env.MPGS_API_PASSWORD &&
      process.env.MPGS_GATEWAY_URL &&
      process.env.MPGS_WEBHOOK_SECRET
    ),
  },

  // Storage (AWS S3 for media; local disk fallback for dev)
  storage: {
    driver: str(process.env.STORAGE_DRIVER, "local"), // local | s3
    localDir: str(process.env.MEDIA_ROOT, "./media"),
    localPublicPath: str(process.env.MEDIA_PUBLIC_PATH, "/media"),
    s3Bucket: str(process.env.S3_BUCKET),
    s3Region: str(process.env.S3_REGION || process.env.AWS_REGION, "us-east-1"),
    s3PublicBaseUrl: str(process.env.S3_PUBLIC_BASE_URL),
    maxUploadBytes: num(process.env.MAX_UPLOAD_BYTES, 10 * 1024 * 1024),
  },

  // First-party product events (COM-SHC-05). Off until the owner turns it on.
  events: {
    enabled: bool(process.env.EVENTS_ENABLED, false),
    retentionDays: Math.max(1, finite(process.env.EVENT_RETENTION_DAYS, 180)),
  },

  // New-member review (B14). For this many days after sign-up, a member's
  // posts wait hidden in the moderators' Reports queue (reason
  // "new_member_review") until a moderator publishes them. 0 = off.
  newMemberReviewDays: Math.max(0, finite(process.env.NEW_MEMBER_REVIEW_DAYS, 0)),

  // Event reminder emails (server/event-reminders.js). Off until the owner
  // turns them on; then registered members get one email this many hours
  // before the start.
  eventReminders: {
    enabled: bool(process.env.EVENT_REMINDERS_ENABLED, false),
    hoursBefore: Math.max(1, finite(process.env.EVENT_REMINDER_HOURS, 24)),
  },

  // Admin broadcasts. The email channel stays OFF until the owner picks an
  // email provider and sets BROADCAST_EMAIL_ENABLED=true.
  broadcast: {
    emailEnabled: bool(process.env.BROADCAST_EMAIL_ENABLED, false),
    maxPerDay: Math.max(1, num(process.env.BROADCAST_MAX_PER_DAY, 2000)),
    approvalThreshold: 500,
    batchSize: 200,
    batchDelayMs: num(process.env.BROADCAST_BATCH_DELAY_MS, 250),
    // A row left in "sending" is only recovered after this long (another runner may still own it).
    recoverAfterMs: 5 * 60_000,
    // A broadcast may grow this much past the count the approval was given for.
    growthTolerance: 1.1,
  },

  // Background worker
  worker: {
    enabled: bool(process.env.WORKER_ENABLED, true),
    intervalMs: num(process.env.WORKER_INTERVAL_MS, 5000),
    batchSize: num(process.env.WORKER_BATCH_SIZE, 10),
  },

  // Observability
  logLevel: str(process.env.LOG_LEVEL, process.env.NODE_ENV === "production" ? "info" : "debug"),
  sentryDsn: str(process.env.SENTRY_DSN),
};

// MPGS settings are required only when PAYMENTS_ENABLED=true. Returns a list
// of clear startup errors (empty when payments are off or fully configured).
// The server calls this at boot in every environment, not only production.
export function mpgsConfigErrors(m = config.mpgs) {
  if (!m.enabled) return [];
  const errors = [];
  const need = [
    ["MPGS_MERCHANT_ID", m.merchantId],
    ["MPGS_API_PASSWORD", m.apiPassword],
    ["MPGS_GATEWAY_URL", m.gatewayUrl],
    ["MPGS_WEBHOOK_SECRET", m.webhookSecret],
  ].filter(([, v]) => !v);
  if (need.length)
    errors.push(`PAYMENTS_ENABLED=true requires ${need.map(([k]) => k).join(", ")}.`);
  if (m.gatewayUrl) {
    let ok = false;
    try {
      const u = new URL(m.gatewayUrl);
      const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
      // Plain http is allowed only for a loopback mock outside production.
      // Origin only: API calls and the Checkout.js URL are both built from it.
      ok =
        !u.username &&
        !u.password &&
        u.pathname === "/" &&
        !u.search &&
        !u.hash &&
        (u.protocol === "https:" || (u.protocol === "http:" && loopback && process.env.NODE_ENV !== "production"));
    } catch {
      // not a URL: ok stays false and the error below is reported
    }
    if (!ok) errors.push("MPGS_GATEWAY_URL must be a valid https URL with no path, query or hash (for example https://test-gateway.example.com).");
  }
  if (!/^\d{2,3}$/.test(String(m.apiVersion)))
    errors.push("MPGS_API_VERSION must be a number such as 100.");
  if (!/^[A-Z]{3}$/.test(String(m.currency)))
    errors.push("MPGS_CURRENCY must be a 3-letter ISO code (EGP).");
  return errors;
}

// Validate production-critical settings. Call this at boot when
// NODE_ENV=production so misconfiguration fails fast and loudly rather than
// silently degrading security.
export function assertProductionConfig() {
  if (!config.isProduction) return { ok: true, warnings: [] };
  const errors = [];
  const warnings = [];

  const dialect = (process.env.DB_DIALECT || "sqlite").toLowerCase();
  if (!["postgres", "postgresql", "mysql"].includes(dialect))
    errors.push("DB_DIALECT must be 'postgres' in production (SQLite is for dev/test only).");
  if (dialect !== "sqlite" && !process.env.DATABASE_URL && !process.env.DB_HOST)
    errors.push("Set DATABASE_URL (or DB_HOST/DB_NAME/DB_USER/DB_PASSWORD).");
  // STAGING_INSECURE_HTTP=true: an explicit, temporary staging switch for a
  // server that has no domain/TLS yet (plain http://<ip>). It downgrades ONLY
  // the three HTTPS checks below to warnings; every other check still applies.
  // Never set it on the real public site - sessions travel unencrypted.
  const httpStaging = process.env.STAGING_INSECURE_HTTP === "true";
  const httpsIssue = (msg) => (httpStaging ? warnings : errors).push(msg);
  if (httpStaging)
    warnings.push("STAGING_INSECURE_HTTP=true: running WITHOUT HTTPS. Staging only - add a domain + TLS and remove this before launch.");
  if (!/^https:\/\//.test(config.appOrigin))
    httpsIssue("APP_ORIGIN must be the public HTTPS origin (used for CSRF checks and email links).");
  if (!/^https:\/\//.test(config.frontendUrl))
    httpsIssue("FRONTEND_URL must be HTTPS (it is embedded in verification/reset emails).");
  if (!config.cookieSecure)
    httpsIssue("COOKIE_SECURE must be true in production (session cookie would travel over HTTP).");
  if (process.env.RATE_LIMIT_DISABLED === "true")
    errors.push("RATE_LIMIT_DISABLED=true is not allowed in production.");
  // If verification is required but mail can't be delivered, NOBODY could ever
  // verify and registration would silently produce unusable accounts.
  if (config.email.provider === "console" && config.requireEmailVerification && config.registrationEnabled)
    errors.push("EMAIL_PROVIDER=console with REQUIRE_EMAIL_VERIFICATION=true: users could never verify. Configure ses/smtp, or set REGISTRATION_ENABLED=false.");
  if (config.email.provider === "ses" && !/<?[^<>@\s]+@[^<>@\s]+\.[^<>\s]+>?$/.test(config.email.from))
    errors.push("EMAIL_FROM must be a verified SES sender address.");
  if (config.email.provider === "smtp" && !config.email.smtp.host)
    errors.push("EMAIL_PROVIDER=smtp requires SMTP_HOST.");
  if (config.storage.driver === "s3" && !config.storage.s3Bucket)
    errors.push("STORAGE_DRIVER=s3 requires S3_BUCKET.");
  errors.push(...mpgsConfigErrors(config.mpgs));
  if (!!config.google.clientId !== !!config.google.clientSecret)
    errors.push("Set BOTH GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or neither to disable Google sign-in).");
  if (config.mfa.encryptionKey && !/^[0-9a-fA-F]{64}$/.test(config.mfa.encryptionKey))
    errors.push("MFA_ENCRYPTION_KEY must be 64 hex characters (generate with: openssl rand -hex 32).");
  if (config.mfa.requireForAdmins && !config.mfa.encryptionKey)
    errors.push("REQUIRE_ADMIN_MFA=true requires MFA_ENCRYPTION_KEY.");
  // Staff MFA start guard. ALLOW_STAFF_WITHOUT_MFA=true is the documented
  // owner escape (recover a locked-out staff account); it downgrades to a
  // loud warning.
  if (config.mfa.allowStaffWithoutMfa)
    warnings.push("ALLOW_STAFF_WITHOUT_MFA=true: staff MFA is NOT enforced. Recovery use only - enrol staff, set REQUIRE_ADMIN_MFA=true and remove this.");
  else {
    if (!config.mfa.requireForAdmins)
      errors.push("Production requires REQUIRE_ADMIN_MFA=true (or the owner recovery escape ALLOW_STAFF_WITHOUT_MFA=true).");
    if (!config.mfa.encryptionKey)
      errors.push("Production requires MFA_ENCRYPTION_KEY (or the owner recovery escape ALLOW_STAFF_WITHOUT_MFA=true).");
  }
  const pushSet = [config.push.publicKey, config.push.privateKey, config.push.subject].filter(Boolean).length;
  if (pushSet > 0 && pushSet < 3)
    errors.push("Set ALL of VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (or none to keep web push off).");
  if (config.push.subject && !/^(mailto:|https:\/\/)/.test(config.push.subject))
    errors.push("VAPID_SUBJECT must start with mailto: or https://.");
  if (!config.push.publicKey)
    warnings.push("VAPID keys are not set; web push is off (run scripts/generate-vapid-keys.mjs to create them).");
  if (!config.mfa.encryptionKey)
    warnings.push("MFA_ENCRYPTION_KEY is not set; two-factor enrolment is unavailable (409 mfa_unavailable). Set it before launch.");
  if (config.storage.driver === "local")
    warnings.push("STORAGE_DRIVER is 'local'; uploads will not survive instance replacement. Use s3.");
  if (!config.mpgs.enabled)
    warnings.push("PAYMENTS_ENABLED is false; paid plans stay pending until an admin confirms payment manually.");
  if (!config.sentryDsn)
    warnings.push("No error-tracking DSN; rely on CloudWatch log alarms (see PRODUCTION_DEPLOYMENT_GUIDE.md).");

  return { ok: errors.length === 0, errors, warnings };
}

export default config;
