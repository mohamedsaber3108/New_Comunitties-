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

function audit(extra) {
  const r = spawnSync("npm", ["audit", "--json", ...extra], { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  try {
    return JSON.parse(r.stdout || "{}");
  } catch {
    console.error("dep-scan: npm audit gave no JSON (offline?)\n" + (r.stderr || "").slice(0, 2000));
    process.exit(2);
  }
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
const undocumented = debts.filter((v) => !documented.includes("`" + v.name + "`"));

const line = (v) => `  - ${v.name} (${v.severity}${v.direct ? ", direct" : ""})${v.advisories.length ? ": " + v.advisories.join("; ") : ""}`;
console.log(`dep-scan: production ${prod.length} advisory package(s), ${blocking.length} blocking (high or critical)`);
if (blocking.length) console.log("BLOCKING:\n" + blocking.map(line).join("\n"));
if (debts.length) console.log("Version debts (moderate or low):\n" + debts.map(line).join("\n"));
if (dev.length) console.log(`Dev only (report, not shipped): ${dev.map((v) => v.name + " " + v.severity).join(", ")}`);
if (undocumented.length) console.log("Not yet explained in docs/security/DEPENDENCIES.md: " + undocumented.map((v) => v.name).join(", "));
process.exit(blocking.length || undocumented.length ? 1 : 0);
