// -------------------------------------------------------------------------
// In-process telemetry for the admin health page. No new service, no storage.
//   - request metrics: counts and latency over a sliding window of the last
//     METRIC_WINDOW_MS (5 minutes), kept as per-second-bucketed samples capped
//     at SAMPLE_MAX so memory stays bounded;
//   - CSP violation reports: aggregated by (directive, blocked host), capped.
// shortcut: single node only and lost on restart. Move to a shared store if the
// app ever runs on more than one instance.
// Nothing here keeps a body, a query string, a cookie or a user id.
// -------------------------------------------------------------------------
export const METRIC_WINDOW_MS = 5 * 60_000;
export const SAMPLE_MAX = 20_000;
export const CSP_GROUP_MAX = 200;
export const CSP_BODY_MAX = 8 * 1024;

let samples = []; // { t, ms, status }
let total = 0;
let totalErrors = 0;

export function recordRequest(ms, status, now = Date.now()) {
  total++;
  if (status >= 500) totalErrors++;
  samples.push({ t: now, ms, status });
  if (samples.length > SAMPLE_MAX) samples = samples.slice(samples.length - SAMPLE_MAX);
}

export function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

export function requestMetrics(now = Date.now()) {
  const cutoff = now - METRIC_WINDOW_MS;
  samples = samples.filter((s) => s.t >= cutoff);
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  const errors = samples.filter((s) => s.status >= 500).length;
  return {
    windowSeconds: METRIC_WINDOW_MS / 1000,
    requests: samples.length,
    errors,
    errorRate: samples.length ? Math.round((errors / samples.length) * 10000) / 10000 : 0,
    p50Ms: percentile(ms, 50),
    p95Ms: percentile(ms, 95),
    totalSinceStart: total,
    errorsSinceStart: totalErrors,
  };
}

export function resetMetrics() {
  samples = [];
  total = 0;
  totalErrors = 0;
  cspGroups.clear();
  cspTotal = 0;
}

// ---- CSP reports --------------------------------------------------------
const cspGroups = new Map();
let cspTotal = 0;

const short = (v, max) =>
  String(v ?? "")
    // eslint-disable-next-line no-control-regex -- control characters are stripped on purpose
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

// Only the host of a URL is kept (paths and queries can carry tokens).
export function hostOf(v) {
  const s = String(v ?? "");
  if (["inline", "eval", "data", "blob", "self", ""].includes(s)) return s || "unknown";
  try {
    return new URL(s).host.slice(0, 100) || "unknown";
  } catch {
    return short(s, 40) || "unknown";
  }
}

// Accepts the legacy {"csp-report": {...}} body and the Reporting API array
// [{type:"csp-violation", body:{...}}]. Returns the normalised list.
export function parseCspReports(body) {
  const out = [];
  const take = (r) => {
    if (!r || typeof r !== "object") return;
    const directive = short(r["effective-directive"] || r.effectiveDirective || r["violated-directive"] || r.violatedDirective, 60).split(" ")[0];
    if (!directive) return;
    out.push({ directive, blocked: hostOf(r["blocked-uri"] ?? r.blockedURL ?? r.blockedUri), document: hostOf(r["document-uri"] ?? r.documentURL) });
  };
  if (Array.isArray(body)) for (const e of body.slice(0, 20)) take(e?.type === "csp-violation" || e?.body ? e.body : null);
  else if (body && typeof body === "object") take(body["csp-report"] || null);
  return out;
}

export function recordCspReports(list, now = new Date()) {
  for (const r of list) {
    cspTotal++;
    const key = `${r.directive}|${r.blocked}`;
    const g = cspGroups.get(key);
    if (g) {
      g.count++;
      g.last = now.toISOString();
    } else {
      if (cspGroups.size >= CSP_GROUP_MAX) {
        // Drop the group seen longest ago so new problems still show up.
        let oldest = null;
        for (const [k, v] of cspGroups) if (!oldest || v.last < oldest[1].last) oldest = [k, v];
        cspGroups.delete(oldest[0]);
      }
      cspGroups.set(key, { directive: r.directive, blocked: r.blocked, count: 1, first: now.toISOString(), last: now.toISOString() });
    }
  }
}

export function cspSummary(limit = 20) {
  return {
    total: cspTotal,
    groups: [...cspGroups.values()].sort((a, b) => b.count - a.count).slice(0, limit),
  };
}

// Route: POST /api/v1/csp-report. Answers 204 for every well-sized request, so
// a page cannot learn anything from it. Always the same cheap work per call.
export function registerCspReport(app, { express, limiter }) {
  const parse = express.json({ type: ["application/csp-report", "application/reports+json", "application/json"], limit: CSP_BODY_MAX });
  app.post("/api/v1/csp-report", limiter, parse, (req, res) => {
    recordCspReports(parseCspReports(req.body));
    res.status(204).end();
  });
}
