import { getCollection } from "astro:content";
import { SITE } from "@/config";
import { BLOG_PATH } from "@/content.config";
import { slugifyStr } from "./slugify";

export function getPublishedPosts() {
  return getCollection(
    "blog",
    ({ data }) =>
      !data.draft &&
      (import.meta.env.DEV ||
        Date.now() > data.pubDatetime.getTime() - SITE.scheduledPostMargin)
  );
}

export async function getSortedPosts() {
  const posts = await getPublishedPosts();
  return posts.sort(
    (a, b) =>
      (b.data.modDatetime ?? b.data.pubDatetime).getTime() -
      (a.data.modDatetime ?? a.data.pubDatetime).getTime()
  );
}

// Archives follow the original publication date, even after an article is edited.
export async function getPostArchive() {
  const posts = await getPublishedPosts();
  posts.sort(
    (a, b) => b.data.pubDatetime.getTime() - a.data.pubDatetime.getTime()
  );
  const years = Map.groupBy(posts, post => post.data.pubDatetime.getFullYear());
  return Array.from(years, ([year, entries]) => ({
    year,
    count: entries.length,
    months: Array.from(
      Map.groupBy(entries, post => post.data.pubDatetime.getMonth())
    ),
  }));
}

// Keep public subdirectories, but omit organization-only folders prefixed with _.
export function getPath(
  id: string,
  filePath: string | undefined,
  includeBase = true
) {
  const directories = (filePath ?? "")
    .replace(BLOG_PATH, "")
    .split("/")
    .slice(0, -1)
    .filter(segment => segment && !segment.startsWith("_"))
    .map(slugifyStr);
  const slug = id.split("/").at(-1);
  return [includeBase ? "/posts" : "", ...directories, slug].join("/");
}
