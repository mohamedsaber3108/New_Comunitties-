import { Sequelize, DataTypes } from "sequelize";
import fs from "node:fs";
import { perksCatalog } from "../src/perks-data.js";
import { buildSearchText } from "./search-text.js";
import { seedPlanPrices } from "./plan-pricing.js";
import { seedEntitlements } from "./seed/entitlements.js";

// -------------------------------------------------------------------------
// Multi-dialect connection factory
// -------------------------------------------------------------------------
// Supported dialects (via DB_DIALECT):
//   - "sqlite"   : local development + automated tests (default)
//   - "mysql"    : legacy production target (retained for compatibility)
//   - "postgres" : production target (AWS RDS PostgreSQL)
//
// A full DATABASE_URL is honored first when present (preferred on RDS/Heroku-
// style platforms); otherwise discrete DB_* variables are used. SQLite stays
// the default so dev and CI never touch a networked database.
// -------------------------------------------------------------------------
export const DB_DIALECT = (process.env.DB_DIALECT || "sqlite").toLowerCase();
export const isMysql = DB_DIALECT === "mysql";
export const isPostgres = DB_DIALECT === "postgres" || DB_DIALECT === "postgresql";
export const isSqlite = !isMysql && !isPostgres;

function buildSslOption() {
  // Explicit CA bundle (e.g. the RDS global bundle) enables strict verification.
  if (process.env.DB_SSL_CA) {
    return {
      ssl: {
        ca: fs.readFileSync(process.env.DB_SSL_CA, "utf8"),
        rejectUnauthorized: true,
      },
    };
  }
  // DB_SSL=true without a CA enables TLS (managed RDS endpoints speak TLS);
  // rejectUnauthorized is relaxed only because managed CAs are not always on
  // the box. Provide DB_SSL_CA in production for full verification.
  if (process.env.DB_SSL === "true") {
    return { ssl: { require: true, rejectUnauthorized: false } };
  }
  return {};
}

const poolConfig = {
  max: Number(process.env.DB_POOL_MAX || 10),
  min: Number(process.env.DB_POOL_MIN || 0),
  acquire: Number(process.env.DB_POOL_ACQUIRE || 30000),
  idle: Number(process.env.DB_POOL_IDLE || 10000),
};

function createSequelize() {
  const logging =
    process.env.DB_LOGGING === "true" ? (msg) => console.log(msg) : false;

  if (isSqlite) {
    return new Sequelize({
      dialect: "sqlite",
      storage: process.env.SQLITE_PATH || "./data/usam.sqlite",
      logging,
      pool: poolConfig,
    });
  }

  const dialect = isPostgres ? "postgres" : "mysql";
  const common = {
    dialect,
    logging,
    pool: poolConfig,
    define: isPostgres
      ? {}
      : { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" },
    dialectOptions: isPostgres
      ? { ...buildSslOption() }
      : { charset: "utf8mb4", ...buildSslOption() },
  };

  if (process.env.DATABASE_URL) {
    return new Sequelize(process.env.DATABASE_URL, common);
  }

  return new Sequelize(
    process.env.DB_NAME || "usam_hub",
    process.env.DB_USER || "usam",
    process.env.DB_PASSWORD || "",
    {
      host: process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.DB_PORT || (isPostgres ? 5432 : 3306)),
      ...common,
    },
  );
}

export const sequelize = createSequelize();

