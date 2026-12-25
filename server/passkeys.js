// -------------------------------------------------------------------------
// Passkeys: routes (spec section 10, feature 42).
//
//   GET    /api/v1/auth/passkeys                       list my passkeys
//   POST   /api/v1/auth/passkeys/register/options      step-up, then creation options
//   POST   /api/v1/auth/passkeys/register/verify       store the new passkey
//   PATCH  /api/v1/auth/passkeys/:id                   rename
//   DELETE /api/v1/auth/passkeys/:id                   step-up; never the last way in
//   POST   /api/v1/auth/passkeys/assert/options        options for a step-up assertion
//   POST   /api/v1/auth/passkey/login/options          public: discoverable sign-in
//   POST   /api/v1/auth/passkey/login/verify           public: sign in with a passkey
//
// Decisions (also in docs/PASSKEYS.md):
//  - A passkey sign-in always requires user verification (PIN/biometric), so
//    it is possession + verification: it replaces password AND the TOTP code.
//  - As a second factor for step-up (mfa.js stepUp) a fresh passkey assertion
//    can replace the TOTP code. The password is still required. TOTP, its
//    replay protection and REQUIRE_ADMIN_MFA are unchanged and stay OFF by default.
//  - Staff (non-member roles) with a passkey count as MFA-enrolled for
//    REQUIRE_ADMIN_MFA. A staff account whose only second factor is a passkey
//    must sign in with the passkey: the password form answers passkey_required.
//  - Recovery: recovery codes still work for TOTP. A member who loses every
//    passkey signs in with the password. Staff are reset by a super admin
//    (Admin -> Users -> Reset MFA also removes passkeys).
// -------------------------------------------------------------------------
import { generateRegistrationOptions, verifyRegistrationResponse } from "@simplewebauthn/server";
import { config } from "./config.js";
import { Passkey, User, AuditLog } from "./db.js";
import { createLimiter } from "./ratelimit.js";
import { checkSecondFactor } from "./mfa.js";
import {
  relyingParty,
  saveChallenge,
  takeChallenge,
  loginOptions,
  stepUpOptions,
  verifyLogin,
  verifyUserAssertion,
  b64u,
  randomUserHandle,
  MAX_PASSKEYS,
  newPasskeyName,
} from "./passkey-core.js";

const view = (p) => ({
  id: p.id,
  name: p.name,
  createdAt: p.createdAt,
  lastUsedAt: p.lastUsedAt || null,
  deviceType: p.deviceType || "",
  backedUp: !!p.backedUp,
});

const hasPassword = (u) => !String(u.passwordHash || "").startsWith("!");

