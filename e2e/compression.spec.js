// The built app is served precompressed: brotli, then gzip, never for the API.
import { test, expect } from "@playwright/test";

async function entryScript(request) {
  const html = await (await request.get("/")).text();
  return /\/assets\/index-[\w-]+\.js/.exec(html)[0];
}

test("entry JS, CSS and the HTML shell are sent with brotli or gzip", async ({ request }) => {
  const js = await entryScript(request);
  const html = await (await request.get("/")).text();
  const css = /\/assets\/index-[\w-]+\.css/.exec(html)[0];
  for (const url of [js, css, "/"]) {
    const br = await request.get(url, { headers: { "Accept-Encoding": "br" } });
    expect(br.headers()["content-encoding"], url).toBe("br");
    expect(br.headers().vary).toMatch(/Accept-Encoding/i);
    const gz = await request.get(url, { headers: { "Accept-Encoding": "gzip" } });
    expect(gz.headers()["content-encoding"], url).toBe("gzip");
  }
  const sw = await request.get("/sw.js", { headers: { "Accept-Encoding": "br" } });
  expect(sw.headers()["cache-control"]).toBe("no-cache");
});

test("API responses are not compressed", async ({ request }) => {
  const r = await request.get("/api/v1/health", { headers: { "Accept-Encoding": "br, gzip" } });
  expect(r.headers()["content-encoding"]).toBeUndefined();
});

test("the page still loads and runs with compressed files", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("usam-intro-seen", "1"));
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeVisible();
  expect(errors).toEqual([]);
});