// Folded text used by /search (migration 0015). Kept out of default selects.
const searchColumn = { searchText: { type: DataTypes.TEXT, field: "search_text" } };
const hideSearchText = { defaultScope: { attributes: { exclude: ["searchText"] } } };
const common = {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
};
export const User = sequelize.define("User", {
  ...common,
  name: { type: DataTypes.STRING(100), allowNull: false },
  username: { type: DataTypes.STRING(50), allowNull: false, unique: true },
  email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
  passwordHash: { type: DataTypes.STRING, allowNull: false },
  role: {
    type: DataTypes.ENUM("member", "moderator", "admin", "super_admin"),
    defaultValue: "member",
  },
  persona: {
    type: DataTypes.ENUM(
      "launchpad",
      "freelancespace",
      "hrconnect",
      "studentzone",
    ),
    defaultValue: "launchpad",
  },
  bio: { type: DataTypes.STRING(400), defaultValue: "" },
  // One-line headline shown under the name (migration 0027, onboarding step 2).
  headline: { type: DataTypes.STRING(120), defaultValue: "" },
  location: { type: DataTypes.STRING(100), defaultValue: "" },
  skills: { type: DataTypes.TEXT, defaultValue: "[]" },
  avatarUrl: { type: DataTypes.STRING(500), defaultValue: "" },
  discoverable: { type: DataTypes.BOOLEAN, defaultValue: false },
  messagesEnabled: { type: DataTypes.BOOLEAN, defaultValue: false },
  // Migration 0029: who may start a DM, and whether "Seen" is shared.
  dmPolicy: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "followed-or-requests" },
  readReceiptsEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  // Migration 0031: how many passkeys the member has (kept in step by server/passkeys.js).
  passkeyCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  language: { type: DataTypes.ENUM("ar", "en"), defaultValue: "ar" },
  // Optional contact number, set by an admin (migration 0019). Masked for non-super_admin.
  phone: { type: DataTypes.STRING(32) },
  // --- Identity / email verification -----------------------------------
  emailVerified: { type: DataTypes.BOOLEAN, defaultValue: false },
  emailVerifiedAt: { type: DataTypes.DATE },
  // --- Account lifecycle / soft delete ---------------------------------
  status: {
    type: DataTypes.ENUM("active", "suspended", "deleted"),
    defaultValue: "active",
  },
  isDeleted: { type: DataTypes.BOOLEAN, defaultValue: false },
  deletedAt: { type: DataTypes.DATE },
  purgedAt: { type: DataTypes.DATE },
  suspendedAt: { type: DataTypes.DATE },
  // Set by an admin ban (migration 0022). A banned account is also status "suspended".
  bannedAt: { type: DataTypes.DATE },
  suspensionReason: { type: DataTypes.STRING(400), defaultValue: "" },
  // --- Security tracking -----------------------------------------------
  lastLoginAt: { type: DataTypes.DATE },
  failedLoginCount: { type: DataTypes.INTEGER, defaultValue: 0 },
  lockedUntil: { type: DataTypes.DATE },
  passwordChangedAt: { type: DataTypes.DATE },
  // --- Two-factor auth (TOTP) -------------------------------------------
  // mfaSecretEnc: AES-GCM ciphertext of the base32 secret (pending until
  // mfaEnabledAt is set). mfaRecoveryHashes: JSON array of SHA-256 hashes of
  // unused single-use recovery codes. mfaLastStep: last accepted TOTP time
  // step (blocks code replay).
  mfaSecretEnc: { type: DataTypes.TEXT },
  mfaEnabledAt: { type: DataTypes.DATE },
  mfaRecoveryHashes: { type: DataTypes.TEXT },
  mfaLastStep: { type: DataTypes.BIGINT },
  // --- Future SSO (nullable now; no behavior change) -------------------
  googleId: { type: DataTypes.STRING(64) },
  // "Help improve the hub" (COM-SHC-05). Off until the member turns it on.
  analyticsConsent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  authProvider: {
    type: DataTypes.ENUM("password", "google"),
    defaultValue: "password",
  },
  ...searchColumn,
}, hideSearchText);
export const Session = sequelize.define("Session", {
  ...common,
  tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  // Device/session metadata for the "sessions & devices" management UI.
  ip: { type: DataTypes.STRING(64), defaultValue: "" },
  userAgent: { type: DataTypes.STRING(400), defaultValue: "" },
  lastSeenAt: { type: DataTypes.DATE },
  revokedAt: { type: DataTypes.DATE },
  // Admin id when an admin is impersonating this user: read-only, 15 minutes (migration 0022).
  impersonatedById: { type: DataTypes.UUID },
});
// -------------------------------------------------------------------------
// Identity tokens: email verification + password reset.
// Only SHA-256 hashes of tokens are stored; raw tokens live only in the
// email link. Single-use (consumedAt) with expiry.
// -------------------------------------------------------------------------
export const VerificationToken = sequelize.define("VerificationToken", {
  ...common,
  purpose: {
    type: DataTypes.ENUM("email_verify", "password_reset"),
    allowNull: false,
  },
  tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  consumedAt: { type: DataTypes.DATE },
});
// -------------------------------------------------------------------------
// Outbox: durable record of asynchronous work (emails, webhooks, jobs).
// A background worker claims rows, processes them, and records attempts so
// delivery can be retried with backoff and inspected. No work is silently
// "fire and forget".
// -------------------------------------------------------------------------
export const OutboxMessage = sequelize.define(
  "OutboxMessage",
  {
    ...common,
    kind: { type: DataTypes.STRING(60), allowNull: false },
    payload: { type: DataTypes.TEXT, defaultValue: "{}" },
    status: {
      type: DataTypes.ENUM("pending", "processing", "sent", "failed", "dead"),
      defaultValue: "pending",
    },
    attempts: { type: DataTypes.INTEGER, defaultValue: 0 },
    maxAttempts: { type: DataTypes.INTEGER, defaultValue: 6 },
    nextAttemptAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    lastError: { type: DataTypes.TEXT, defaultValue: "" },
    lockedAt: { type: DataTypes.DATE },
  },
  {
    indexes: [
      { fields: ["status", "nextAttemptAt"] },
      { fields: ["kind"] },
    ],
  },
);
export const Community = sequelize.define("Community", {
  ...common,
  slug: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  nameAr: DataTypes.STRING,
  nameEn: DataTypes.STRING,
  descriptionAr: DataTypes.TEXT,
  descriptionEn: DataTypes.TEXT,
  accent: DataTypes.STRING(16),
  isOfficial: { type: DataTypes.BOOLEAN, defaultValue: true },
  // Admin community management (migration 0020): rules text, cover image (a
  // MediaAsset id), visibility and archive. archivedAt null = active.
  rulesAr: DataTypes.TEXT,
  rulesEn: DataTypes.TEXT,
  coverAssetId: { type: DataTypes.UUID, allowNull: true },
  visibility: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "public" },
  archivedAt: { type: DataTypes.DATE, allowNull: true },
  // Member-created communities (migration 0037, flag communities.member_create):
  // "pending" or "rejected" while archivedAt is set by the request itself; NULL
  // for every community an admin made or approved. Pending ones stay hidden
  // from every public query because they are archived.
  reviewStatus: { type: DataTypes.STRING(16), allowNull: true },
});
export const Membership = sequelize.define(
  "Membership",
  { ...common },
  { indexes: [{ unique: true, fields: ["UserId", "CommunityId"] }] },
);
export const Post = sequelize.define("Post", {
  ...common,
  body: { type: DataTypes.TEXT, allowNull: false },
  status: {
    type: DataTypes.ENUM("published", "hidden", "held", "deleted"),
    defaultValue: "published",
  },
  // Content rule (migration 0020) that flagged this post; null = none.
  flaggedRuleId: { type: DataTypes.UUID, allowNull: true },
  // Pinned posts (item 14): set while a moderator keeps the post at the top
  // of its community feed. NULL = not pinned.
  pinnedAt: { type: DataTypes.DATE, allowNull: true },
  pinnedBy: { type: DataTypes.UUID, allowNull: true },
  // Rich body (migration 0030): the validated JSON document from
  // src/richText.js. `body` always holds its plain-text projection, so old
  // clients, search and mentions keep working. NULL = plain-text post.
  bodyRich: { type: DataTypes.TEXT, allowNull: true },
  // Migration 0034: set when the author edits the text. NULL = never edited.
  editedAt: { type: DataTypes.DATE, allowNull: true },
  ...searchColumn,
}, hideSearchText);
// Uploaded media owned by a member (post images). Unattached uploads
// (PostId null) older than a day are removed by housekeeping.
export const MediaAsset = sequelize.define(
  "MediaAsset",
  {
    ...common,
    purpose: { type: DataTypes.ENUM("post_image"), allowNull: false, defaultValue: "post_image" },
    storageKey: { type: DataTypes.STRING(300), allowNull: false },
    url: { type: DataTypes.STRING(500), allowNull: false },
    mimeType: { type: DataTypes.STRING(60), allowNull: false },
    sizeBytes: { type: DataTypes.INTEGER, allowNull: false },
    width: DataTypes.INTEGER,
    height: DataTypes.INTEGER,
    position: { type: DataTypes.INTEGER, defaultValue: 0 },
    alt: { type: DataTypes.STRING(300), defaultValue: "" },
  },
  { indexes: [{ fields: ["PostId"] }, { fields: ["UserId", "createdAt"] }] },
);
export const Comment = sequelize.define("Comment", {
  ...common,
  body: { type: DataTypes.TEXT, allowNull: false },
  // published | hidden | held | deleted (migration 0020).
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "published" },
  flaggedRuleId: { type: DataTypes.UUID, allowNull: true },
  // Threads (migration 0030). parentCommentId NULL = top level (depth 1).
  // depth is capped at 3: a reply to a depth-3 comment attaches to its parent.
  parentCommentId: { type: DataTypes.UUID, allowNull: true },
  depth: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  bodyRich: { type: DataTypes.TEXT, allowNull: true },
  editedAt: { type: DataTypes.DATE, allowNull: true }, // migration 0034, as on Post
}, { indexes: [{ fields: ["PostId", "parentCommentId", "createdAt"] }] });
// A like on a comment (same model and limits as the post Reaction).
export const CommentReaction = sequelize.define(
  "CommentReaction",
  { ...common },
  { indexes: [{ unique: true, fields: ["UserId", "CommentId"] }, { fields: ["CommentId"] }] },
);
// Auto-saved composer drafts (one per member and context, e.g. "post:<slug>"
// or "reply:<postId>:<commentId>"). Deleted when the member publishes.
export const Draft = sequelize.define(
  "Draft",
  {
    ...common,
    context: { type: DataTypes.STRING(120), allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false },
  },
  { indexes: [{ unique: true, fields: ["UserId", "context"] }] },
);
export const Reaction = sequelize.define(
  "Reaction",
  { ...common },
  { indexes: [{ unique: true, fields: ["UserId", "PostId"] }] },
);
export const Bookmark = sequelize.define(
  "Bookmark",
  { ...common },
  { indexes: [{ unique: true, fields: ["UserId", "PostId"] }] },
);
// Polls in posts (item 13). One poll per post (unique PostId), 2 to 6 options,
// one final vote per member per poll (unique PollId + UserId). Voter identity
// is stored only for that uniqueness and is never sent to clients.
export const Poll = sequelize.define(
  "Poll",
  {
    ...common,
    question: { type: DataTypes.STRING(200), allowNull: false },
    closesAt: { type: DataTypes.DATE, allowNull: true },
  },
  { indexes: [{ unique: true, fields: ["PostId"] }] },
);
export const PollOption = sequelize.define(
  "PollOption",
  {
    ...common,
    text: { type: DataTypes.STRING(100), allowNull: false },
    position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  },
  { indexes: [{ fields: ["PollId"] }] },
);
export const PollVote = sequelize.define(
  "PollVote",
  { ...common },
  { indexes: [{ unique: true, fields: ["PollId", "UserId"] }, { fields: ["PollOptionId"] }] },
);
export const Event = sequelize.define("Event", {
  ...common,
  title: { type: DataTypes.STRING(160), allowNull: false },
  description: DataTypes.TEXT,
  startsAt: { type: DataTypes.DATE, allowNull: false },
  endsAt: DataTypes.DATE,
  timezone: { type: DataTypes.STRING(60), defaultValue: "Africa/Cairo" },
  venue: DataTypes.STRING(200),
  capacity: { type: DataTypes.INTEGER, allowNull: false },
  status: {
    type: DataTypes.ENUM("draft", "published", "cancelled"),
    defaultValue: "draft",
  },
  priceType: { type: DataTypes.ENUM("free", "paid"), defaultValue: "free" },
  // Whole EGP; only meaningful when priceType = "paid".
  priceEgp: { type: DataTypes.INTEGER, defaultValue: 0 },
  ...searchColumn,
}, hideSearchText);
// Keep search_text in step with the searchable fields on create and on any
// save that changes them. Skipped when a field was not loaded (partial select).
function keepSearchText(model, fields) {
  model.beforeSave((row, options) => {
    const loaded = row._options?.attributes;
    if (!row.isNewRecord && Array.isArray(loaded) && fields.some((f) => !loaded.includes(f))) return;
    if (row.isNewRecord || fields.some((f) => row.changed(f))) {
      row.searchText = buildSearchText(...fields.map((f) => row.get(f)));
      // update() saves only the named fields; make sure this one is included.
      if (Array.isArray(options?.fields) && !options.fields.includes("searchText")) options.fields.push("searchText");
    }
  });
}
keepSearchText(User, ["name", "username"]);
keepSearchText(Post, ["body"]);
keepSearchText(Event, ["title", "description"]);
export const Registration = sequelize.define(
  "Registration",
  {
    ...common,
    // pending_payment: a paid seat held for a short window while the member
    // completes the hosted checkout (released by payment maintenance).
    status: {
      type: DataTypes.ENUM("registered", "waitlisted", "cancelled", "pending_payment"),
      defaultValue: "registered",
    },
    ticketCode: { type: DataTypes.STRING(32), unique: true },
    checkedInAt: DataTypes.DATE,
    paymentExpiresAt: DataTypes.DATE,
  },
  { indexes: [{ unique: true, fields: ["UserId", "EventId"] }] },
);
// ASCII slug for an organization address: the Latin words of the name plus the first 8 characters of its id.
export function organizationSlug(name, id) {
  const base = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "org"}-${String(id).replace(/-/g, "").slice(0, 8)}`;
}
export const Offer = sequelize.define("Offer", {
  ...common,
  title: DataTypes.STRING(160),
  description: DataTypes.TEXT,
  terms: DataTypes.TEXT,
  code: DataTypes.STRING(100),
  quantity: { type: DataTypes.INTEGER, defaultValue: 0 },
  claimedCount: { type: DataTypes.INTEGER, defaultValue: 0 },
  expiresAt: DataTypes.DATE,
  status: { type: DataTypes.ENUM("draft", "published"), defaultValue: "draft" },
});
export const Claim = sequelize.define(
  "Claim",
  { ...common, claimCode: { type: DataTypes.STRING(30), unique: true } },
  { indexes: [{ unique: true, fields: ["UserId", "OfferId"] }] },
);
export const Organization = sequelize.define("Organization", {
  ...common,
  name: DataTypes.STRING(160),
  description: DataTypes.TEXT,
  sector: DataTypes.STRING(100),
  // Public address /organizations/:slug (migration 0028). Set after create; null on old rows until backfilled.
  slug: { type: DataTypes.STRING(120), allowNull: true, unique: true },
  status: {
    type: DataTypes.ENUM("pending", "approved", "rejected"),
    defaultValue: "pending",
  },
}, {
  hooks: {
    afterCreate: async (org, options) => {
      if (org.slug) return;
      const slug = organizationSlug(org.name, org.id);
      await Organization.update({ slug }, { where: { id: org.id }, transaction: options?.transaction, hooks: false });
      org.setDataValue("slug", slug);
    },
  },
});
export const Mentor = sequelize.define("Mentor", {
  ...common,
  expertise: DataTypes.STRING(160),
  availability: DataTypes.STRING(160),
  published: { type: DataTypes.BOOLEAN, defaultValue: false },
  // Migration 0033: an edit of a published profile, waiting for review.
  pendingExpertise: DataTypes.STRING(160),
  pendingAvailability: DataTypes.STRING(160),
});
export const MentorRequest = sequelize.define("MentorRequest", {
  ...common,
  message: DataTypes.TEXT,
  status: {
    type: DataTypes.ENUM("pending", "accepted", "declined"),
    defaultValue: "pending",
  },
});
export const Conversation = sequelize.define("Conversation", {
  ...common,
  pairKey: { type: DataTypes.STRING(75), allowNull: false, unique: true },
  // Migration 0029. request = waiting for the recipient; accepted = inbox;
  // declined = silent to the sender; held = first message held by a content rule.
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "accepted" },
  initiatorId: { type: DataTypes.UUID, allowNull: true },
  requestedAt: DataTypes.DATE,
  declinedAt: DataTypes.DATE,
});
export const Message = sequelize.define(
  "Message",
  {
    ...common,
    body: { type: DataTypes.TEXT, allowNull: false },
    readAt: DataTypes.DATE,
    // Migration 0029: client-generated id so a retried send never duplicates.
    clientId: { type: DataTypes.STRING(64), allowNull: true },
    flaggedRuleId: { type: DataTypes.UUID, allowNull: true },
  },
  { indexes: [{ unique: true, fields: ["SenderId", "clientId"] }] },
);
// Images attached to a DM. Stored under a private key prefix and served only
// through GET /messages/:id/images/:imageId (participant check).
export const MessageImage = sequelize.define(
  "MessageImage",
  {
    ...common,
    ConversationId: { type: DataTypes.UUID, allowNull: false },
    MessageId: { type: DataTypes.UUID, allowNull: true },
    UserId: { type: DataTypes.UUID, allowNull: false },
    storageKey: { type: DataTypes.STRING(300), allowNull: false },
    mimeType: { type: DataTypes.STRING(60), allowNull: false },
    sizeBytes: { type: DataTypes.INTEGER, allowNull: false },
    width: DataTypes.INTEGER,
    height: DataTypes.INTEGER,
    position: { type: DataTypes.INTEGER, defaultValue: 0 },
    alt: { type: DataTypes.STRING(300), defaultValue: "" },
  },
  { indexes: [{ fields: ["MessageId"] }, { fields: ["ConversationId"] }] },
);
// A report about a DM (the post Report table needs a PostId, so DMs have their own).
export const MessageReport = sequelize.define("MessageReport", {
  ...common,
  ConversationId: { type: DataTypes.UUID, allowNull: false },
  MessageId: { type: DataTypes.UUID, allowNull: true },
  UserId: { type: DataTypes.UUID, allowNull: false },
  reportedUserId: { type: DataTypes.UUID, allowNull: false },
  reason: DataTypes.STRING(400),
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "open" },
});
// ---- Account growth (migration 0031): passkeys, referrals, web push --------
// One row per registered passkey. publicKey is the base64url COSE key; the
// signature counter and attestation are checked by @simplewebauthn/server.
export const Passkey = sequelize.define(
  "Passkey",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    credentialId: { type: DataTypes.STRING(512), allowNull: false },
    publicKey: { type: DataTypes.TEXT, allowNull: false },
    counter: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
    transports: { type: DataTypes.TEXT, defaultValue: "[]" },
    deviceType: { type: DataTypes.STRING(24), defaultValue: "" },
    backedUp: { type: DataTypes.BOOLEAN, defaultValue: false },
    name: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "" },
    lastUsedAt: DataTypes.DATE,
  },
  { indexes: [{ unique: true, fields: ["credentialId"] }, { fields: ["UserId"] }] },
);
// Short-lived, single-use challenge for a passkey ceremony.
export const WebAuthnChallenge = sequelize.define(
  "WebAuthnChallenge",
  {
    ...common,
    challenge: { type: DataTypes.STRING(256), allowNull: false },
    purpose: { type: DataTypes.STRING(16), allowNull: false },
    UserId: { type: DataTypes.UUID, allowNull: true },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
  },
  { indexes: [{ fields: ["expiresAt"] }] },
);
export const ReferralCode = sequelize.define(
  "ReferralCode",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    code: { type: DataTypes.STRING(24), allowNull: false },
    revokedAt: DataTypes.DATE,
  },
  { indexes: [{ unique: true, fields: ["code"] }, { fields: ["UserId"] }] },
);
export const Referral = sequelize.define(
  "Referral",
  {
    ...common,
    referrerId: { type: DataTypes.UUID, allowNull: false },
    refereeId: { type: DataTypes.UUID, allowNull: false },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "pending" },
    reason: { type: DataTypes.STRING(40), defaultValue: "" },
    ipHash: { type: DataTypes.STRING(64), defaultValue: "" },
    uaHash: { type: DataTypes.STRING(64), defaultValue: "" },
    nameVisible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    rewardedAt: DataTypes.DATE,
  },
  { indexes: [{ unique: true, fields: ["refereeId"] }, { fields: ["referrerId", "status"] }] },
);
export const PushSubscription = sequelize.define(
  "PushSubscription",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    endpointHash: { type: DataTypes.STRING(64), allowNull: false },
    endpoint: { type: DataTypes.TEXT, allowNull: false },
    p256dh: { type: DataTypes.STRING(200), allowNull: false },
    authKey: { type: DataTypes.STRING(100), allowNull: false },
    userAgent: { type: DataTypes.STRING(200), defaultValue: "" },
    failureCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    lastSuccessAt: DataTypes.DATE,
  },
  { indexes: [{ unique: true, fields: ["endpointHash"] }, { fields: ["UserId"] }] },
);
// Round 8 (migration 0038). Plain UUID columns, no associations, like the
// models above.
// Hashtags found in a post body: one row per post and tag (lower-cased, folded).
export const PostHashtag = sequelize.define(
  "PostHashtag",
  {
    ...common,
    PostId: { type: DataTypes.UUID, allowNull: false },
    CommunityId: { type: DataTypes.UUID, allowNull: false },
    tag: { type: DataTypes.STRING(64), allowNull: false },
  },
  { indexes: [{ unique: true, fields: ["PostId", "tag"] }, { fields: ["tag", "createdAt"] }, { fields: ["createdAt"] }] },
);
// A member's own recent searches (deletable). Unique per member and folded query.
export const RecentSearch = sequelize.define(
  "RecentSearch",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    query: { type: DataTypes.STRING(100), allowNull: false },
    queryKey: { type: DataTypes.STRING(100), allowNull: false },
  },
  { indexes: [{ unique: true, fields: ["UserId", "queryKey"] }] },
);
// Small per-member switches: dismissed checklist, dismissed banner, digest opt-out.
export const UserPref = sequelize.define(
  "UserPref",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    key: { type: DataTypes.STRING(40), allowNull: false },
    value: { type: DataTypes.STRING(200), allowNull: false, defaultValue: "" },
  },
  { indexes: [{ unique: true, fields: ["UserId", "key"] }] },
);
// Cached link previews (server-side fetch, feature flag linkpreview.enabled).
export const LinkPreview = sequelize.define(
  "LinkPreview",
  {
    ...common,
    urlHash: { type: DataTypes.STRING(64), allowNull: false },
    url: { type: DataTypes.STRING(500), allowNull: false },
    ok: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    title: { type: DataTypes.STRING(200), defaultValue: "" },
    description: { type: DataTypes.STRING(400), defaultValue: "" },
    siteName: { type: DataTypes.STRING(100), defaultValue: "" },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
  },
  { indexes: [{ unique: true, fields: ["urlHash"] }, { fields: ["expiresAt"] }] },
);
export const Follow = sequelize.define(
  "Follow",
  { ...common },
  { indexes: [{ unique: true, fields: ["FollowerId", "FollowingId"] }] },
);
export const Block = sequelize.define(
  "Block",
  { ...common },
  { indexes: [{ unique: true, fields: ["UserId", "BlockedUserId"] }] },
);
export const Challenge = sequelize.define("Challenge", {
  ...common,
  title: { type: DataTypes.STRING(160), allowNull: false },
  description: DataTypes.TEXT,
  deadline: { type: DataTypes.DATE, allowNull: false },
  status: {
    type: DataTypes.ENUM("draft", "published", "closed"),
    defaultValue: "draft",
  },
});
export const Submission = sequelize.define(
  "Submission",
  {
    ...common,
    body: { type: DataTypes.TEXT, allowNull: false },
    status: {
      type: DataTypes.ENUM("submitted", "reviewed"),
      defaultValue: "submitted",
    },
    feedback: DataTypes.TEXT,
  },
  { indexes: [{ unique: true, fields: ["ChallengeId", "UserId"] }] },
);
export const Notification = sequelize.define("Notification", {
  ...common,
  kind: DataTypes.STRING(60),
  text: DataTypes.STRING(240),
  // Migration 0032: { t: template, ...values } as JSON (server/notification-texts.js).
  data: DataTypes.TEXT,
  href: DataTypes.STRING(200),
  readAt: DataTypes.DATE,
});
export const Report = sequelize.define("Report", {
  ...common,
  PostId: { type: DataTypes.UUID, allowNull: false },
  reason: DataTypes.STRING(400),
  status: {
    type: DataTypes.ENUM("open", "resolved", "dismissed"),
    defaultValue: "open",
  },
});
export const AuditLog = sequelize.define("AuditLog", {
  ...common,
  action: DataTypes.STRING(80),
  subjectType: DataTypes.STRING(80),
  subjectId: DataTypes.STRING(80),
  details: DataTypes.TEXT,
});
// Moderation (COM-ADM-06, plan A-04): a mute stops posting, commenting and
// messaging; a community ban also stops joining and posting in that
// community. A platform-wide ban stays the existing account suspension.
// endsAt null = until lifted. Every action names who did it; lifting keeps
// the row as history and never deletes it.
export const ModerationAction = sequelize.define("ModerationAction", {
  ...common,
  kind: { type: DataTypes.ENUM("mute", "ban"), allowNull: false },
  scope: { type: DataTypes.ENUM("platform", "community"), allowNull: false },
  reason: { type: DataTypes.TEXT, allowNull: false },
  endsAt: DataTypes.DATE,
  createdById: { type: DataTypes.UUID, allowNull: false },
  liftedAt: DataTypes.DATE,
  liftedById: DataTypes.UUID,
  liftNote: { type: DataTypes.TEXT, defaultValue: "" },
}, { indexes: [{ fields: ["UserId", "kind"] }] });
// A member's appeal against one moderation action (one appeal per action).
export const ModerationAppeal = sequelize.define(
  "ModerationAppeal",
  {
    ...common,
    message: { type: DataTypes.TEXT, allowNull: false },
    status: { type: DataTypes.ENUM("pending", "upheld", "lifted"), defaultValue: "pending" },
    decidedById: DataTypes.UUID,
    decidedAt: DataTypes.DATE,
    decisionNote: { type: DataTypes.TEXT, defaultValue: "" },
  },
  { indexes: [{ unique: true, fields: ["ModerationActionId"] }] },
);
// Saved replies (item 9, migration 0017): short texts a moderator picks when
// closing a report. The text is sent to the reporter as a notification, so
// body is capped at the Notification text size (240).
export const SavedReply = sequelize.define("SavedReply", {
  ...common,
  title: { type: DataTypes.STRING(80), allowNull: false },
  body: { type: DataTypes.STRING(240), allowNull: false },
  createdById: { type: DataTypes.UUID, allowNull: false },
});
// Hub landing content versions (COM-ADM-11, matrix ADM-14): the programs,
// rooms and partners text on the public pages. At most one draft and one
// published row at a time; older published rows are archived. `version` is
// one number for the whole table that goes up on every write, so a client
// that sends the version it loaded can be told it is stale (409). The unique
// index stops two inserts taking the same number; writes to an existing row
// are compare-and-set on its version (see server/hub-content.js).
export const HubContentVersion = sequelize.define(
  "HubContentVersion",
  {
    ...common,
    status: { type: DataTypes.ENUM("draft", "published", "archived"), allowNull: false },
    version: { type: DataTypes.INTEGER, allowNull: false },
    data: { type: DataTypes.TEXT, allowNull: false },
    createdById: { type: DataTypes.UUID, allowNull: false },
    publishedById: DataTypes.UUID,
    publishedAt: DataTypes.DATE,
    note: { type: DataTypes.TEXT, defaultValue: "" },
  },
  {
    indexes: [
      { unique: true, fields: ["version"] },
      { fields: ["status"] },
      // Partial unique indexes (PostgreSQL and SQLite both support them):
      // at most one published row and one draft row, whatever the code does.
      { name: "hub_content_one_published", unique: true, fields: ["status"], where: { status: "published" } },
      { name: "hub_content_one_draft", unique: true, fields: ["status"], where: { status: "draft" } },
    ],
  },
);
// In-app admin inbox acknowledgements (COM-ADM-04). An inbox item is derived
// from live state; an admin's ack hides it until its fingerprint (count and
// newest time) changes, so new work always shows again.
export const AdminInboxAck = sequelize.define(
  "AdminInboxAck",
  {
    ...common,
    key: { type: DataTypes.STRING(80), allowNull: false },
    fingerprint: { type: DataTypes.STRING(120), allowNull: false },
  },
  { indexes: [{ unique: true, fields: ["UserId", "key"] }] },
);
// First-party product events (COM-SHC-05, matrix SHC-11). Written only when
// EVENTS_ENABLED=true (see server/events.js and docs/EVENTS.md). UserId is
// null unless the member agreed (consent); props holds ids and enums only.
export const ProductEvent = sequelize.define(
  "ProductEvent",
  {
    ...common,
    name: { type: DataTypes.STRING(40), allowNull: false },
    schemaVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    product: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "communities" },
    consent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    props: { type: DataTypes.TEXT, allowNull: false, defaultValue: "{}" },
    // UTC date, set only on tour_done rows; with UserId it is unique (0013).
    dayKey: { type: DataTypes.STRING(10), allowNull: true },
  },
  {
    indexes: [
      { fields: ["createdAt"] },
      { fields: ["name", "createdAt"] },
      { fields: ["UserId"] },
      { name: "product_events_user_day", unique: true, fields: ["UserId", "dayKey"] },
    ],
  },
);
// BackupRun: one row per "Back up now" started from the admin console (migration
// 0025). Nightly backups made by the systemd timer have no row; the console
// lists those from the backup folder. file is the file name only, never a path.
export const BackupRun = sequelize.define(
  "BackupRun",
  {
    ...common,
    startedById: { type: DataTypes.UUID, allowNull: false },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "running" },
    file: { type: DataTypes.STRING(120) },
    sizeBytes: { type: DataTypes.BIGINT },
    error: { type: DataTypes.STRING(500) },
    startedAt: { type: DataTypes.DATE, allowNull: false },
    finishedAt: { type: DataTypes.DATE },
  },
  { indexes: [{ fields: ["startedAt"] }, { fields: ["status"] }] },
);
// Onboarding wizard progress (migration 0027). One row per member. completedAt
// and skippedAt are both null while the wizard is still open. status is derived
// by onboardingState() in server/routes/onboarding.js; step is the last step the
// member reached (0 to 3); pathway is the persona they chose in step 1.
export const OnboardingProgress = sequelize.define(
  "OnboardingProgress",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    step: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    pathway: { type: DataTypes.STRING(32), allowNull: true },
    completedAt: { type: DataTypes.DATE, allowNull: true },
    skippedAt: { type: DataTypes.DATE, allowNull: true },
  },
  { indexes: [{ unique: true, fields: ["UserId"] }] },
);
// A member's "I accept the rules" for one community (migration 0027). rulesHash
// is the sha256 of the rules text they accepted (both languages), so a later
// edit of the rules is visible as an older acceptance.
export const CommunityRuleAcceptance = sequelize.define(
  "CommunityRuleAcceptance",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    CommunityId: { type: DataTypes.UUID, allowNull: false },
    rulesHash: { type: DataTypes.STRING(64), allowNull: false },
    acceptedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    ip: { type: DataTypes.STRING(64), allowNull: true },
  },
  { indexes: [{ unique: true, fields: ["UserId", "CommunityId"] }, { fields: ["CommunityId"] }] },
);
// Public status page incidents (migration 0027). Plain text in both languages,
// written by an admin; never internals, never stack traces or hostnames.
export const INCIDENT_STATUSES = ["investigating", "identified", "monitoring", "resolved"];
export const INCIDENT_IMPACTS = ["minor", "major", "critical"];
export const Incident = sequelize.define(
  "Incident",
  {
    ...common,
    titleAr: { type: DataTypes.STRING(160), allowNull: false },
    titleEn: { type: DataTypes.STRING(160), allowNull: false },
    bodyAr: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    bodyEn: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "investigating" },
    impact: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "minor" },
    startedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    resolvedAt: { type: DataTypes.DATE, allowNull: true },
    createdById: { type: DataTypes.UUID, allowNull: true },
  },
  { indexes: [{ fields: ["startedAt"] }, { fields: ["status"] }] },
);
// Admin-only member tags (item 11). Never returned by a member-facing route.
// nameKey is the lower-cased name and carries the case-insensitive unique index.
export const TAG_COLORS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple"];
export const Tag = sequelize.define(
  "Tag",
  {
    ...common,
    name: { type: DataTypes.STRING(40), allowNull: false },
    nameKey: { type: DataTypes.STRING(40), allowNull: false },
    color: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "gray" },
  },
  { indexes: [{ unique: true, fields: ["nameKey"] }] },
);
export const UserTag = sequelize.define(
  "UserTag",
  { ...common },
  { indexes: [{ unique: true, fields: ["UserId", "TagId"] }, { fields: ["TagId"] }] },
);
// Internal staff notes about a member (migration 0019). Never member-facing.
export const UserNote = sequelize.define(
  "UserNote",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    authorId: { type: DataTypes.UUID, allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false },
  },
  { indexes: [{ fields: ["UserId", "createdAt"] }] },
);
// Saved user segments (migration 0037): named filter sets for the admin Users list,
// shared by every admin. `filters` is JSON of allow-listed list filters only.
export const AdminSegment = sequelize.define(
  "AdminSegment",
  {
    ...common,
    name: { type: DataTypes.STRING(60), allowNull: false },
    filters: { type: DataTypes.TEXT, allowNull: false, defaultValue: "{}" },
    createdById: { type: DataTypes.UUID, allowNull: true },
  },
  { indexes: [{ unique: true, fields: ["name"] }] },
);
// Admin broadcasts (migration 0024). Text is plain; the only placeholder is {{name}}.
export const BROADCAST_STATUSES = ["draft", "scheduled", "sending", "sent", "canceled"];
export const BROADCAST_CHANNELS = ["in_app", "email"];
export const BroadcastTemplate = sequelize.define("BroadcastTemplate", {
  ...common,
  name: { type: DataTypes.STRING(120), allowNull: false },
  subjectAr: { type: DataTypes.STRING(200), allowNull: false, defaultValue: "" },
  subjectEn: { type: DataTypes.STRING(200), allowNull: false, defaultValue: "" },
  bodyAr: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
  bodyEn: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
  createdBy: { type: DataTypes.UUID, allowNull: true },
});
export const Broadcast = sequelize.define(
  "Broadcast",
  {
    ...common,
    templateId: { type: DataTypes.UUID, allowNull: true },
    subjectAr: { type: DataTypes.STRING(200), allowNull: false, defaultValue: "" },
    subjectEn: { type: DataTypes.STRING(200), allowNull: false, defaultValue: "" },
    bodyAr: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    bodyEn: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    segment: { type: DataTypes.TEXT, allowNull: false, defaultValue: "{}" },
    channel: { type: DataTypes.STRING(10), allowNull: false, defaultValue: "in_app" },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "draft" },
    scheduledAt: { type: DataTypes.DATE },
    startedAt: { type: DataTypes.DATE },
    completedAt: { type: DataTypes.DATE },
    canceledAt: { type: DataTypes.DATE },
    materializedAt: { type: DataTypes.DATE },
    createdBy: { type: DataTypes.UUID, allowNull: false },
    approvalId: { type: DataTypes.UUID, allowNull: true },
    recipientCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    sentCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    skippedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    failedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  },
  { indexes: [{ fields: ["status", "scheduledAt"] }, { fields: ["createdAt"] }] },
);
export const BroadcastRecipient = sequelize.define(
  "BroadcastRecipient",
  {
    ...common,
    BroadcastId: { type: DataTypes.UUID, allowNull: false },
    UserId: { type: DataTypes.UUID, allowNull: false },
    status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: "pending" },
    reason: { type: DataTypes.STRING(40) },
    processedAt: { type: DataTypes.DATE },
  },
  { indexes: [{ unique: true, fields: ["BroadcastId", "UserId"] }, { fields: ["BroadcastId", "status"] }] },
);
// Per-community roles (ADM-06b, migration 0020): owner or moderator of ONE
// community. Site staff roles stay on User.role.
export const COMMUNITY_ROLES = ["owner", "moderator"];
export const CommunityRole = sequelize.define(
  "CommunityRole",
  {
    ...common,
    role: { type: DataTypes.STRING(16), allowNull: false },
    grantedBy: { type: DataTypes.UUID, allowNull: true },
  },
  { indexes: [{ unique: true, fields: ["communityId", "userId"] }, { fields: ["userId"] }] },
);
// Keyword / link filter rules for new posts and comments (migration 0020).
export const ContentRule = sequelize.define(
  "ContentRule",
  {
    ...common,
    kind: { type: DataTypes.STRING(16), allowNull: false },
    pattern: { type: DataTypes.STRING(200), allowNull: false },
    language: { type: DataTypes.STRING(4), allowNull: false, defaultValue: "any" },
    action: { type: DataTypes.STRING(8), allowNull: false },
    createdBy: { type: DataTypes.UUID, allowNull: true },
  },
  { indexes: [{ fields: ["kind"] }] },
);
export const ContactRequest = sequelize.define("ContactRequest", {
  ...common,
  name: { type: DataTypes.STRING(100), allowNull: false },
  email: { type: DataTypes.STRING(254), allowNull: false },
  topic: {
    type: DataTypes.ENUM("general", "partnership", "support", "privacy"),
    allowNull: false,
  },
  message: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.ENUM("open", "closed"), defaultValue: "open" },
});
export const Plan = sequelize.define("Plan", {
  ...common,
  code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
  nameAr: { type: DataTypes.STRING(80), allowNull: false },
  nameEn: { type: DataTypes.STRING(80), allowNull: false },
  audience: {
    type: DataTypes.ENUM("individual", "organization"),
    defaultValue: "individual",
  },
  monthlyEgp: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  yearlyEgp: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  descriptionAr: DataTypes.TEXT,
  descriptionEn: DataTypes.TEXT,
  featuresAr: { type: DataTypes.TEXT, defaultValue: "[]" },
  featuresEn: { type: DataTypes.TEXT, defaultValue: "[]" },
  featured: { type: DataTypes.BOOLEAN, defaultValue: false },
  active: { type: DataTypes.BOOLEAN, defaultValue: true },
});
export const Subscription = sequelize.define("Subscription", {
  ...common,
  billingCycle: { type: DataTypes.ENUM("monthly", "yearly"), allowNull: false },
  status: {
    type: DataTypes.ENUM(
      "free",
      "pending_payment",
      "active",
      "past_due",
      "canceled",
      "expired",
    ),
    allowNull: false,
  },
  amountEgp: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  provider: { type: DataTypes.STRING(40), defaultValue: "manual" },
  providerReference: DataTypes.STRING(160),
  startsAt: DataTypes.DATE,
  endsAt: DataTypes.DATE,
  canceledAt: DataTypes.DATE,
  // Set when the pre-expiry reminder email was queued (sent once per term).
  renewalReminderSentAt: DataTypes.DATE,
});
// Plan features and limits (migration 0035). server/entitlements.js is the only
// reader that decides access; the seed files fill these tables once.
export const FeatureDefinition = sequelize.define("FeatureDefinition", {
  key: { type: DataTypes.STRING(60), primaryKey: true },
  type: { type: DataTypes.STRING(12), allowNull: false }, // boolean | limit
  labelAr: { type: DataTypes.STRING(160), allowNull: false },
  labelEn: { type: DataTypes.STRING(160), allowNull: false },
  helpAr: { type: DataTypes.STRING(400), allowNull: false, defaultValue: "" },
  helpEn: { type: DataTypes.STRING(400), allowNull: false, defaultValue: "" },
  unitAr: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "" },
  unitEn: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "" },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "planned" }, // live | beta | planned | retired
  group: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "" },
  sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  enforcedInCode: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
});
export const PlanVersion = sequelize.define(
  "PlanVersion",
  {
    ...common,
    version: { type: DataTypes.INTEGER, allowNull: false },
    state: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "draft" }, // draft | published | superseded
    publishedAt: { type: DataTypes.DATE, allowNull: true },
    publishedById: { type: DataTypes.UUID, allowNull: true },
    note: { type: DataTypes.STRING(300), allowNull: false, defaultValue: "" },
  },
  { indexes: [{ unique: true, fields: ["PlanId", "version"] }] },
);
export const PlanFeature = sequelize.define(
  "PlanFeature",
  {
    ...common,
    featureKey: { type: DataTypes.STRING(60), allowNull: false },
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    limitValue: { type: DataTypes.INTEGER, allowNull: true }, // NULL = unlimited
    cycleCondition: { type: DataTypes.STRING(8), allowNull: false, defaultValue: "any" }, // any | yearly
    highlight: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  },
  { indexes: [{ unique: true, fields: ["PlanVersionId", "featureKey"] }] },
);
// Uses in one calendar month (Africa/Cairo). bonus = uses earned on top of the plan.
export const UsageCounter = sequelize.define(
  "UsageCounter",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    featureKey: { type: DataTypes.STRING(60), allowNull: false },
    periodKey: { type: DataTypes.STRING(7), allowNull: false }, // YYYY-MM
    used: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    bonus: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    blocked: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // stopped, or would have been in shadow mode
  },
  { indexes: [{ unique: true, fields: ["UserId", "featureKey", "periodKey"] }] },
);
// Access that does not come from a payment: a whole plan (PlanId) or one feature.
export const EntitlementGrant = sequelize.define(
  "EntitlementGrant",
  {
    ...common,
    UserId: { type: DataTypes.UUID, allowNull: false },
    source: { type: DataTypes.STRING(16), allowNull: false }, // admin | usam_bundle | referral | campaign
    cycle: { type: DataTypes.STRING(8), allowNull: false, defaultValue: "monthly" }, // monthly | yearly
    featureKey: { type: DataTypes.STRING(60), allowNull: true },
    limitValue: { type: DataTypes.INTEGER, allowNull: true },
    startsAt: { type: DataTypes.DATE, allowNull: false },
    endsAt: { type: DataTypes.DATE, allowNull: true },
    externalRef: { type: DataTypes.STRING(160), allowNull: true, unique: true },
    reason: { type: DataTypes.STRING(400), allowNull: false, defaultValue: "" },
    createdById: { type: DataTypes.UUID, allowNull: true },
  },
  { indexes: [{ fields: ["UserId", "endsAt"] }] },
);
export const PaymentAttempt = sequelize.define("PaymentAttempt", {
  ...common,
  idempotencyKey: {
    type: DataTypes.STRING(100),
    allowNull: false,
    unique: true,
  },
  amountEgp: { type: DataTypes.INTEGER, allowNull: false },
  currency: { type: DataTypes.STRING(3), defaultValue: "EGP" },
  status: {
    type: DataTypes.ENUM(
      "created",
      "pending",
      "paid",
      "failed",
      "refunded",
      "canceled",
    ),
    defaultValue: "created",
  },
  // "mpgs" for new rows. Older rows keep the previous provider's name and still display.
  provider: { type: DataTypes.STRING(40), defaultValue: "mpgs" },
  providerReference: { type: DataTypes.STRING(160), unique: true },
  failureCode: DataTypes.STRING(100),
  // --- Gateway transaction linkage + refund tracking -------------------
  // MPGS: providerOrderId = merchantOrderId = this row's id (the gateway
  // order id), providerSessionId = last Hosted Checkout session id.
  providerSessionId: { type: DataTypes.STRING(64) },
  providerOrderId: { type: DataTypes.STRING(64) },
  providerTransactionId: { type: DataTypes.STRING(64) },
  merchantOrderId: { type: DataTypes.STRING(100), unique: true },
  refundedAmountEgp: { type: DataTypes.INTEGER, defaultValue: 0 },
  refundedAt: { type: DataTypes.DATE },
  // JSON array of provider refund transaction ids already applied, so a
  // refund webhook for a refund WE issued is not double-counted.
  refundTransactionIds: { type: DataTypes.TEXT, defaultValue: "[]" },
  rawResult: { type: DataTypes.TEXT, defaultValue: "" },
  // What is being paid for: a Subscription (membership) OR a Registration
  // (paid event ticket). Exactly one is set.
  RegistrationId: { type: DataTypes.UUID },
});
// One row per refund request sent to the card gateway. transactionId is the
// gateway transaction id we chose BEFORE calling it, so repeating a call with
// the same id can never refund twice. amountMinor is in piasters.
// status: pending (created, gateway not answered yet), succeeded, failed
// (gateway refused), unknown (no clear answer; resolved by the reconcile job).
export const PaymentRefund = sequelize.define(
  "PaymentRefund",
  {
    ...common,
    PaymentAttemptId: { type: DataTypes.UUID, allowNull: false },
    transactionId: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    amountMinor: { type: DataTypes.INTEGER, allowNull: false },
    currency: { type: DataTypes.STRING(3), defaultValue: "EGP" },
    reason: { type: DataTypes.STRING(500), defaultValue: "" },
    status: {
      type: DataTypes.ENUM("pending", "succeeded", "failed", "unknown"),
      defaultValue: "pending",
    },
    failureCode: { type: DataTypes.STRING(100) },
    requestedById: { type: DataTypes.UUID },
  },
  { indexes: [{ fields: ["PaymentAttemptId", "status"] }] },
);
// -------------------------------------------------------------------------
// Coupons / promo codes. The discount is always computed on the server from
// the coupon row and the server-side price; the client only sends the code.
// Usage is counted from CouponRedemption rows: "redeemed" (payment confirmed
// or a 100%-off activation) plus "reserved" rows whose payment attempt is
// still open - so concurrent checkouts can never exceed the limits, and an
// abandoned / failed / expired checkout frees its use automatically.
// -------------------------------------------------------------------------
export const Coupon = sequelize.define("Coupon", {
  ...common,
  code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  description: { type: DataTypes.STRING(240), defaultValue: "" },
  discountType: { type: DataTypes.ENUM("percent", "fixed"), allowNull: false },
  // percent: 1..100; fixed: whole EGP
  value: { type: DataTypes.INTEGER, allowNull: false },
  appliesTo: {
    type: DataTypes.ENUM("any", "subscription", "event"),
    defaultValue: "any",
  },
  // JSON array of plan codes; empty = every paid plan.
  planCodes: { type: DataTypes.TEXT, defaultValue: "[]" },
  billingCycle: {
    type: DataTypes.ENUM("any", "monthly", "yearly"),
    defaultValue: "any",
  },
  maxRedemptions: { type: DataTypes.INTEGER }, // null = unlimited
  perUserLimit: { type: DataTypes.INTEGER, defaultValue: 1 },
  startsAt: { type: DataTypes.DATE },
  expiresAt: { type: DataTypes.DATE },
  active: { type: DataTypes.BOOLEAN, defaultValue: true },
});
export const CouponRedemption = sequelize.define(
  "CouponRedemption",
  {
    ...common,
    status: {
      type: DataTypes.ENUM("reserved", "redeemed"),
      defaultValue: "reserved",
    },
    target: { type: DataTypes.ENUM("subscription", "event"), allowNull: false },
    originalEgp: { type: DataTypes.INTEGER, allowNull: false },
    discountEgp: { type: DataTypes.INTEGER, allowNull: false },
    finalEgp: { type: DataTypes.INTEGER, allowNull: false },
    PaymentAttemptId: { type: DataTypes.UUID },
    SubscriptionId: { type: DataTypes.UUID },
    RegistrationId: { type: DataTypes.UUID },
  },
  { indexes: [{ fields: ["CouponId", "status"] }, { fields: ["UserId", "CouponId"] }, { fields: ["PaymentAttemptId"] }] },
);
// -------------------------------------------------------------------------
// WebhookEvent: idempotent ledger of inbound provider callbacks. A unique
// (provider, eventId) guarantees a replayed webhook is processed once.
// -------------------------------------------------------------------------
export const WebhookEvent = sequelize.define(
  "WebhookEvent",
  {
    ...common,
    provider: { type: DataTypes.STRING(40), allowNull: false },
    eventId: { type: DataTypes.STRING(120), allowNull: false },
    type: { type: DataTypes.STRING(60), defaultValue: "" },
    status: {
      type: DataTypes.ENUM("received", "processed", "ignored", "error"),
      defaultValue: "received",
    },
    payload: { type: DataTypes.TEXT, defaultValue: "{}" },
    error: { type: DataTypes.TEXT, defaultValue: "" },
  },
  { indexes: [{ unique: true, fields: ["provider", "eventId"] }] },
);
// -------------------------------------------------------------------------
// ApprovalRequest: two-person rule. Manual subscription activation and
// refunds are requested by one admin and decided by a different one.
// requestedById / decidedById are plain ids (no FK) so the table is identical
// whether it came from the baseline sync or migration 0007.
// -------------------------------------------------------------------------
export const ApprovalRequest = sequelize.define(
  "ApprovalRequest",
  {
    ...common,
    action: {
      type: DataTypes.ENUM("activate_subscription", "refund_payment", "comp_plan", "restore_user", "purge_user", "impersonate_staff", "bulk_users", "restore_backup", "send_broadcast"),
      allowNull: false,
    },
    targetType: { type: DataTypes.STRING(40), allowNull: false },
    targetId: { type: DataTypes.STRING(80), allowNull: false },
    payload: { type: DataTypes.TEXT, defaultValue: "{}" },
    reason: { type: DataTypes.STRING(500), allowNull: false },
    requestedById: { type: DataTypes.UUID, allowNull: false },
    status: {
      type: DataTypes.ENUM("pending", "approved", "rejected", "expired", "needs_review"),
      defaultValue: "pending",
      allowNull: false,
    },
    decidedById: { type: DataTypes.UUID },
    decidedAt: { type: DataTypes.DATE },
    // Set only when the approved action really ran. approved + null = needs review.
    executedAt: { type: DataTypes.DATE },
    decisionNote: { type: DataTypes.STRING(500) },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
  },
  {
    indexes: [
      { fields: ["status", "createdAt"] },
      { fields: ["action", "targetId", "status"] },
      // At most ONE pending request per action and target, enforced by the
      // database (partial unique index; PostgreSQL and SQLite both support it).
      // Closes the race between the read check in requestApproval and create.
      {
        name: "approval_requests_one_pending",
        unique: true,
        fields: ["action", "targetId"],
        where: { status: "pending" },
      },
    ],
  },
);
export const Group = sequelize.define("Group", {
  ...common,
  slug: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  type: { type: DataTypes.ENUM("group", "chapter"), defaultValue: "group" },
  nameAr: { type: DataTypes.STRING(140), allowNull: false },
  nameEn: { type: DataTypes.STRING(140), allowNull: false },
  description: { type: DataTypes.TEXT, defaultValue: "" },
  visibility: {
    type: DataTypes.ENUM("public", "private"),
    defaultValue: "public",
  },
  status: {
    type: DataTypes.ENUM("draft", "published", "archived"),
    defaultValue: "draft",
  },
});
export const GroupMembership = sequelize.define(
  "GroupMembership",
  {
    ...common,
    status: {
      type: DataTypes.ENUM("pending", "active", "rejected", "left"),
      defaultValue: "pending",
    },
    role: {
      type: DataTypes.ENUM("member", "manager", "moderator"),
      defaultValue: "member",
    },
  },
  { indexes: [{ unique: true, fields: ["GroupId", "UserId"] }] },
);
export const Room = sequelize.define("Room", {
  ...common,
  title: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.TEXT, defaultValue: "" },
  startsAt: DataTypes.DATE,
  timezone: { type: DataTypes.STRING(60), defaultValue: "Africa/Cairo" },
  capacity: { type: DataTypes.INTEGER, defaultValue: 12 },
  status: {
    type: DataTypes.ENUM("draft", "open", "closed", "completed"),
    defaultValue: "draft",
  },
});
export const RoomApplication = sequelize.define(
  "RoomApplication",
  {
    ...common,
    motivation: { type: DataTypes.TEXT, allowNull: false },
    status: {
      type: DataTypes.ENUM("pending", "accepted", "rejected", "cancelled"),
      defaultValue: "pending",
    },
    checkedInAt: DataTypes.DATE,
    feedback: DataTypes.TEXT,
    rating: { type: DataTypes.INTEGER, validate: { min: 1, max: 5 } },
  },
  { indexes: [{ unique: true, fields: ["RoomId", "UserId"] }] },
);
export const SavedSearch = sequelize.define("SavedSearch", {
  ...common,
  label: { type: DataTypes.STRING(100), allowNull: false },
  query: { type: DataTypes.STRING(80), allowNull: false },
  filters: { type: DataTypes.TEXT, defaultValue: "{}" },
});
export const NotificationPreference = sequelize.define(
  "NotificationPreference",
  {
    ...common,
    inApp: { type: DataTypes.BOOLEAN, defaultValue: true },
    email: { type: DataTypes.BOOLEAN, defaultValue: false },
    digest: {
      type: DataTypes.ENUM("off", "daily", "weekly"),
      defaultValue: "weekly",
    },
    kinds: { type: DataTypes.TEXT, defaultValue: "[]" },
    // Migration 0031: send web push to the member's subscribed devices.
    push: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    lastDigestAt: { type: DataTypes.DATE },
  },
);
export const Partnership = sequelize.define("Partnership", {
  ...common,
  organizationName: { type: DataTypes.STRING(160), allowNull: false },
  contactEmail: { type: DataTypes.STRING(254), allowNull: false },
  objective: { type: DataTypes.TEXT, allowNull: false },
  status: {
    type: DataTypes.ENUM(
      "requested",
      "reviewing",
      "approved",
      "active",
      "declined",
      "completed",
      "renewal_due",
    ),
    defaultValue: "requested",
  },
  report: DataTypes.TEXT,
  renewalAt: DataTypes.DATE,
});
export const OrganizationMember = sequelize.define(
  "OrganizationMember",
  {
    ...common,
    role: {
      type: DataTypes.ENUM("owner", "admin", "member"),
      defaultValue: "member",
    },
    status: {
      type: DataTypes.ENUM("active", "removed"),
      defaultValue: "active",
    },
  },
  { indexes: [{ unique: true, fields: ["OrganizationId", "UserId"] }] },
);
export const FeatureFlag = sequelize.define("FeatureFlag", {
  ...common,
  key: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  description: { type: DataTypes.STRING(240), defaultValue: "" },
  enabled: { type: DataTypes.BOOLEAN, defaultValue: false },
  // Migration 0023: Arabic/English descriptions and targeting. roles is a JSON
  // array of role names ([] = everyone); rolloutPercent is 0-100 (100 = all).
  descriptionAr: { type: DataTypes.STRING(240), allowNull: false, defaultValue: "" },
  descriptionEn: { type: DataTypes.STRING(240), allowNull: false, defaultValue: "" },
  roles: { type: DataTypes.TEXT, allowNull: false, defaultValue: "[]" },
  rolloutPercent: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 100 },
});
// Site settings (migration 0023): one row per setting, value is JSON text.
export const SiteSetting = sequelize.define("SiteSetting", {
  ...common,
  key: { type: DataTypes.STRING(60), allowNull: false, unique: true },
  value: { type: DataTypes.TEXT, allowNull: false },
  updatedBy: { type: DataTypes.UUID, allowNull: true },
});
export const CmsEntry = sequelize.define(
  "CmsEntry",
  {
    ...common,
    key: { type: DataTypes.STRING(100), allowNull: false },
    locale: { type: DataTypes.ENUM("ar", "en"), allowNull: false },
    value: { type: DataTypes.TEXT, allowNull: false },
    status: {
      type: DataTypes.ENUM("draft", "published"),
      defaultValue: "draft",
    },
  },
  { indexes: [{ unique: true, fields: ["key", "locale"] }] },
);
export const Perk = sequelize.define("Perk", {
  ...common,
  slug: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  provider: { type: DataTypes.STRING(120), allowNull: false },
  providerGroup: {
    type: DataTypes.ENUM("usam", "ecosystem"),
    allowNull: false,
  },
  product: { type: DataTypes.STRING(160), allowNull: false },
  category: { type: DataTypes.STRING(60), allowNull: false },
  titleAr: { type: DataTypes.STRING(200), allowNull: false },
  titleEn: { type: DataTypes.STRING(200), allowNull: false },
  summaryAr: { type: DataTypes.TEXT, allowNull: false },
  summaryEn: { type: DataTypes.TEXT, allowNull: false },
  termsAr: { type: DataTypes.TEXT, defaultValue: "" },
  termsEn: { type: DataTypes.TEXT, defaultValue: "" },
  valueMinUsd: { type: DataTypes.INTEGER, defaultValue: 0 },
  valueMaxUsd: { type: DataTypes.INTEGER, defaultValue: 0 },
  availability: {
    type: DataTypes.ENUM(
      "available",
      "pilot",
      "assisted",
      "targeted",
      "paused",
    ),
    defaultValue: "available",
  },
  featured: { type: DataTypes.BOOLEAN, defaultValue: false },
  status: {
    type: DataTypes.ENUM("draft", "published", "archived"),
    defaultValue: "published",
  },
  requiresPaid: { type: DataTypes.BOOLEAN, defaultValue: true },
});
// CMS entities (migration 0028): programs, rooms and partners shown on /programs,
// /rooms, /partners and their detail pages. Only rows with published = true are public.
// imageAssetId points at a MediaAsset (the admin upload flow); the alt text is kept here.
const cmsColumns = () => ({
  ...common,
  slug: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  titleAr: { type: DataTypes.STRING(200), allowNull: false },
  titleEn: { type: DataTypes.STRING(200), allowNull: false },
  summaryAr: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
  summaryEn: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
  descriptionAr: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
  descriptionEn: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
  persona: { type: DataTypes.STRING(30), allowNull: true },
  imageAssetId: { type: DataTypes.UUID, allowNull: true },
  imageAltAr: { type: DataTypes.STRING(300), allowNull: false, defaultValue: "" },
  imageAltEn: { type: DataTypes.STRING(300), allowNull: false, defaultValue: "" },
  sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  published: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  publishedAt: { type: DataTypes.DATE, allowNull: true },
});
const cmsIndexes = () => [{ fields: ["published", "sortOrder"] }]; // a fresh array per model (Sequelize names the index in place)
export const CmsProgram = sequelize.define(
  "CmsProgram",
  {
    ...cmsColumns(),
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "open" },
    lengthAr: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "" },
    lengthEn: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "" },
    startsAt: { type: DataTypes.DATE, allowNull: true },
    endsAt: { type: DataTypes.DATE, allowNull: true },
  },
  { indexes: cmsIndexes() },
);
export const CmsRoom = sequelize.define(
  "CmsRoom",
  {
    ...cmsColumns(),
    formatAr: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "" },
    formatEn: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "" },
    startsAt: { type: DataTypes.DATE, allowNull: true },
  },
  { indexes: cmsIndexes() },
);
export const CmsPartner = sequelize.define(
  "CmsPartner",
  { ...cmsColumns(), websiteUrl: { type: DataTypes.STRING(300), allowNull: false, defaultValue: "" } },
  { indexes: cmsIndexes() },
);
export const PerkApplication = sequelize.define(
  "PerkApplication",
  {
    ...common,
    startupName: { type: DataTypes.STRING(160), allowNull: false },
    website: { type: DataTypes.STRING(300), defaultValue: "" },
    stage: { type: DataTypes.STRING(60), allowNull: false },
    useCase: { type: DataTypes.TEXT, allowNull: false },
    status: {
      type: DataTypes.ENUM(
        "submitted",
        "reviewing",
        "info_requested",
        "submitted_to_partner",
        "approved",
        "rejected",
        "withdrawn",
      ),
      defaultValue: "submitted",
    },
    adminNote: { type: DataTypes.TEXT, defaultValue: "" },
  },
  { indexes: [{ unique: true, fields: ["PerkId", "UserId"] }] },
);

User.hasMany(Session);
Session.belongsTo(User);
User.hasMany(VerificationToken);
VerificationToken.belongsTo(User);
User.belongsToMany(Community, { through: Membership });
Community.belongsToMany(User, { through: Membership });
User.hasMany(Post);
Post.belongsTo(User);
Community.hasMany(Post);
Post.belongsTo(Community);
Post.hasMany(Comment);
Comment.belongsTo(Post);
Comment.belongsTo(User);
Post.hasMany(Reaction);
Reaction.belongsTo(Post);
Reaction.belongsTo(User);
Comment.hasMany(CommentReaction);
CommentReaction.belongsTo(Comment);
CommentReaction.belongsTo(User);
Draft.belongsTo(User);
Post.hasOne(Poll);
Poll.belongsTo(Post);
Poll.hasMany(PollOption);
PollOption.belongsTo(Poll);
Poll.hasMany(PollVote);
PollVote.belongsTo(Poll);
PollOption.hasMany(PollVote);
PollVote.belongsTo(PollOption);
PollVote.belongsTo(User);
Post.hasMany(Bookmark);
Bookmark.belongsTo(Post);
Bookmark.belongsTo(User);
Community.hasMany(Event);
Event.belongsTo(Community);
Event.belongsTo(User, { as: "organizer", foreignKey: "OrganizerId" });
Event.hasMany(Registration);
Registration.belongsTo(Event);
Registration.belongsTo(User);
Offer.hasMany(Claim);
Claim.belongsTo(Offer);
Claim.belongsTo(User);
Organization.belongsTo(User, { as: "owner", foreignKey: "OwnerId" });
Mentor.belongsTo(User);
MentorRequest.belongsTo(Mentor);
MentorRequest.belongsTo(User);
Conversation.belongsTo(User, { as: "first", foreignKey: "FirstUserId" });
Conversation.belongsTo(User, { as: "second", foreignKey: "SecondUserId" });
Conversation.hasMany(Message);
Message.belongsTo(Conversation);
Message.hasMany(MessageImage);
Message.belongsTo(User, { as: "sender", foreignKey: "SenderId" });
Block.belongsTo(User);
Block.belongsTo(User, { as: "blocked", foreignKey: "BlockedUserId" });
Follow.belongsTo(User, { as: "follower", foreignKey: "FollowerId" });
Follow.belongsTo(User, { as: "following", foreignKey: "FollowingId" });
Challenge.belongsTo(Community);
Challenge.belongsTo(User, { as: "organizer", foreignKey: "OrganizerId" });
Challenge.hasMany(Submission);
Submission.belongsTo(Challenge);
Submission.belongsTo(User);
Notification.belongsTo(User);
Report.belongsTo(User);
AuditLog.belongsTo(User);
AdminInboxAck.belongsTo(User);
// Nullable: no UserId without consent.
ProductEvent.belongsTo(User, { foreignKey: { name: "UserId", allowNull: true }, onDelete: "SET NULL" });
Tag.belongsTo(User, { as: "createdBy", foreignKey: { name: "createdById", allowNull: true }, onDelete: "SET NULL" });
UserTag.belongsTo(User, { foreignKey: { name: "UserId", allowNull: false }, onDelete: "CASCADE" });
UserTag.belongsTo(Tag, { foreignKey: { name: "TagId", allowNull: false }, onDelete: "CASCADE" });
User.hasMany(UserTag, { foreignKey: "UserId", onDelete: "CASCADE", hooks: true });
Tag.hasMany(UserTag, { foreignKey: "TagId", onDelete: "CASCADE", hooks: true });
CommunityRole.belongsTo(Community, { foreignKey: { name: "communityId", allowNull: false }, onDelete: "CASCADE" });
CommunityRole.belongsTo(User, { foreignKey: { name: "userId", allowNull: false }, onDelete: "CASCADE" });
ModerationAction.belongsTo(User);
ModerationAction.belongsTo(Community);
ModerationAction.hasOne(ModerationAppeal);
ModerationAppeal.belongsTo(ModerationAction);
ModerationAppeal.belongsTo(User);
User.hasMany(Subscription);
Subscription.belongsTo(User);
Plan.hasMany(Subscription);
Subscription.belongsTo(Plan);
Plan.hasMany(PlanVersion);
PlanVersion.belongsTo(Plan);
PlanVersion.hasMany(PlanFeature);
PlanFeature.belongsTo(PlanVersion);
Subscription.belongsTo(PlanVersion);
EntitlementGrant.belongsTo(Plan);
EntitlementGrant.belongsTo(User);
UsageCounter.belongsTo(User);
User.hasMany(PaymentAttempt);
PaymentAttempt.belongsTo(User);
Subscription.hasMany(PaymentAttempt);
PaymentAttempt.belongsTo(Subscription);
PaymentAttempt.hasMany(PaymentRefund, { foreignKey: "PaymentAttemptId", constraints: false });
PaymentRefund.belongsTo(PaymentAttempt, { foreignKey: "PaymentAttemptId", constraints: false });
// constraints:false keeps the column identical whether it came from the
// baseline sync or from migration 0004 (which adds it without an FK).
Coupon.hasMany(CouponRedemption);
CouponRedemption.belongsTo(Coupon);
CouponRedemption.belongsTo(User);
CouponRedemption.belongsTo(PaymentAttempt, { foreignKey: "PaymentAttemptId", constraints: false });
PaymentAttempt.hasOne(CouponRedemption, { foreignKey: "PaymentAttemptId", constraints: false });
User.hasMany(MediaAsset);
MediaAsset.belongsTo(User);
Post.hasMany(MediaAsset, { as: "images" });
MediaAsset.belongsTo(Post);
Registration.hasMany(PaymentAttempt, { foreignKey: "RegistrationId", constraints: false });
PaymentAttempt.belongsTo(Registration, { foreignKey: "RegistrationId", constraints: false });
Community.hasMany(Group);
Group.belongsTo(Community);
User.belongsToMany(Group, { through: GroupMembership });
Group.belongsToMany(User, { through: GroupMembership });
Group.hasMany(GroupMembership);
GroupMembership.belongsTo(Group);
GroupMembership.belongsTo(User);
Community.hasMany(Room);
Room.belongsTo(Community);
User.hasMany(RoomApplication);
RoomApplication.belongsTo(User);
Room.hasMany(RoomApplication);
RoomApplication.belongsTo(Room);
User.hasMany(SavedSearch);
SavedSearch.belongsTo(User);
User.hasOne(NotificationPreference);
NotificationPreference.belongsTo(User);
User.hasMany(Partnership);
Partnership.belongsTo(User);
Organization.hasMany(OrganizationMember);
OrganizationMember.belongsTo(Organization);
OrganizationMember.belongsTo(User);
Perk.hasMany(PerkApplication);
PerkApplication.belongsTo(Perk);
User.hasMany(PerkApplication);
PerkApplication.belongsTo(User);

// -------------------------------------------------------------------------
// Performance indexes.
//
// PostgreSQL does NOT index foreign-key columns automatically, and the model
// definitions only declare a few UNIQUE pairs. Without these, "comments for a
// post", "newest posts in a community", "my notifications" etc. are sequential
// scans that slow down as tables grow. Each entry is [Model, [columns...]]:
// the column names are checked against the real model attributes, so a typo
// fails loudly instead of silently creating nothing.
//
// Applied by ensureIndexes(): after sync() in dev/test, and by the versioned
// migration 0002_performance_indexes in production. Idempotent (IF NOT EXISTS).
// -------------------------------------------------------------------------
export const PERFORMANCE_INDEXES = [
  [Post, ["status", "createdAt"]],
  [Post, ["CommunityId", "status", "createdAt"]],
  [Post, ["UserId", "createdAt"]],
  [Comment, ["PostId", "createdAt"]],
  [Comment, ["UserId"]],
  [Reaction, ["PostId"]],
  [Bookmark, ["PostId"]],
  [Notification, ["UserId", "createdAt"]],
  [Notification, ["UserId", "readAt"]],
  [Message, ["ConversationId", "createdAt"]],
  [Conversation, ["initiatorId", "createdAt"]],
  [Conversation, ["FirstUserId"]],
  [Conversation, ["SecondUserId"]],
  [Session, ["UserId"]],
  [Session, ["expiresAt"]],
  [Event, ["status", "startsAt"]],
  [Registration, ["EventId", "status"]],
  [Follow, ["FollowingId"]],
  [Block, ["BlockedUserId"]],
  [Membership, ["CommunityId"]],
  [Subscription, ["UserId", "status"]],
  [Subscription, ["status", "endsAt"]],
  [PaymentAttempt, ["UserId", "createdAt"]],
  [PaymentAttempt, ["SubscriptionId"]],
  [PaymentAttempt, ["status", "createdAt"]],
  [AuditLog, ["createdAt"]],
  [AuditLog, ["UserId"]],
  [VerificationToken, ["UserId", "purpose"]],
  [GroupMembership, ["UserId"]],
  [RoomApplication, ["UserId"]],
  [User, ["status"]],
  [User, ["role"]],
];

const quoteId = (s) => `"${String(s).replace(/"/g, '""')}"`;

