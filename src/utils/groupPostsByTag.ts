import type { CollectionEntry } from "astro:content";
import { slugifyStr } from "./slugify";

type TagGroup = {
  tag: string;
  tagName: string;
  posts: CollectionEntry<"blog">[];
};

// Keep the input order within each tag and count each post only once per slug.
export default function groupPostsByTag(posts: CollectionEntry<"blog">[]) {
  const groups = new Map<string, TagGroup>();
  for (const post of posts) {
    const seen = new Set<string>();
    for (const tagName of post.data.tags) {
      const tag = slugifyStr(tagName);
      if (seen.has(tag)) continue;
      seen.add(tag);
      const group = groups.get(tag);
      if (group) group.posts.push(post);
      else groups.set(tag, { tag, tagName, posts: [post] });
    }
  }
  return [...groups.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}
