import { getCollection } from "astro:content";
import postFilter from "./postFilter";

export default async function getSortedPosts() {
  const posts = await getCollection("blog", postFilter);
  return posts.sort(
    (a, b) =>
      (b.data.modDatetime ?? b.data.pubDatetime).getTime() -
      (a.data.modDatetime ?? a.data.pubDatetime).getTime()
  );
}