export async function ensureIndexes({ log = () => {} } = {}) {
  if (isMysql) return { created: 0, skipped: "mysql" }; // legacy target: no IF NOT EXISTS for indexes
  let created = 0;
  for (const [Model, cols] of PERFORMANCE_INDEXES) {
    const table = Model.getTableName();
    for (const c of cols) {
      if (!Model.rawAttributes[c])
        throw new Error(`index_column_missing:${Model.name}.${c}`);
    }
    const name = `idx_${String(table).toLowerCase()}_${cols.join("_").toLowerCase()}`.slice(0, 60);
    await sequelize.query(
      `CREATE INDEX IF NOT EXISTS ${quoteId(name)} ON ${quoteId(table)} (${cols.map(quoteId).join(", ")})`,
    );
    created++;
  }
  // Trigram indexes make `ILIKE '%term%'` (member/post/user search) use an
  // index instead of scanning every row. PostgreSQL-only, and creating an
  // extension needs privileges the app role may not have (on RDS: rds_superuser),
  // so this is best-effort and reported rather than fatal.
  const trigram = await ensureTrigramIndexes({ log });
  return { created, trigram };
}

// Trigram GIN indexes. The search endpoints run `search_text LIKE '%term%'`
// (server/search.js), so the folded search_text columns are the ones that must
// be indexed; the older name/email/body/title ones serve the admin user search.
// Returns true when every index exists, false when it was skipped (not
// PostgreSQL, or the extension is not available to this role).
export const TRIGRAM_INDEXES = [
  ["Users", "name"], ["Users", "email"], ["Posts", "body"], ["Events", "title"],
  ["Users", "search_text"], ["Posts", "search_text"], ["Events", "search_text"],
];
export async function ensureTrigramIndexes({ log = () => {} } = {}) {
  if (!isPostgres) return false;
  try {
    await sequelize.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
    for (const [table, col] of TRIGRAM_INDEXES) {
      await sequelize.query(
        `CREATE INDEX IF NOT EXISTS ${quoteId(`idx_${table.toLowerCase()}_${col}_trgm`)} ON ${quoteId(table)} USING gin (${quoteId(col)} gin_trgm_ops)`,
      );
    }
    return true;
  } catch (err) {
    log(`pg_trgm indexes skipped: ${String(err.message || err)}`);
    return false;
  }
}

