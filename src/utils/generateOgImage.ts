import { fontFamily, fontPath } from "@chanmeng666/archlang-font-cjk";
import sharp from "sharp";
import { SITE } from "@/config";

const background = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#0f172a"/>
    <g fill="none" stroke="#1c3346" stroke-width="2">
      <circle cx="1100" cy="80" r="185"/>
      <circle cx="1100" cy="80" r="295"/>
      <circle cx="1100" cy="80" r="405"/>
    </g>
    <circle cx="805" cy="80" r="8" fill="#79b8c8"/>
    <path d="M80 472h80" stroke="#79b8c8" stroke-width="6"/>
  </svg>
`);

async function textLayer(
  value: string,
  font: string,
  color: string,
  centerY: number,
  height: number
) {
  // Sharp interprets text as Pango markup, including article titles.
  const text = value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${color}">${text}</span>`,
      font: `${fontFamily} ${font}`,
      fontfile: fontPath,
      rgba: true,
      width: 1040,
      wrap: "word-char",
    },
  })
    .resize({ width: 1040, height, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { input: data, left: 80, top: Math.round(centerY - info.height / 2) };
}

export async function generateOgImage(title: string, subtitle: string) {
  const layers = await Promise.all([
    textLayer(new URL(SITE.website).hostname, "28", "#79b8c8", 80, 52),
    textLayer(title, "Bold 72", "#f8fafc", 290, 300),
    textLayer(subtitle, "30", "#cbd5e1", 542, 96),
  ]);
  const png = await sharp(background).composite(layers).png().toBuffer();
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
}
