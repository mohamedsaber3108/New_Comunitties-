// Verifies assertProductionConfig() actually blocks the unsafe combinations
// it documents. These are plain unit tests (no server boot, no DB).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Each case sets env vars, re-imports a FRESH config module (env is read at
// import time), asserts, then resets process.env for the next case.
async function freshConfig() {
  const mod = await import(`./config.js?t=${Date.now()}-${Math.random()}`);
  return mod;
}
// Start from a known baseline regardless of what the surrounding shell/CI has
// exported: drop every variable config.js reads, then snapshot.
for (const k of [
  "RATE_LIMIT_DISABLED", "PAYMENTS_ENABLED", "MPGS_MERCHANT_ID", "MPGS_API_PASSWORD", "MPGS_GATEWAY_URL",
  "MPGS_WEBHOOK_SECRET", "MPGS_API_VERSION", "MPGS_CURRENCY",
  "EMAIL_PROVIDER", "EMAIL_FROM", "REQUIRE_EMAIL_VERIFICATION", "REGISTRATION_ENABLED", "COOKIE_SECURE",
  "STORAGE_DRIVER", "S3_BUCKET", "SMTP_HOST", "DATABASE_URL", "DB_DIALECT", "DB_HOST", "APP_ORIGIN", "FRONTEND_URL", "STAGING_INSECURE_HTTP",
  "REQUIRE_ADMIN_MFA", "MFA_ENCRYPTION_KEY", "ALLOW_STAFF_WITHOUT_MFA",
]) delete process.env[k];
const SNAPSHOT = { ...process.env };
function reset() {
  for (const k of Object.keys(process.env)) if (!(k in SNAPSHOT)) delete process.env[k];
  Object.assign(process.env, SNAPSHOT);
}

test("baseline minimal-valid production config passes", async () => {
  reset();
  Object.assign(process.env, {
    NODE_ENV: "production",
    DB_DIALECT: "postgres",
    DATABASE_URL: "postgres://u:p@host/db",
    APP_ORIGIN: "https://usam.example",
    FRONTEND_URL: "https://usam.example",
    COOKIE_SECURE: "true",
    EMAIL_PROVIDER: "ses",
    EMAIL_FROM: "USAM <no-reply@usam.example>",
    REQUIRE_ADMIN_MFA: "true",
    MFA_ENCRYPTION_KEY: "ab".repeat(32),
  });
  const { assertProductionConfig } = await freshConfig();
  const check = assertProductionConfig();
  assert.equal(check.ok, true, JSON.stringify(check.errors));
  reset();
});

test("staff MFA start guard: refused without the flag, ok with it, escape warns loudly", async () => {
  const base = {
    NODE_ENV: "production",
    DB_DIALECT: "postgres",
    DATABASE_URL: "postgres://u:p@host/db",
    APP_ORIGIN: "https://usam.example",
    FRONTEND_URL: "https://usam.example",
    COOKIE_SECURE: "true",
    EMAIL_PROVIDER: "ses",
    EMAIL_FROM: "USAM <no-reply@usam.example>",
  };
  reset();
  Object.assign(process.env, base);
  let check = (await freshConfig()).assertProductionConfig();
  assert.equal(check.ok, false);
  assert.match(check.errors.join(" | "), /REQUIRE_ADMIN_MFA/);
  assert.match(check.errors.join(" | "), /MFA_ENCRYPTION_KEY/);
  // Flag without a key is still refused.
  reset();
  Object.assign(process.env, base, { REQUIRE_ADMIN_MFA: "true" });
  check = (await freshConfig()).assertProductionConfig();
  assert.equal(check.ok, false);
  reset();
  Object.assign(process.env, base, { REQUIRE_ADMIN_MFA: "true", MFA_ENCRYPTION_KEY: "ab".repeat(32) });
  check = (await freshConfig()).assertProductionConfig();
  assert.equal(check.ok, true, JSON.stringify(check.errors));
  reset();
  Object.assign(process.env, base, { ALLOW_STAFF_WITHOUT_MFA: "true" });
  check = (await freshConfig()).assertProductionConfig();
  assert.equal(check.ok, true, JSON.stringify(check.errors));
  assert.match(check.warnings.join(" | "), /ALLOW_STAFF_WITHOUT_MFA=true/);
  reset();
});

