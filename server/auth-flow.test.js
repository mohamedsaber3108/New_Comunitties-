// Sign-in flow rules (pure): landing page, return paths, error words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { landingFor, explicitReturnPath, safeReturnPath, canGoBackInApp } from "../src/auth/authFlow.js";
import { errorText } from "../src/errorText.js";

test("landing: staff go to /admin, members to /home", () => {
  for (const role of ["admin", "super_admin", "moderator"]) assert.equal(landingFor({ role }), "/admin");
  assert.equal(landingFor({ role: "member" }), "/home");
  assert.equal(landingFor({ role: "mentor" }, undefined), "/home");
  assert.equal(landingFor(null), "/home");
});

test("landing: a requested page wins over the role", () => {
  assert.equal(landingFor({ role: "admin" }, "/perks"), "/perks");
  assert.equal(landingFor({ role: "member" }, "/admin?tab=audit"), "/admin?tab=audit");
});

test("return path: refuses auth pages and off-site paths", () => {
  for (const bad of ["//evil.test", "/\\evil.test", "https://evil.test", "/login", "/reset-password?x=1", "/a\nb", 5, null])
    assert.equal(explicitReturnPath(bad), null, String(bad));
  assert.equal(landingFor({ role: "admin" }, "/login"), "/admin");
  assert.equal(safeReturnPath("/login"), "/home");
  assert.equal(explicitReturnPath("/loginfo"), "/loginfo");
});

test("back: only an in-app previous entry", () => {
  assert.equal(canGoBackInApp({ idx: 2 }), true);
  assert.equal(canGoBackInApp({ idx: 0 }), false);
  assert.equal(canGoBackInApp(null), false);
});

test("error words exist in both languages for the new codes", () => {
  for (const code of ["origin_rejected", "too_many_requests", "sign_in_required"]) {
    const ar = errorText(code, "ar"),
      en = errorText(code, "en");
    assert.notEqual(ar, en, code);
    assert.ok(ar.length > 5 && en.length > 5 && ar !== code && en !== code, code);
  }
});