// Audit log rows are insert-only (COM-ADM-01, plan A-01): database triggers
// refuse every UPDATE and DELETE on AuditLogs (and TRUNCATE on PostgreSQL),
// so the app cannot rewrite history. The database role that OWNS the table
// could still drop or disable the trigger; a separate owner role is a deploy
// choice (see RBAC.md).
// Nothing in the app updates or deletes audit rows: users are never
// hard-deleted (the purge in housekeeping.js updates the user row and never
// touches AuditLogs), so the AuditLogs.UserId foreign key never fires, and
// no code calls sync({ alter }) or truncates the table. A future hard delete
// (plan T-22) must keep audit rows.
// Idempotent. Pass { transaction } to run inside a migration. PostgreSQL 11+
// (EXECUTE FUNCTION). Production gets it through migration 0008.
export async function ensureAuditInsertOnly({ transaction } = {}) {
  if (isMysql) return { enforced: false, reason: "mysql" };
  const q = (sql) => sequelize.query(sql, { transaction });
  if (isPostgres) {
    await q(
      "CREATE OR REPLACE FUNCTION audit_log_insert_only() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'audit_log_insert_only'; END; $$ LANGUAGE plpgsql",
    );
    await q("DROP TRIGGER IF EXISTS audit_log_insert_only ON \"AuditLogs\"");
    await q(
      "CREATE TRIGGER audit_log_insert_only BEFORE UPDATE OR DELETE ON \"AuditLogs\" FOR EACH ROW EXECUTE FUNCTION audit_log_insert_only()",
    );
    await q("DROP TRIGGER IF EXISTS audit_log_no_truncate ON \"AuditLogs\"");
    await q(
      "CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON \"AuditLogs\" FOR EACH STATEMENT EXECUTE FUNCTION audit_log_insert_only()",
    );
    return { enforced: true };
  }
  // SQLite has no TRUNCATE; DELETE without WHERE is caught by the DELETE trigger.
  for (const op of ["UPDATE", "DELETE"]) {
    await q(
      `CREATE TRIGGER IF NOT EXISTS audit_log_no_${op.toLowerCase()} BEFORE ${op} ON "AuditLogs" BEGIN SELECT RAISE(ABORT, 'audit_log_insert_only'); END`,
    );
  }
  return { enforced: true };
}

