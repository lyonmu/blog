import type { APIRoute } from "astro";
import { SITE } from "@/config";
import { generateOgImage } from "@/utils/generateOgImage";
import { getPath, getPublishedPosts } from "@/utils/posts";

export async function getStaticPaths() {
  if (!SITE.dynamicOgImage) return [];

  const posts = await getPublishedPosts();
  return posts
    .filter(post => !post.data.ogImage)
    .map(({ id, filePath, data }) => ({
      params: { slug: getPath(id, filePath, false) },
      props: { title: data.title, author: data.author },
    }));
}

export const GET: APIRoute<{ title: string; author: string }> = ({ props }) =>
  generateOgImage(props.title, `作者：${props.author}`);
