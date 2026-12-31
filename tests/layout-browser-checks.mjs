import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const url = process.env.BLOG_URL || "http://127.0.0.1:4321";
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const menu = page.locator("#mobile-menu");
  const button = page.locator("#menu-btn");
  const header = page.locator("#main-header");
  async function checkLayout() {
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute("data-astro-transition")
    );
    for (const selector of [
      '#skip-to-content[href="#main-content"]',
      "#main-header",
      "main#main-content",
      "footer",
      "#search-modal",
    ]) {
      assert.equal(await page.locator(selector).count(), 1, selector);
    }
  }
  async function checkMenu(open) {
    assert.equal(await button.getAttribute("aria-expanded"), String(open));
    assert.equal(
      await button.getAttribute("aria-label"),
      open ? "关闭菜单" : "打开菜单"
    );
    assert.equal(await menu.getAttribute("aria-hidden"), String(!open));
    assert.equal(await menu.locator(".mobile-menu-panel").isVisible(), open);
  }

  await page.goto(url);
  await checkLayout();
  for (const width of [1440, 640, 639, 375]) {
    await page.setViewportSize({ width, height: 812 });
    assert.equal(await button.isVisible(), width < 640);
    assert.equal(await header.locator("#theme-btn").isVisible(), width >= 640);
  }
  await button.click();
  await checkMenu(true);
  await menu.locator("#theme-btn-mobile").click();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.keyboard.press("Escape");
  await checkMenu(false);
  assert.ok(await button.evaluate(el => el === document.activeElement));
  await button.click();
  await menu.locator(".mobile-menu-backdrop").click();
  await checkMenu(false);

  for (const path of ["/posts", "/tags"]) {
    await button.click();
    await checkMenu(true);
    await menu.locator(`a[href="${path}"]`).click();
    await page.waitForURL(
      current => current.pathname.replace(/\/$/, "") === path
    );
    await checkLayout();
    await checkMenu(false);
    for (const nav of [menu, page.locator("#nav-menu")]) {
      assert.equal(
        await nav.locator('[aria-current="page"]').getAttribute("href"),
        path
      );
    }
  }
  await page.setViewportSize({ width: 1440, height: 812 });
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await header.locator("#theme-btn").click();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  const tag = page.locator("[data-tag-node]").first();
  const href = await tag.getAttribute("href");
  await tag.click();
  await page.locator("main .note-row").first().waitFor();
  await checkLayout();
  await page.locator("main .note-row a").first().click();
  const back = page.locator("#back-button");
  await back.waitFor();
  await checkLayout();
  assert.equal(await back.getAttribute("href"), href);
  await page.evaluate(() => window.scrollTo(0, 150));
  await page.waitForSelector("#main-header.header-scrolled");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForSelector("#main-header:not(.header-scrolled)");
  await back.click();
  await page.waitForURL(new URL(href, url).href);
  await checkLayout();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