export function registerPasskeyRoutes(app, deps) {
  const { auth, fail, clean, audit, bcrypt, notify, finishLogin } = deps;
  const base = "/api/v1/auth/passkeys";
  const publicLimit = createLimiter({ name: "passkey-login", windowMs: 10 * 60_000, max: 40 });
  const userLimit = createLimiter({ name: "passkey-user", windowMs: 10 * 60_000, max: 20, key: (req) => req.user?.id || req.ip });
  app.use("/api/v1/auth/passkey", publicLimit);
  app.use(base, (req, res, next) => (req.method === "GET" ? next() : userLimit(req, res, next)));

  const refreshCount = async (user) => {
    const n = await Passkey.count({ where: { UserId: user.id } });
    await User.update({ passkeyCount: n }, { where: { id: user.id } });
    user.passkeyCount = n;
    return n;
  };
  const auditAnon = (req, userId, action, extra = {}) =>
    AuditLog.create({
      UserId: userId,
      action,
      subjectType: "user",
      subjectId: userId,
      details: JSON.stringify({ ...extra, ip: req.ip || "", requestId: req.id || "" }),
    }).catch(() => {});

  // Password (when the account has one) plus, when TOTP is on, a code or a
  // passkey assertion. Accounts with no password need a passkey assertion
  // (or, for the very first passkey of a Google-only account, the session).
  async function stepUp(req, res) {
    const u = req.user;
    const body = req.body || {};
    if (hasPassword(u)) {
      const pw = typeof body.password === "string" ? body.password : "";
      if (!pw || !(await bcrypt.compare(pw, u.passwordHash))) return fail(res, 401, "invalid_credentials"), false;
    }
    if (body.passkey) {
      if (!(await verifyUserAssertion(u, body.passkey))) return fail(res, 401, "invalid_passkey"), false;
      return true;
    }
    if (u.mfaEnabledAt) {
      const r = await checkSecondFactor(u, String(body.code || "").slice(0, 32));
      if (!r.ok) return fail(res, 401, "invalid_mfa_code"), false;
      return true;
    }
    if (!hasPassword(u) && (u.passkeyCount || 0) > 0) return fail(res, 401, "passkey_required"), false;
    return true;
  }

  app.get("/api/v1/auth/passkeys", auth, async (req, res, next) => {
    try {
      const rows = await Passkey.findAll({ where: { UserId: req.user.id }, order: [["createdAt", "ASC"]] });
      res.json({
        items: rows.map(view),
        max: MAX_PASSKEYS,
        needsPassword: hasPassword(req.user),
        totpEnabled: !!req.user.mfaEnabledAt,
        // Staff accounts must keep a second factor when REQUIRE_ADMIN_MFA is on.
        requiredForRole: config.mfa.requireForAdmins && req.user.role !== "member",
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/auth/passkeys/register/options", auth, async (req, res, next) => {
    try {
      const u = req.user;
      if ((u.passkeyCount || 0) >= MAX_PASSKEYS) return fail(res, 409, "passkey_limit");
      if (!(await stepUp(req, res))) return;
      const rp = relyingParty();
      const existing = await Passkey.findAll({ where: { UserId: u.id } });
      const options = await generateRegistrationOptions({
        rpName: rp.rpName,
        rpID: rp.rpID,
        userName: u.email,
        userDisplayName: u.name,
        userID: randomUserHandle(u.id),
        attestationType: "none",
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        excludeCredentials: existing.map((k) => ({ id: k.credentialId, transports: JSON.parse(k.transports || "[]") })),
      });
      res.json({ challengeId: await saveChallenge(options.challenge, "register", u.id), options });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/auth/passkeys/register/verify", auth, async (req, res, next) => {
    try {
      const u = req.user;
      const { challengeId, response } = req.body || {};
      const challenge = await takeChallenge(challengeId, "register", u.id);
      if (!challenge) return fail(res, 400, "invalid_challenge");
      if (!response || typeof response !== "object" || typeof response.id !== "string" || response.id.length > 512)
        return fail(res, 400, "invalid_passkey");
      if ((await Passkey.count({ where: { UserId: u.id } })) >= MAX_PASSKEYS) return fail(res, 409, "passkey_limit");
      const rp = relyingParty();
      let v;
      try {
        v = await verifyRegistrationResponse({
          response,
          expectedChallenge: challenge,
          expectedOrigin: rp.origin,
          expectedRPID: rp.rpID,
          requireUserVerification: true,
        });
      } catch {
        return fail(res, 400, "invalid_passkey");
      }
      if (!v.verified) return fail(res, 400, "invalid_passkey");
      const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
      if (await Passkey.findOne({ where: { credentialId: credential.id } })) return fail(res, 409, "passkey_exists");
      const count = await Passkey.count({ where: { UserId: u.id } });
      let row;
      try {
        row = await Passkey.create({
          UserId: u.id,
          credentialId: credential.id,
          publicKey: b64u(credential.publicKey),
          counter: credential.counter || 0,
          transports: JSON.stringify(Array.isArray(credential.transports) ? credential.transports.slice(0, 6) : []),
          deviceType: credentialDeviceType,
          backedUp: !!credentialBackedUp,
          name: clean(req.body.name, 60) || newPasskeyName(count + 1),
        });
      } catch (err) {
        if (err?.name === "SequelizeUniqueConstraintError") return fail(res, 409, "passkey_exists");
        throw err;
      }
      await refreshCount(u);
      await audit(req, "passkey_added", "passkey", row.id, { name: row.name, deviceType: row.deviceType });
      await notify(u.id, "security", "A passkey was added to your account", "/settings/security");
      res.status(201).json({ item: view(row) });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/auth/passkeys/:id", auth, async (req, res, next) => {
    try {
      const row = await Passkey.findOne({ where: { id: String(req.params.id).slice(0, 64), UserId: req.user.id } });
      if (!row) return fail(res, 404, "not_found");
      const name = clean(req.body?.name, 60);
      if (!name) return fail(res, 400, "invalid_name");
      const from = row.name;
      await row.update({ name });
      await audit(req, "passkey_renamed", "passkey", row.id, { diff: { name: { from, to: name } } });
      res.json({ item: view(row) });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/auth/passkeys/:id", auth, async (req, res, next) => {
    try {
      const u = req.user;
      const row = await Passkey.findOne({ where: { id: String(req.params.id).slice(0, 64), UserId: u.id } });
      if (!row) return fail(res, 404, "not_found");
      const count = await Passkey.count({ where: { UserId: u.id } });
      // Never remove the last way to sign in.
      if (count <= 1) {
        if (!hasPassword(u) && !u.googleId) return fail(res, 409, "last_sign_in_method");
        if (config.mfa.requireForAdmins && u.role !== "member" && !u.mfaEnabledAt) return fail(res, 403, "mfa_required_for_role");
      }
      if (!(await stepUp(req, res))) return;
      await row.destroy();
      await refreshCount(u);
      await audit(req, "passkey_deleted", "passkey", row.id, { name: row.name });
      await notify(u.id, "security", "A passkey was removed from your account", "/settings/security");
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/auth/passkeys/assert/options", auth, async (req, res, next) => {
    try {
      if (!(req.user.passkeyCount > 0)) return fail(res, 409, "no_passkeys");
      res.json(await stepUpOptions(req.user));
    } catch (e) {
      next(e);
    }
  });

  // ---- Sign in (no session yet) ----------------------------------------
  app.post("/api/v1/auth/passkey/login/options", async (req, res, next) => {
    try {
      res.json(await loginOptions());
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/auth/passkey/login/verify", async (req, res, next) => {
    try {
      const r = await verifyLogin(req.body || {});
      if (!r.ok) return fail(res, 401, "invalid_passkey");
      const user = await User.findByPk(r.userId);
      if (!user) return fail(res, 401, "invalid_passkey");
      if (user.lockedUntil && user.lockedUntil > new Date()) return fail(res, 401, "invalid_passkey");
      if (user.isDeleted || user.status === "deleted") return fail(res, 403, "account_deleted");
      if (user.status === "suspended") return fail(res, 403, "account_suspended");
      await auditAnon(req, user.id, "passkey_login", { passkeyId: r.passkey.id });
      await finishLogin(req, res, user, "passkey");
    } catch (e) {
      next(e);
    }
  });
}
