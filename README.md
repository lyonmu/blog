# Lyonmu 博客

基于 [Astro](https://github.com/withastro/astro) 的博客。

**🌐 在线地址:** [blog.muqingcloud.space](https://blog.muqingcloud.space/)

## 目录与维护入口

| 需要修改                     | 位置                                                                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 文章、内容字段               | `src/data/blog/*.md`、`src/content.config.ts`。文章文件名和子目录会影响 URL，发布后请保持稳定。                                   |
| 站点信息、功能开关、社交链接 | `src/config.ts`、`src/constants.ts`                                                                                               |
| 页面和静态端点               | `src/pages/`，包括文章、标签分页、RSS、robots.txt 和分享图路由                                                                    |
| 全站外框、文章和关于页布局   | `src/layouts/`。`BaseLayout.astro` 统一加载页头、页脚、搜索弹窗和主题；页面负责自己的 `main#main-content`。                       |
| 导航和界面组件               | `src/components/layout/` 存放全站部件，`common/` 存放通用组件，`blog/` 存放文章组件。桌面和移动导航共用 `Header.astro` 中的链接。 |
| 浏览器交互                   | `src/scripts/`。星图只在点击后从 `tags/universe.ts` 加载，Mermaid 只在文章图表接近视口时加载。                                    |
| 构建期内容处理               | `src/utils/posts.ts` 负责发布筛选、排序、归档和路径；`tags.ts` 负责标签分组；`generateOgImage.ts` 生成分享图。                    |
| 样式、字体、图标             | `src/styles/` 和 `src/assets/`，无需构建处理的文件放在 `public/`                                                                  |

文章列表按最近更新排序，归档始终按原始发布时间分组。要调整发布规则，请修改 `getPublishedPosts()`，让页面、RSS 和分享图沿用同一规则。

## Cloudflare Pages

- 使用 Node.js 22.12+ 和 Bun，安装依赖时保留 devDependencies。
- 构建命令：`bun run build`，输出目录：`dist`。不要只执行 `astro build`，否则不会生成 Pagefind 索引。
- 站点是纯静态输出，不需要 Cloudflare 适配器、Functions 或 Workers。分享图使用 Sharp 和本地中文字体在构建时生成，字体不下发到浏览器。
- `public/_headers` 仅对 `/_astro/*` 的带哈希资源设置长期缓存。HTML、分享图和 `/pagefind/` 使用 Pages 默认缓存策略，以便发布后及时更新。
- 定时文章在构建时判断是否发布；到达发布时间后需要重新构建。

## 本地开发与验证

安装依赖后用 `bun run dev` 开发。搜索依赖构建生成的索引，验证搜索和脚本按需加载时请使用生产预览。

```bash
bun install --frozen-lockfile
bun run build
bun run lint
bun run format:check
bun run prettier --ignore-path /dev/null --check tests/*.mjs
bun run preview --host 127.0.0.1 --port 4321
```

保持预览运行，在另一个终端执行 `tests/` 下的回归检查。浏览器测试需要 Chrome 和 Playwright；如果当前项目无法直接导入 `playwright`，请将 `PLAYWRIGHT_MODULE` 设为本机已有的 `playwright/index.mjs` 绝对路径。测试工具不参与 Pages 构建。

```bash
BLOG_URL=http://127.0.0.1:4321 node --test --test-concurrency=1 tests/*checks.mjs
```

---

> **注意：** 本项目主要用作个人博客。如有需要使用，请删除所有现有文章并自由编辑配置。

---
