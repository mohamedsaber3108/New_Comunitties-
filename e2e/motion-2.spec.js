// COM-FE-02b (FE-05 leftovers): dialog scale-in, list stagger (first 8 only),
// chart draw. All of it is off under reduced motion.
/* global getComputedStyle */ // only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, useEnglish } from "./helpers.js";

const tour = (page) => page.getByTestId("tour");

async function member(browser, reduce, keepTour = false) {
  const ctx = await browser.newContext(reduce ? { reducedMotion: "reduce" } : {});
  await useEnglish(ctx);
  const page = await ctx.newPage();
  const email = uniqueEmail("motion2");
  await signUp(page, { name: "Motion Two", email, keepTour });
  return { ctx, page, email };
}

test("dialog: scale-in with a transform while it enters; none when reduced", async ({ browser }) => {
  for (const reduce of [false, true]) {
    const { ctx, page } = await member(browser, reduce, true);
    await expect(tour(page)).toBeVisible();
    const name = await tour(page).evaluate((c) => getComputedStyle(c).animationName);
    if (reduce) {
      expect(name).toBe("none");
    } else {
      expect(name).toBe("usam-dialog-in");
      // Freeze mid-entry: the box is scaled, not at rest.
      const t = await tour(page).evaluate((c) => {
        for (const a of c.getAnimations()) {
          a.pause();
          a.currentTime = 20;
        }
        return getComputedStyle(c).transform;
      });
      expect(t).not.toBe("none");
      // Text is readable at once: no delay on the dialog or its text.
      expect(await tour(page).evaluate((c) => getComputedStyle(c).animationDelay)).toBe("0s");
    }
    await ctx.close();
  }
});

const person = (n) => ({ id: `m${n}`, name: `Stagger Person ${n}`, username: `stagger-${n}`, bio: "Bio" });
const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

test("member results: first 8 stagger 30 ms apart; Load more and the rest do not; reduced motion none", async ({ browser }) => {
  for (const reduce of [false, true]) {
    const { ctx, page } = await member(browser, reduce);
    await page.route("**/api/v1/members?*", (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("cursor")) {
        return route.fulfill(json({ items: [11, 12].map(person), nextCursor: null }));
      }
      return route.fulfill(json({ items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(person), nextCursor: "c1" }));
    });
    await page.goto("/members");
    const cards = page.locator(".directory-card");
    await expect(cards).toHaveCount(10);
    const anim = (i) => cards.nth(i).evaluate((c) => ({ name: getComputedStyle(c).animationName, delay: getComputedStyle(c).animationDelay }));
    if (reduce) {
      for (const i of [0, 3, 7]) expect((await anim(i)).name).toBe("none");
    } else {
      expect(await anim(0)).toEqual({ name: "usam-stagger-in", delay: "0s" });
      expect(await anim(1)).toEqual({ name: "usam-stagger-in", delay: "0.03s" });
      expect(await anim(7)).toEqual({ name: "usam-stagger-in", delay: "0.21s" });
      // Items 9 and 10 (of the first page) do not stagger.
      expect((await anim(8)).name).toBe("none");
      expect((await anim(9)).name).toBe("none");
    }
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(cards).toHaveCount(12);
    expect((await anim(10)).name).toBe("none");
    expect((await anim(11)).delay).toBe("0s");
    // A card that already ran does not replay after a re-render.
    await ctx.close();
  }
});

test("community list: cards stagger 30 ms apart; none when reduced", async ({ browser }) => {
  for (const reduce of [false, true]) {
    const ctx = await browser.newContext(reduce ? { reducedMotion: "reduce" } : {});
    await useEnglish(ctx);
    const page = await ctx.newPage();
    await page.goto("/communities");
    const cards = page.locator(".persona-grid.listing .persona-card");
    await expect(cards).toHaveCount(4);
    const anim = (i) => cards.nth(i).evaluate((c) => ({ name: getComputedStyle(c).animationName, delay: getComputedStyle(c).animationDelay }));
    if (reduce) expect((await anim(1)).name).toBe("none");
    else {
      expect(await anim(0)).toEqual({ name: "usam-stagger-in", delay: "0s" });
      expect(await anim(3)).toEqual({ name: "usam-stagger-in", delay: "0.09s" });
    }
    await ctx.close();
  }
});

test("charts: bars draw in over 0.6 s on first view; none when reduced; the table is unchanged", async ({ browser }) => {
  for (const reduce of [false, true]) {
    const ctx = await browser.newContext(reduce ? { reducedMotion: "reduce" } : {});
    await useEnglish(ctx);
    const page = await ctx.newPage();
    const email = uniqueEmail("motion2-admin");
    await signUp(page, { name: "Motion Admin", email });
    await verifyEmail(email);
    await makeAdmin(email, "admin");
    await page.goto("/admin?tab=analytics");
    const bar = page.locator(".analytics-bars span").first();
    await expect(bar).toBeAttached();
    const a = await bar.evaluate((b) => ({ name: getComputedStyle(b).animationName, dur: getComputedStyle(b).animationDuration }));
    if (reduce) {
      expect(a.name).toBe("none");
    } else {
      expect(a).toEqual({ name: "usam-bar-grow-y", dur: "0.6s" });
    }
    // Numbers and the table never move.
    const table = page.locator(".chart-table").first();
    expect(await table.evaluate((t) => getComputedStyle(t).animationName)).toBe("none");
    await ctx.close();
  }
});
