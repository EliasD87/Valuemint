import "server-only";
import sharp from "sharp";

/**
 * `sharp` with its SVG loader switched off, for the whole process.
 *
 * Import this, never `sharp` directly. Every image the server decodes came from
 * a stranger, and SVG is parsed by librsvg, whose flaw (GHSA-wq5f-xc86-pv6w)
 * could turn a crafted file into code running beside the site's keys. sharp
 * 0.35.5 fixes that one; this makes the next one unreachable. Nothing here
 * needs SVG: uploads refuse it and thumbnails leave it to the browser.
 */
sharp.block({ operation: ["VipsForeignLoadSvg"] });

export { sharp };
export type { Metadata, Sharp } from "sharp";
