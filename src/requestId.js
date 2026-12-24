// The id of the last server answer that failed (HTTP 5xx), taken from the
// X-Request-Id header the server sets on every response. The /500 page and the
// error boundary show it so a member can quote it to support, and support can
// find the one log line. A failure that never reached the server gets a short
// browser reference instead (prefix "c-"); it only helps to tell reports apart.
let lastFailed = "";
export function noteFailedRequest(id) {
  if (typeof id === "string" && /^[A-Za-z0-9._-]{8,64}$/.test(id)) lastFailed = id;
}
export function currentRequestId() {
  if (lastFailed) return lastFailed;
  try {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    return `c-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  } catch {
    return "c-00000000";
  }
}
