#!/usr/bin/env node
// SEC-05 (COM-SEC-01): blocking dependency scan. Runs npm audit on the
// production dependencies and fails (exit 1) on any high or critical advisory.
// Moderate and low advisories are listed as version debts, not failures, and
// each must be explained in docs/security/DEPENDENCIES.md. Dev dependencies
// are reported only (they never ship to the server). No package is changed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BLOCKING = new Set(["high", "critical"]);

// Fails closed: no npm, a signal, empty output, unparsable output, an npm
// error object (offline, registry down) or a report without the expected
// keys all exit 2. A scan that did not run must never look clean.
function stop(why, r) {
  console.error(`dep-scan: could not run the audit (${why})\n` + String(r?.stderr || "").slice(0, 2000));
  process.exit(2);
}
function audit(extra) {
  const npm = process.env.DEP_SCAN_NPM || "npm";
  const r = spawnSync(npm, ["audit", "--json", ...extra], { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (r.error) stop(r.error.code || String(r.error), r);
  if (r.signal) stop("signal " + r.signal, r);
  if (!r.stdout || !r.stdout.trim()) stop("empty output", r);
  let report;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    stop("output is not JSON", r);
  }
  if (report.error) stop("npm error " + (report.error.code || report.error.summary || "unknown"), r);
  if (typeof report.vulnerabilities !== "object" || typeof report.metadata !== "object") stop("report without vulnerabilities or metadata", r);
  return report;
}
function rows(report) {
  return Object.values(report.vulnerabilities || {}).map((v) => ({
    name: v.name,
    severity: v.severity,
    direct: v.isDirect,
    advisories: (v.via || []).filter((x) => typeof x === "object").map((x) => `${x.title} (${x.url})`),
  }));
}

const prod = rows(audit(["--omit=dev"]));
const dev = rows(audit([])).filter((d) => !prod.some((p) => p.name === d.name));
const blocking = prod.filter((v) => BLOCKING.has(v.severity));
const debts = prod.filter((v) => !BLOCKING.has(v.severity));
const documented = fs.existsSync(path.join(root, "docs/security/DEPENDENCIES.md"))
  ? fs.readFileSync(path.join(root, "docs/security/DEPENDENCIES.md"), "utf8")
  : "";
// A debt counts as explained only by its own row in the debts table
// (first column), not by a mention anywhere in the text.
const tableNames = new Set(
  documented
    .split("\n")
    .map((l) => /^\| `([^`]+)`/.exec(l))
    .filter(Boolean)
    .map((m) => m[1]),
);
const undocumented = debts.filter((v) => !tableNames.has(v.name));

const line = (v) => `  - ${v.name} (${v.severity}${v.direct ? ", direct" : ""})${v.advisories.length ? ": " + v.advisories.join("; ") : ""}`;
console.log(`dep-scan: production ${prod.length} advisory package(s), ${blocking.length} blocking (high or critical)`);
if (blocking.length) console.log("BLOCKING:\n" + blocking.map(line).join("\n"));
if (debts.length) console.log("Version debts (moderate or low):\n" + debts.map(line).join("\n"));
if (dev.length) console.log(`Dev only (report, not shipped): ${dev.map((v) => v.name + " " + v.severity).join(", ")}`);
if (undocumented.length) console.log("Not yet explained in docs/security/DEPENDENCIES.md: " + undocumented.map((v) => v.name).join(", "));
process.exit(blocking.length || undocumented.length ? 1 : 0);
