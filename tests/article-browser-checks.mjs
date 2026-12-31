// Run against `bun run preview` with PLAYWRIGHT_MODULE pointing to Playwright.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const url = process.env.BLOG_URL || "http://127.0.0.1:4321";
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const cdp = await page.context().newCDPSession(page);
  async function scrollListeners() {
    const { result } = await cdp.send("Runtime.evaluate", {
      expression: "getEventListeners(document).scroll?.length ?? 0",
      includeCommandLineAPI: true,
    });
    return result.value;
  }
  await page.goto(`${url}/archives/`);
  const initialListeners = await scrollListeners();
  const article = page.locator('a[href="/posts/suricata-eve-kafka-output"]');
  for (let visit = 0; visit < 2; visit++) {
    await article.click();
    await page.waitForSelector("#article .copy-code");
    const diagrams = page.locator("#article .mermaid");
    assert.equal(await diagrams.count(), 2);
    assert.equal(await diagrams.locator("svg").count(), 0);
    await diagrams.first().scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () => document.querySelectorAll("#article .mermaid svg").length === 2
    );
    await page.locator('[data-button="back-to-top"]').click();
    await page.waitForFunction(() => window.scrollY === 0);
    await page.goBack();
    await article.waitFor();
    assert.equal(await scrollListeners(), initialListeners);
  }
} finally {
  await browser.close();
}