test("rejects sqlite, http origin, insecure cookie, and disabled rate limiting", async () => {
  reset();
  Object.assign(process.env, {
    NODE_ENV: "production",
    DB_DIALECT: "sqlite",
    APP_ORIGIN: "http://usam.example",
    FRONTEND_URL: "http://usam.example",
    COOKIE_SECURE: "false",
    RATE_LIMIT_DISABLED: "true",
    EMAIL_PROVIDER: "console",
    REGISTRATION_ENABLED: "false",
  });
  const { assertProductionConfig } = await freshConfig();
  const check = assertProductionConfig();
  assert.equal(check.ok, false);
  const joined = check.errors.join(" | ");
  assert.match(joined, /DB_DIALECT/);
  assert.match(joined, /APP_ORIGIN/);
  assert.match(joined, /FRONTEND_URL/);
  assert.match(joined, /COOKIE_SECURE/);
  assert.match(joined, /RATE_LIMIT_DISABLED/);
  reset();
});

test("rejects require-email-verification with the console transport while registration is open", async () => {
  reset();
  Object.assign(process.env, {
    NODE_ENV: "production",
    DB_DIALECT: "postgres",
    DATABASE_URL: "postgres://u:p@host/db",
    APP_ORIGIN: "https://usam.example",
    FRONTEND_URL: "https://usam.example",
    COOKIE_SECURE: "true",
    EMAIL_PROVIDER: "console",
    REQUIRE_EMAIL_VERIFICATION: "true",
    REGISTRATION_ENABLED: "true",
  });
  const { assertProductionConfig } = await freshConfig();
  const check = assertProductionConfig();
  assert.equal(check.ok, false);
  assert.match(check.errors.join(" | "), /could never verify/);
  reset();
});

const PROD_BASE = {
  NODE_ENV: "production",
  DB_DIALECT: "postgres",
  DATABASE_URL: "postgres://u:p@host/db",
  APP_ORIGIN: "https://usam.example",
  FRONTEND_URL: "https://usam.example",
  COOKIE_SECURE: "true",
  EMAIL_PROVIDER: "ses",
  EMAIL_FROM: "USAM <no-reply@usam.example>",
  REQUIRE_ADMIN_MFA: "true",
  MFA_ENCRYPTION_KEY: "ab".repeat(32),
};

test("MPGS: payments are off by default and need no MPGS_* values", async () => {
  reset();
  Object.assign(process.env, PROD_BASE);
  const mod = await freshConfig();
  assert.equal(mod.config.mpgs.enabled, false);
  assert.equal(mod.config.mpgs.currency, "EGP");
  assert.deepEqual(mod.mpgsConfigErrors(mod.config.mpgs), []);
  assert.equal(mod.assertProductionConfig().ok, true);
  reset();
});

test("MPGS: PAYMENTS_ENABLED=true names every missing MPGS_* variable (production and startup check)", async () => {
  reset();
  Object.assign(process.env, PROD_BASE, { PAYMENTS_ENABLED: "true", MPGS_MERCHANT_ID: "TESTUSAM" });
  const mod = await freshConfig();
  const check = mod.assertProductionConfig();
  assert.equal(check.ok, false);
  const msg = check.errors.join(" | ");
  for (const k of ["MPGS_API_PASSWORD", "MPGS_GATEWAY_URL", "MPGS_WEBHOOK_SECRET"]) assert.match(msg, new RegExp(k));
  assert.doesNotMatch(msg, /MPGS_MERCHANT_ID,/);
  // The same check runs at startup in every environment.
  assert.match(mod.mpgsConfigErrors(mod.config.mpgs).join(" "), /MPGS_API_PASSWORD/);
  reset();
});

test("MPGS: gateway URL must be https, version numeric, currency ISO; a full set passes", async () => {
  reset();
  Object.assign(process.env, PROD_BASE, {
    PAYMENTS_ENABLED: "true",
    MPGS_MERCHANT_ID: "TESTUSAM",
    MPGS_API_PASSWORD: "fake-api-password",
    MPGS_GATEWAY_URL: "http://gateway.example",
    MPGS_WEBHOOK_SECRET: "fake-webhook-secret",
    MPGS_API_VERSION: "latest",
  });
  let mod = await freshConfig();
  let errs = mod.mpgsConfigErrors(mod.config.mpgs).join(" | ");
  assert.match(errs, /MPGS_GATEWAY_URL must be a valid https URL/);
  assert.match(errs, /MPGS_API_VERSION/);
  reset();
  Object.assign(process.env, PROD_BASE, {
    PAYMENTS_ENABLED: "true",
    MPGS_MERCHANT_ID: "TESTUSAM",
    MPGS_API_PASSWORD: "fake-api-password",
    MPGS_GATEWAY_URL: "https://gateway.example",
    MPGS_WEBHOOK_SECRET: "fake-webhook-secret",
  });
  mod = await freshConfig();
  assert.deepEqual(mod.mpgsConfigErrors(mod.config.mpgs), []);
  assert.equal(mod.config.mpgs.apiVersion, "100");
  assert.equal(mod.config.mpgs.configured, true);
  assert.equal(mod.assertProductionConfig().ok, true);
  reset();
});

