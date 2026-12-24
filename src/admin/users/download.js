// POST to an admin route that answers with a CSV file (or with JSON, for an
// error or a "waiting for approval" answer). api() in main.jsx always parses
// JSON, so the CSV routes use this small helper instead.
const API = "/api/v1";

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Resolves { json } for a JSON answer, or { file } after the CSV was handed to the browser.
// Rejects with Error(code) and .body for an error answer.
export async function postForFile(path, body) {
  const r = await fetch(API + path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const type = r.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    const json = await r.json().catch(() => ({}));
    if (r.status === 401 && json.error === "session_ended") window.dispatchEvent(new Event("usam:session-ended"));
    if (!r.ok) throw Object.assign(new Error(json.error || "request_failed"), { body: json });
    return { json };
  }
  if (!r.ok) throw new Error("request_failed");
  const blob = await r.blob();
  const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "")?.[1] || "users.csv";
  saveBlob(blob, name);
  return { file: name };
}
