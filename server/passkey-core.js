// -------------------------------------------------------------------------
// Passkeys (WebAuthn), shared parts: relying-party settings, single-use
// challenges, and checking an assertion for a known member. No routes here, so
// server/mfa.js can use it for step-up without an import cycle.
//
// The library (@simplewebauthn/server) checks the signature, origin, RP id,
// user presence/verification, the attestation and the signature counter.
// Origin and RP id come from APP_ORIGIN (never hard-coded).
// -------------------------------------------------------------------------
import crypto from "node:crypto";
import { Op } from "sequelize";
import { verifyAuthenticationResponse, generateAuthenticationOptions } from "@simplewebauthn/server";
import { config } from "./config.js";
import { Passkey, WebAuthnChallenge } from "./db.js";

export const CHALLENGE_TTL_MS = 5 * 60_000;
export const MAX_PASSKEYS = 10;

export function relyingParty() {
  const u = new URL(config.appOrigin);
  return { rpID: u.hostname, origin: u.origin, rpName: config.mfa.issuer };
}

export const b64u = (buf) => Buffer.from(buf).toString("base64url");
export const fromB64u = (s) => new Uint8Array(Buffer.from(String(s), "base64url"));

export async function saveChallenge(challenge, purpose, UserId = null) {
  // Old rows are removed on the way, so the table stays small without a job.
  await WebAuthnChallenge.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } }).catch(() => {});
  const row = await WebAuthnChallenge.create({
    challenge,
    purpose,
    UserId,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
  });
  return row.id;
}

// Single use: the row is deleted before anything is checked, so a challenge
// cannot be tried twice (even with a wrong answer) and two parallel requests
// cannot both win. Returns the challenge string or null.
export async function takeChallenge(id, purpose, UserId = null) {
  if (typeof id !== "string" || id.length > 64) return null;
  const row = await WebAuthnChallenge.findOne({ where: { id } });
  if (!row) return null;
  const removed = await WebAuthnChallenge.destroy({ where: { id } });
  if (removed !== 1) return null;
  if (row.purpose !== purpose || row.expiresAt < new Date()) return null;
  if ((row.UserId || null) !== (UserId || null)) return null;
  return row.challenge;
}

const credShapeOk = (r) =>
  r && typeof r === "object" && typeof r.id === "string" && r.id.length > 0 && r.id.length <= 512 && r.response && typeof r.response === "object";

// Check an assertion against one stored passkey and move its counter forward.
// Returns { ok, passkey }.
async function checkAssertion(passkey, response, expectedChallenge) {
  const rp = relyingParty();
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: fromB64u(passkey.publicKey),
        counter: Number(passkey.counter) || 0,
        transports: JSON.parse(passkey.transports || "[]"),
      },
    });
  } catch {
    return { ok: false };
  }
  if (!v.verified) return { ok: false };
  // Compare-and-set on the old counter: a replayed assertion cannot also win.
  const [n] = await Passkey.update(
    { counter: v.authenticationInfo.newCounter, lastUsedAt: new Date() },
    { where: { id: passkey.id, counter: passkey.counter } },
  );
  return n ? { ok: true, passkey } : { ok: false };
}

export async function loginOptions() {
  const rp = relyingParty();
  const options = await generateAuthenticationOptions({ rpID: rp.rpID, userVerification: "required" });
  return { challengeId: await saveChallenge(options.challenge, "login"), options };
}

export async function stepUpOptions(user) {
  const rp = relyingParty();
  const keys = await Passkey.findAll({ where: { UserId: user.id } });
  const options = await generateAuthenticationOptions({
    rpID: rp.rpID,
    userVerification: "required",
    allowCredentials: keys.map((k) => ({ id: k.credentialId, transports: JSON.parse(k.transports || "[]") })),
  });
  return { challengeId: await saveChallenge(options.challenge, "assert", user.id), options };
}

// Sign-in with no user known yet (discoverable credential).
export async function verifyLogin({ challengeId, response }) {
  if (!credShapeOk(response)) return { ok: false };
  const challenge = await takeChallenge(challengeId, "login");
  if (!challenge) return { ok: false };
  const passkey = await Passkey.findOne({ where: { credentialId: response.id } });
  if (!passkey) return { ok: false };
  const r = await checkAssertion(passkey, response, challenge);
  return r.ok ? { ok: true, userId: passkey.UserId, passkey } : { ok: false };
}

// A fresh assertion from one of this member's own passkeys (step-up).
// `body` is { challengeId, response } as sent by the browser.
export async function verifyUserAssertion(user, body) {
  if (!body || typeof body !== "object" || !credShapeOk(body.response)) return false;
  const challenge = await takeChallenge(body.challengeId, "assert", user.id);
  if (!challenge) return false;
  const passkey = await Passkey.findOne({ where: { credentialId: body.response.id, UserId: user.id } });
  if (!passkey) return false;
  return (await checkAssertion(passkey, body.response, challenge)).ok;
}

export const newPasskeyName = (n) => `Passkey ${n}`;
export const randomUserHandle = (userId) => new Uint8Array(crypto.createHash("sha256").update(`usam-passkey:${userId}`).digest());