test("MPGS: gateway URL must be an origin only (no path, query or hash)", async () => {
  for (const url of ["https://gateway.example/api", "https://gateway.example/?x=1", "https://gateway.example/#frag", "https://gateway.example/a/"]) {
    reset();
    Object.assign(process.env, PROD_BASE, {
      PAYMENTS_ENABLED: "true",
      MPGS_MERCHANT_ID: "TESTUSAM",
      MPGS_API_PASSWORD: "fake-api-password",
      MPGS_GATEWAY_URL: url,
      MPGS_WEBHOOK_SECRET: "fake-webhook-secret",
    });
    const mod = await freshConfig();
    assert.match(mod.mpgsConfigErrors(mod.config.mpgs).join(" | "), /MPGS_GATEWAY_URL must be a valid https URL/, url);
  }
  reset();
});

test("MPGS: the process refuses to start with PAYMENTS_ENABLED=true and a missing MPGS variable", () => {
  const env = { ...process.env, NODE_ENV: "development", PAYMENTS_ENABLED: "true", MPGS_MERCHANT_ID: "TESTUSAM", MPGS_API_PASSWORD: "fake-api-password", MPGS_GATEWAY_URL: "https://gateway.example", PORT: "0" };
  delete env.MPGS_WEBHOOK_SECRET;
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("./index.js", import.meta.url))], { env, encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 1, `exit code (stderr: ${r.stderr})`);
  const out = `${r.stdout}\n${r.stderr}`;
  assert.match(out, /MPGS_WEBHOOK_SECRET/);
  assert.match(out, /invalid_payments_config/);
  assert.doesNotMatch(out, /fake-api-password/, "the secret is never printed");
});

test("non-production environments are never blocked", async () => {
  reset();
  process.env.NODE_ENV = "development";
  const { assertProductionConfig } = await freshConfig();
  assert.deepEqual(assertProductionConfig(), { ok: true, warnings: [] });
  reset();
});

test("STAGING_INSECURE_HTTP relaxes ONLY the HTTPS checks, and only when set", async () => {
  const base = {
    NODE_ENV: "production",
    DB_DIALECT: "postgres",
    DATABASE_URL: "postgres://u:p@host/db",
    APP_ORIGIN: "http://13.48.0.1:8080",
    FRONTEND_URL: "http://13.48.0.1:8080",
    COOKIE_SECURE: "false",
    EMAIL_PROVIDER: "console",
    REQUIRE_EMAIL_VERIFICATION: "false",
    REQUIRE_ADMIN_MFA: "true",
    MFA_ENCRYPTION_KEY: "ab".repeat(32),
  };
  reset();
  Object.assign(process.env, base);
  let check = (await freshConfig()).assertProductionConfig();
  assert.equal(check.ok, false, "plain HTTP is refused by default");
  reset();
  Object.assign(process.env, base, { STAGING_INSECURE_HTTP: "true" });
  check = (await freshConfig()).assertProductionConfig();
  assert.equal(check.ok, true, JSON.stringify(check.errors));
  assert.match(check.warnings.join(" | "), /WITHOUT HTTPS/);
  // Everything else is still enforced: SQLite, disabled rate limits, etc.
  reset();
  Object.assign(process.env, base, { STAGING_INSECURE_HTTP: "true", DB_DIALECT: "sqlite", RATE_LIMIT_DISABLED: "true" });
  check = (await freshConfig()).assertProductionConfig();
  assert.equal(check.ok, false);
  assert.match(check.errors.join(" | "), /DB_DIALECT/);
  assert.match(check.errors.join(" | "), /RATE_LIMIT_DISABLED/);
  reset();
});