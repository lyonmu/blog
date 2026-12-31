import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { SITE } from "@/config";
import { generateOgImage } from "@/utils/generateOgImages";
import { getPath } from "@/utils/getPath";
import postFilter from "@/utils/postFilter";

export async function getStaticPaths() {
  if (!SITE.dynamicOgImage) return [];

  const posts = await getCollection(
    "blog",
    post => postFilter(post) && !post.data.ogImage
  );
  return posts.map(({ id, filePath, data }) => ({
    params: { slug: getPath(id, filePath, false) },
    props: { title: data.title, author: data.author },
  }));
}

export const GET: APIRoute<{ title: string; author: string }> = ({ props }) =>
  generateOgImage(props.title, `作者：${props.author}`);
