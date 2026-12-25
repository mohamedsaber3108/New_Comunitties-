// Test-only software authenticator (WebAuthn, ES256, "none" attestation).
// It builds the same JSON a browser sends for navigator.credentials.create()
// and .get(), so the real @simplewebauthn/server code checks it end to end.
import crypto from "node:crypto";

const sha256 = (b) => crypto.createHash("sha256").update(b).digest();
const b64u = (b) => Buffer.from(b).toString("base64url");

// Minimal CBOR writer: unsigned/negative ints, byte strings, text, maps.
function head(major, n) {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(n, 1);
  return b;
}
function cbor(v) {
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (typeof v === "string") {
    const t = Buffer.from(v);
    return Buffer.concat([head(3, t.length), t]);
  }
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  const entries = v instanceof Map ? [...v.entries()] : Object.entries(v);
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

export class SoftAuthenticator {
  constructor({ rpID, origin, uv = true }) {
    this.rpID = rpID;
    this.origin = origin;
    this.uv = uv;
    this.counter = 0;
    this.credentialId = crypto.randomBytes(32);
    this.keys = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.userHandle = null;
  }
  get id() {
    return b64u(this.credentialId);
  }
  #flags(attested) {
    return 0x01 | (this.uv ? 0x04 : 0) | (attested ? 0x40 : 0);
  }
  register(options, { origin = this.origin } = {}) {
    const jwk = this.keys.publicKey.export({ format: "jwk" });
    const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
    const counter = Buffer.alloc(4);
    const idLen = Buffer.alloc(2);
    idLen.writeUInt16BE(this.credentialId.length);
    const authData = Buffer.concat([sha256(this.rpID), Buffer.from([this.#flags(true)]), counter, Buffer.alloc(16), idLen, this.credentialId, cose]);
    this.userHandle = options.user.id;
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin }));
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      response: {
        clientDataJSON: b64u(clientData),
        attestationObject: b64u(cbor({ fmt: "none", attStmt: {}, authData })),
        transports: ["internal"],
      },
      clientExtensionResults: {},
    };
  }
  sign(options, { origin = this.origin, bumpCounter = true } = {}) {
    if (bumpCounter) this.counter++;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    const authData = Buffer.concat([sha256(this.rpID), Buffer.from([this.#flags(false)]), counter]);
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: options.challenge, origin }));
    const signature = crypto.sign("sha256", Buffer.concat([authData, sha256(clientData)]), this.keys.privateKey);
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      response: {
        clientDataJSON: b64u(clientData),
        authenticatorData: b64u(authData),
        signature: b64u(signature),
        userHandle: this.userHandle,
      },
      clientExtensionResults: {},
    };
  }
}
