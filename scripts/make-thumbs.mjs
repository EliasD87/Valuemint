/**
 * Small copies of our own pictures, for the slots that show them small.
 *
 *   node scripts/make-thumbs.mjs
 *
 * - `public/thumbs/…`: 96px stills of every cover, featured piece and box, for
 *   thumbnails about 44px wide (lib/smallArt.ts, `thumbUrl`).
 * - `public/stills/…`: the first frame of each animation the home page shows,
 *   which holds its place until the animation is wanted (components/LateMotion.tsx).
 *
 * Run it after adding a picture; lib/smallArt.test.ts fails until it has been.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const files = (dir) =>
  fs.readdirSync(path.join("public", dir), { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile() && /\.(webp|png|jpe?g|gif)$/i.test(f.name))
    .map((f) => path.join(f.parentPath, f.name).replaceAll("\\", "/").replace(/^public/, ""));

const save = async (src, into, width, quality) => {
  const out = `public/${into}${src.replace(/\.\w+$/, "")}.webp`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await sharp(`public${src}`, { pages: 1 }).resize({ width, withoutEnlargement: true }).webp({ quality, effort: 6 }).toFile(out);
  return fs.statSync(out).size;
};

const small = [...files("covers"), ...files("featured"), ...files("boxes"), ...files("art/wickborn").filter((f) => f.includes("/cover-"))];
let bytes = 0;
for (const src of small) bytes += await save(src, "thumbs", 96, 80);
console.log(`thumbs: ${small.length} files, ${Math.round(bytes / 1024)} KB`);

for (const src of ["/hero/wickborn-dealer.webp", "/art/wickborn/cover-1.webp", "/boxes/cybereator.webp"])
  console.log(`still ${src}: ${Math.round((await save(src, "stills", 456, 84)) / 1024)} KB`);
