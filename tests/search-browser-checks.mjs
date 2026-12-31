// Run against `bun run preview` with PLAYWRIGHT_MODULE pointing to Playwright.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const url = process.env.BLOG_URL || "http://127.0.0.1:4321";
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  const uiRequests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (request.url().includes("/ui-core.")) uiRequests.push(request.url());
  });
  const dialog = page.locator("#search-modal");
  const modalInput = dialog.locator("input");
  const trigger = page.locator("[data-search-trigger]:visible");
  await page.goto(url, { waitUntil: "networkidle" });
  assert.equal(uiRequests.length, 0);
  await page.keyboard.press("Control+k");
  await modalInput.waitFor();
  assert.equal(uiRequests.length, 1);
  assert.ok(await modalInput.evaluate(el => el === document.activeElement));
  await modalInput.fill("Kafka");
  await dialog.locator(".pagefind-ui__result-link").first().waitFor();
  await page.keyboard.press("Control+k");
  assert.equal(await dialog.isVisible(), false);
  await trigger.click();
  assert.equal(await modalInput.count(), 1);
  assert.equal(await modalInput.inputValue(), "Kafka");
  await dialog.locator("[data-search-close]").click();
  assert.ok(await trigger.evaluate(el => el === document.activeElement));

  await page.locator('header a[href="/posts"]').first().click();
  const postsInput = page.locator("#posts-pagefind input");
  await postsInput.waitFor();
  await page.keyboard.press("Control+k");
  assert.equal(await dialog.isVisible(), false);
  assert.ok(await postsInput.evaluate(el => el === document.activeElement));
  const list = page.locator("[data-default-posts-container]");
  await postsInput.fill("Envoy");
  assert.equal(await list.isVisible(), false);
  await page
    .locator("#posts-pagefind .pagefind-ui__result-link")
    .first()
    .waitFor();
  await page.locator("#posts-pagefind .pagefind-ui__search-clear").click();
  assert.equal(await list.isVisible(), true);
  await postsInput.fill("Redis");
  await postsInput.press("Escape");
  assert.equal(await list.isVisible(), true);
  await trigger.click();
  await modalInput.waitFor();
  assert.equal(await postsInput.count(), 1);
  assert.equal(await modalInput.count(), 1);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  await page.goto(`${url}/search/?q=Kafka`);
  const search = page.locator("#pagefind-search");
  await search.locator(".pagefind-ui__result-link").first().waitFor();
  assert.equal(await search.locator("input").inputValue(), "Kafka");
  await search.locator("input").fill("Redis");
  await page.waitForURL(current => current.searchParams.get("q") === "Redis");
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("backUrl")),
    "/search/?q=Redis"
  );
  await search.locator(".pagefind-ui__search-clear").click();
  await page.waitForURL(`${url}/search/`);
  await page.locator('header a[href="/"]').first().click();
  await page.waitForSelector("[data-hero-scene]");
  await page.waitForFunction(
    () => !document.documentElement.hasAttribute("data-astro-transition")
  );
  await page.locator('header a[href="/search"]:visible').click();
  await search.locator("input").waitFor();
  assert.equal(await search.locator("input").count(), 1);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