export const PLAN_SEED = [
  {
    code: "free",
    nameAr: "مجاني",
    nameEn: "Free",
    audience: "individual",
    monthlyEgp: 0,
    yearlyEgp: 0,
    featured: false,
    descriptionAr: "للاستكشاف وبناء أول شبكة مهنية داخل مجتمعات USAM.",
    descriptionEn:
      "Explore USAM Communities and start building your professional network.",
    featuresAr: [
      "الانضمام للمجتمعات الأربع",
      "المنشورات والتعليقات والحفظ",
      "الموارد العامة والفعاليات المجانية",
      "ملف عضو أساسي",
    ],
    featuresEn: [
      "Join all four communities",
      "Posts, comments and bookmarks",
      "Public resources and free events",
      "Basic member profile",
    ],
  },
  {
    code: "plus",
    nameAr: "بلس",
    nameEn: "Plus",
    audience: "individual",
    monthlyEgp: 149,
    yearlyEgp: 1490,
    featured: true,
    descriptionAr: "لمن يريد مسارات عملية وغرفًا صغيرة ومزايا أعضاء أعمق.",
    descriptionEn:
      "For members who want practical programs, small rooms and deeper benefits.",
    featuresAr: [
      "كل مزايا المجاني",
      "التقديم على البرامج والغرف المنسقة",
      "أولوية التسجيل في بعض الفعاليات",
      "مزايا وعروض الأعضاء",
      "شارة Plus داخل الملف",
    ],
    featuresEn: [
      "Everything in Free",
      "Apply to programs and curated rooms",
      "Priority access to selected events",
      "Member benefits and offers",
      "Plus profile badge",
    ],
  },
  {
    code: "pro",
    nameAr: "برو",
    nameEn: "Pro",
    audience: "individual",
    monthlyEgp: 349,
    yearlyEgp: 3490,
    featured: false,
    descriptionAr:
      "للمؤسسين والمستقلين والمهنيين الذين يحتاجون دعمًا أقرب وفرص ظهور أكبر.",
    descriptionEn:
      "For founders, freelancers and professionals who need closer support and more visibility.",
    featuresAr: [
      "كل مزايا Plus",
      "جلسة جماعية شهرية مع خبير",
      "أولوية طلب الإرشاد",
      "مراجعة ربع سنوية للملف أو المشروع",
      "دعوات مختارة للقاءات المغلقة",
    ],
    featuresEn: [
      "Everything in Plus",
      "Monthly group expert session",
      "Priority mentorship requests",
      "Quarterly profile or project review",
      "Selected private-event invitations",
    ],
  },
  {
    code: "organization",
    nameAr: "المؤسسات",
    nameEn: "Organization",
    audience: "organization",
    monthlyEgp: 1499,
    yearlyEgp: 14990,
    featured: false,
    descriptionAr:
      "للشركات والجامعات والمجتمعات التي تريد حضورًا منظمًا وتعاونًا مع USAM.",
    descriptionEn:
      "For companies, universities and communities that need an organized USAM presence.",
    featuresAr: [
      "صفحة مؤسسة بعد المراجعة",
      "حتى 10 مقاعد للفريق",
      "نشر فرص أو فعاليات بعد الاعتماد",
      "تقارير تفاعل أساسية",
      "نقطة تواصل للشراكات",
    ],
    featuresEn: [
      "Reviewed organization page",
      "Up to 10 team seats",
      "Approved opportunities or events",
      "Basic engagement reporting",
      "Partnership contact point",
    ],
  },
];

