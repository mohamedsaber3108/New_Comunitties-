// SEC-05 (COM-SEC-01): the dependency gate fails closed. A fake npm stands in
// for each case, so the test needs no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "dep-scan.mjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "usam-depscan-"));

// A fake npm: prints the given stdout and exits with the given code.
function fakeNpm(name, stdout, code = 0) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(stdout)});\nprocess.exit(${code});\n`);
  fs.chmodSync(p, 0o755);
  return p;
}
const run = (npm) => spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, DEP_SCAN_NPM: npm } });
const report = (vulns) => JSON.stringify({ auditReportVersion: 2, vulnerabilities: vulns, metadata: { vulnerabilities: {} } });
const v = (name, severity) => ({ [name]: { name, severity, isDirect: true, via: [] } });

test("SEC-05: npm missing exits 2, never clean", () => {
  assert.equal(run(path.join(dir, "no-such-npm")).status, 2);
});
test("SEC-05: offline (npm error object), empty output and non-JSON exit 2", () => {
  assert.equal(run(fakeNpm("offline", JSON.stringify({ error: { code: "ENOTFOUND", summary: "offline" } }), 1)).status, 2);
  assert.equal(run(fakeNpm("empty", "")).status, 2);
  assert.equal(run(fakeNpm("junk", "not json")).status, 2);
  assert.equal(run(fakeNpm("nokeys", "{}")).status, 2);
});
test("SEC-05: a high or critical production advisory blocks (exit 1)", () => {
  const r = run(fakeNpm("high", report(v("left-pad", "high")), 1));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /BLOCKING/);
});
test("SEC-05: an explained moderate passes; an unexplained one fails", () => {
  assert.equal(run(fakeNpm("explained", report(v("uuid", "moderate")), 1)).status, 0);
  const r = run(fakeNpm("unexplained", report(v("some-new-lib", "moderate")), 1));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Not yet explained/);
});
test("SEC-05: no advisories is clean", () => {
  assert.equal(run(fakeNpm("clean", report({}))).status, 0);
});
