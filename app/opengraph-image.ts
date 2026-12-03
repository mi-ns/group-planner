import { join } from "node:path";
import sharp from "sharp";

// The original login illustration is reused without changing its proportions.
// The heading is a transparent PNG of the original Korean headline, avoiding
// reliance on Korean system fonts in Vercel's build environment.
export const alt = "함께 계획하고, 각자의 활동을 기록해요. 동물 친구들과 달력 일러스트";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const runtime = "nodejs";

const heading = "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";
const background = "#fdfdfb";

export default async function OpenGraphImage() {
  const text = await sharp(Buffer.from(heading, "base64"))
    .resize({ width: 510 }).png().toBuffer({ resolveWithObject: true });
  const illustration = await sharp(join(process.cwd(), "public", "login-illustration.webp"))
    .resize(600, 600, { fit: "contain", background })
    .flatten({ background }).png().toBuffer();
  const png = await sharp({ create: { ...size, channels: 3, background } })
    .composite([
      { input: text.data, left: 50, top: Math.floor((size.height - text.info.height) / 2) },
      { input: illustration, left: 590, top: 15 },
    ])
    .png().toBuffer();
  return new Response(Uint8Array.from(png), { headers: { "Content-Type": contentType } });
}