export const COMMUNITY_SEED = [
  [
    "launchpad",
    "LaunchPad",
    "LaunchPad",
    "المؤسسون والمستثمرون",
    "Founders & investors",
    "#d65b39",
  ],
  [
    "freelancespace",
    "FreelanceSpace",
    "FreelanceSpace",
    "المستقلون والعملاء",
    "Freelancers & clients",
    "#4c7295",
  ],
  [
    "hrconnect",
    "HR Connect",
    "HR Connect",
    "أصحاب العمل والتوظيف",
    "Employers & recruiters",
    "#7055a3",
  ],
  [
    "studentzone",
    "StudentZone",
    "StudentZone",
    "الطلاب والمواهب الصاعدة",
    "Students & early talent",
    "#539780",
  ],
];
export const GROUP_SEED = [
  {
    slug: "founder-circle",
    type: "group",
    nameAr: "دائرة المؤسسين",
    nameEn: "Founder Circle",
    description: "نقاشات عملية بين المؤسسين داخل LaunchPad.",
    visibility: "public",
    status: "published",
    community: "launchpad",
  },
  {
    slug: "campus-builders",
    type: "chapter",
    nameAr: "صنّاع المجتمعات الجامعية",
    nameEn: "Campus Builders",
    description: "Chapter للطلاب الذين يبنون مبادرات ومشروعات داخل الجامعات.",
    visibility: "public",
    status: "published",
    community: "studentzone",
  },
];
export const ROOM_SEED = [
  {
    title: "Founder Problem-Solving Room",
    description:
      "جلسة منسقة صغيرة لمناقشة تحدٍ حقيقي وتحديد خطوة متابعة واضحة.",
    capacity: 12,
    status: "open",
    community: "launchpad",
  },
  {
    title: "Portfolio Feedback Room",
    description:
      "مراجعة جماعية منظمة لملفات الأعمال مع موافقة المشاركين على المشاركة.",
    capacity: 10,
    status: "open",
    community: "freelancespace",
  },
];
// Ensure the SQLite data directory exists (no-op for networked dialects).
function ensureSqliteDir() {
  if (isSqlite) {
    const sqlitePath = process.env.SQLITE_PATH || "./data/usam.sqlite";
    // path.dirname resolves the parent correctly on POSIX (/) and Windows (\).
    fs.mkdirSync((sqlitePath.match(/[\\/]/) ? sqlitePath.replace(/[\\/][^\\/]*$/, "") : "."), {
      recursive: true,
    });
  }
}

