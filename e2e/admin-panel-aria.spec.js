/* global document, window */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

test("admin tabs never point at a missing panel while a section chunk loads (aria-controls)", async ({ browser }) => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const email = uniqueEmail("dbg-a11y");
  await signUp(page, { name: "Dbg Admin", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  await page.route(/TabBody.*\.js/, async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/admin");
  await page.locator("h1:visible, h2:visible").first().waitFor();
  await page.evaluate(axeSource);
  const out = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: ["aria-valid-attr-value"], resultTypes: ["violations"] });
    return r.violations.flatMap((v) => v.nodes.map((n) => n.html.slice(0, 200)));
  });
  expect(out).toEqual([]);
  await ctx.close();
});
