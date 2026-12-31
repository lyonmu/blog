# Lyonmu 博客

基于 [Astro](https://github.com/withastro/astro) 的博客。

**🌐 在线地址:** [blog.muqingcloud.space](https://blog.muqingcloud.space/)

## Cloudflare Pages

- 使用 Node.js 22.12+ 和 Bun，安装依赖时保留 devDependencies。
- 构建命令：`bun run build`，输出目录：`dist`。不要只执行 `astro build`，否则不会生成 Pagefind 索引。
- 站点是纯静态输出，不需要 Cloudflare 适配器、Functions 或 Workers。分享图使用 Sharp 和本地中文字体在构建时生成，字体不下发到浏览器。
- `public/_headers` 仅对 `/_astro/*` 的带哈希资源设置长期缓存。HTML、分享图和 `/pagefind/` 使用 Pages 默认缓存策略，以便发布后及时更新。
- 定时文章在构建时判断是否发布；到达发布时间后需要重新构建。

本地验证：`bun install --frozen-lockfile`、`bun run build`、`bun run preview`。

---

> **注意：** 本项目主要用作个人博客。如有需要使用，请删除所有现有文章并自由编辑配置。

---