// Seed reference/catalog data (idempotent via findOrCreate). Safe to run on
// every boot and after migrations; never overwrites existing rows.
export async function seedReferenceData() {
  for (const [
    slug,
    nameAr,
    nameEn,
    descriptionAr,
    descriptionEn,
    accent,
  ] of COMMUNITY_SEED)
      await Community.findOrCreate({
        where: { slug },
        defaults: { nameAr, nameEn, descriptionAr, descriptionEn, accent },
      });
    // Plans ship with EMPTY prices in production (the owner enters them in
    // Admin -> Billing). Tests and local development keep the placeholders.
    const withPrices = seedPlanPrices();
    for (const item of PLAN_SEED)
      await Plan.findOrCreate({
        where: { code: item.code },
        defaults: {
          ...item,
          ...(withPrices ? {} : { monthlyEgp: 0, yearlyEgp: 0 }),
          featuresAr: JSON.stringify(item.featuresAr),
          featuresEn: JSON.stringify(item.featuresEn),
        },
      });
    await seedEntitlements({ sequelize, Plan, PlanVersion, PlanFeature, FeatureDefinition });
    for (const item of GROUP_SEED) {
      const { community: communitySlug, ...defaults } = item;
      const community = await Community.findOne({
        where: { slug: communitySlug },
      });
      await Group.findOrCreate({
        where: { slug: item.slug },
        defaults: { ...defaults, CommunityId: community.id },
      });
    }
    for (const item of ROOM_SEED) {
      const { community: communitySlug, ...defaults } = item;
      const community = await Community.findOne({
        where: { slug: communitySlug },
      });
      await Room.findOrCreate({
        where: { title: item.title },
        defaults: { ...defaults, CommunityId: community.id },
      });
    }
    for (const item of [
      {
        key: "rooms_applications",
        description: "Curated room applications",
        enabled: true,
      },
      {
        key: "saved_searches",
        description: "Member saved searches",
        enabled: true,
      },
      {
        key: "partnership_requests",
        description: "Partnership request workflow",
        enabled: true,
      },
      // Migration 0031. Invite links are ON; web push is OFF until the owner sets VAPID keys.
      { key: "referrals.enabled", description: "Member invite links and the Invited members counter", descriptionEn: "Member invite links and the Invited members counter", enabled: true },
      { key: "push.enabled", description: "Web push notifications (also needs the VAPID keys)", descriptionEn: "Web push notifications (also needs the VAPID keys)", enabled: false },
      // Migration 0038. All three stay OFF until the owner decides.
      { key: "linkpreview.enabled", description: "Link previews under posts (server fetches the page)", descriptionEn: "Link previews under posts (server fetches the page)", enabled: false },
      { key: "plans.trial", description: "Free trial of a paid plan (no payment taken)", descriptionEn: "Free trial of a paid plan (no payment taken)", enabled: false },
      { key: "digest.weekly", description: "Weekly digest email (also needs BROADCAST_EMAIL_ENABLED)", descriptionEn: "Weekly digest email (also needs BROADCAST_EMAIL_ENABLED)", enabled: false },
      // Migration 0037. OFF: members cannot propose communities until the owner decides.
      { key: "communities.member_create", description: "Members may propose new communities (they wait for an admin to approve)", descriptionEn: "Members may propose new communities (they wait for an admin to approve)", enabled: false },
    ])
      await FeatureFlag.findOrCreate({
        where: { key: item.key },
        defaults: item,
      });
  for (const item of perksCatalog)
    await Perk.findOrCreate({
      where: { slug: item.slug },
      defaults: { ...item, status: "published", requiresPaid: true },
    });
}

