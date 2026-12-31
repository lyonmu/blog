import type { APIRoute } from "astro";
import { SITE } from "@/config";
import { generateOgImage } from "@/utils/generateOgImage";

export const GET: APIRoute = () => generateOgImage(SITE.title, SITE.desc);
