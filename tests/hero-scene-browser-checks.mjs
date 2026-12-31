// Run against `bun run preview` with PLAYWRIGHT_MODULE pointing to Playwright.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const url = process.env.BLOG_URL || "http://127.0.0.1:4321";
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const scripts = [];
  page.on("request", request => {
    if (request.resourceType() === "script") scripts.push(request.url());
  });
  const svg = page.locator("[data-hero-scene] svg");
  const animations = () =>
    svg.evaluate(element => element.getAnimations({ subtree: true }).length);
  for (const width of [375, 989, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(url);
    assert.ok(await svg.isVisible());
    assert.ok((await animations()) > 0);
    assert.equal(await page.locator("canvas").count(), 0);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth
      ),
      false
    );
  }
  const color = () => svg.evaluate(element => getComputedStyle(element).color);
  const light = await color();
  await page.locator("#theme-btn").click();
  assert.notEqual(await color(), light);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await animations(), 0);
  assert.ok(await svg.isVisible());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  assert.ok((await animations()) > 0);
  await page.locator('header a[href="/posts"]').first().click();
  await page.waitForSelector("[data-default-posts-container]");
  await page.waitForFunction(
    () => !document.documentElement.hasAttribute("data-astro-transition")
  );
  await page.goBack();
  await svg.waitFor();
  assert.equal(await svg.count(), 1);
  assert.doesNotMatch(
    scripts.join("\n"),
    /three\.module|\/universe\.|heroScene/i
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
