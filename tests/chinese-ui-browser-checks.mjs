import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const url = process.env.BLOG_URL || "http://127.0.0.1:4321";
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const oldCopy =
    /Building systems|Explore Notes|Engineering Journal|Cloud Native Digital Garden|TOPIC UNIVERSE|SYSTEMS IN BALANCE|On this page|Search notes|Technology areas|Powered by/;
  const decorativeCopy =
    /记录云原生、可观测性、智能运维与工程实践|值得一读|图 01|以知识为星|一个主题，一方天地|寻找一篇笔记|按时间回看工程实践|所有带有.+标签的文章|输入关键词搜索文章/;
  for (const [width, height] of [
    [375, 812],
    [667, 375],
    [989, 1000],
    [1440, 1000],
  ]) {
    await page.setViewportSize({ width, height });
    for (const route of [
      "/",
      "/tags/",
      "/posts/",
      "/archives/",
      "/about/",
      "/search/",
    ]) {
      await page.goto(`${url}${route}`);
      const heading = await page.locator("main h1").innerText();
      assert.match(heading, /[\u4e00-\u9fff]/);
      const visibleCopy = await page.locator("body").innerText();
      assert.doesNotMatch(visibleCopy, oldCopy);
      assert.doesNotMatch(visibleCopy, decorativeCopy);
      assert.equal(await page.locator("[data-daily-quote]").count(), 1);
      assert.equal(await page.locator("footer [data-daily-quote]").count(), 1);
      if (route === "/") {
        const firstPost = await page
          .locator(".note-row a")
          .first()
          .boundingBox();
        assert.ok(
          firstPost && firstPost.y < height,
          `首页首篇文章在 ${width}×${height} 首屏可见`
        );
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth
        ),
        false,
        `${route} at ${width}px`
      );
    }
  }
  await page.goto(`${url}/about/`);
  assert.equal(
    await page
      .locator('[aria-label="面包屑导航"] [aria-current="page"]')
      .innerText(),
    "关于"
  );
  await page.goto(url);
  const firstPost = page.locator(".note-row").first();
  assert.equal(await firstPost.locator("p").count(), 0);
  const postPath = await firstPost.locator("a").getAttribute("href");
  assert.match(
    await page.locator("time").first().innerText(),
    /^\d{4}年\d{1,2}月\d{1,2}日$/
  );
  await page.goto(`${url}${postPath}`);
  assert.equal(await page.locator(".post-header p").count(), 0);
  assert.doesNotMatch(await page.locator("main").innerText(), /全文完/);
  assert.ok(
    await page.locator('meta[name="description"]').getAttribute("content")
  );

  await page.goto(`${url}/tags/`);
  const tagPath = await page
    .locator("[data-tag-node]")
    .first()
    .getAttribute("href");
  await page.goto(`${url}${tagPath}`);
  assert.match(await page.locator("main h1").innerText(), /^#/);
  assert.equal(await page.locator("main .page-intro p").count(), 0);
  assert.ok((await page.locator(".note-row time").count()) > 0);
} finally {
  await browser.close();
}