// initDb: connect + ensure schema + seed.
//   - Non-production (default): sync() the models (disposable dev/test DBs),
//     then seed reference data.
//   - Production: do NOT sync(); schema is owned by migrations. Still seed
//     reference data (idempotent) so a freshly-migrated prod DB has the four
//     communities, plans, groups, rooms, flags and perks.
// Pass { bootstrap:false } to skip sync+seed entirely (used by migrate CLI).
export async function initDb({
  bootstrap = process.env.NODE_ENV !== "production",
  seed = true,
} = {}) {
  ensureSqliteDir();
  await sequelize.authenticate();
  if (bootstrap) {
    await sequelize.sync();
    // Production gets these through migration 0002; dev/test through here.
    await ensureIndexes();
    // Production gets this through migration 0008.
    await ensureAuditInsertOnly();
  }
  if (seed && process.env.SKIP_SEED !== "true") {
    await seedReferenceData();
  }
}
export function publicUser(u) {
  return (
    u && {
      id: u.id,
      name: u.name,
      username: u.username,
      persona: u.persona,
      bio: u.bio,
      headline: u.headline || "",
      location: u.location,
      skills: JSON.parse(u.skills || "[]"),
      avatarUrl: u.avatarUrl || "",
      discoverable: u.discoverable,
      messagesEnabled: u.messagesEnabled,
      language: u.language,
      role: u.role,
      emailVerified: u.emailVerified,
      createdAt: u.createdAt,
    }
  );
}
