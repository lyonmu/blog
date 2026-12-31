import type { CollectionEntry } from "astro:content";
import { SITE } from "@/config";

const postFilter = ({ data }: CollectionEntry<"blog">) =>
  !data.draft &&
  (import.meta.env.DEV ||
    Date.now() > data.pubDatetime.getTime() - SITE.scheduledPostMargin);

export default postFilter;
