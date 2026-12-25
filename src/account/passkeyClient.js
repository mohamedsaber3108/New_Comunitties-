// Passkey calls for the browser. This file is only ever loaded with import()
// (login page, Settings -> Security), and it loads @simplewebauthn/browser the
// same way, so none of it is in the main bundle.
import { api } from "../core.jsx";

const lib = () => import("@simplewebauthn/browser");

export const passkeysSupported = () =>
  typeof window !== "undefined" && !!window.PublicKeyCredential && typeof navigator.credentials?.get === "function";

// Sign in. conditional=true only waits for the browser's autofill list (no popup).
export async function passkeyLogin({ conditional = false } = {}) {
  const { startAuthentication } = await lib();
  const { challengeId, options } = await api("/auth/passkey/login/options", { method: "POST", body: "{}" });
  const response = await startAuthentication({ optionsJSON: options, useBrowserAutofill: conditional });
  return api("/auth/passkey/login/verify", { method: "POST", body: JSON.stringify({ challengeId, response }) });
}

export async function conditionalAvailable() {
  try {
    return !!(await window.PublicKeyCredential?.isConditionalMediationAvailable?.());
  } catch {
    return false;
  }
}

// stepUp: { password?, code?, passkey? } as the server expects.
export async function registerPasskey(stepUp, name) {
  const { startRegistration } = await lib();
  const { challengeId, options } = await api("/auth/passkeys/register/options", { method: "POST", body: JSON.stringify(stepUp) });
  const response = await startRegistration({ optionsJSON: options });
  return api("/auth/passkeys/register/verify", { method: "POST", body: JSON.stringify({ challengeId, response, name }) });
}

// A fresh assertion from one of my passkeys, to use as { passkey } in a step-up body.
export async function assertWithPasskey() {
  const { startAuthentication } = await lib();
  const { challengeId, options } = await api("/auth/passkeys/assert/options", { method: "POST", body: "{}" });
  const response = await startAuthentication({ optionsJSON: options });
  return { challengeId, response };
}

// The browser cancelled or timed out (the person closed the sheet): not an error to shout about.
export const wasCancelled = (e) => e?.name === "NotAllowedError" || e?.name === "AbortError";
