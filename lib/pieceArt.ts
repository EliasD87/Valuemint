import { bundledArtworkFor, cachedArtwork, thumbnailFor } from "@/config/covers";
import { stillUrl } from "@/lib/media";

/** A small picture of one piece, from the fastest place that has it. `undefined` where there is none. */
export function pieceArt(image: string | undefined, size: 128 | 192 | 256 = 128): string | undefined {
  if (image === undefined || image === "") return undefined;
  const src = bundledArtworkFor(image) ?? cachedArtwork(thumbnailFor(image) ?? image);
  return src === undefined ? undefined : stillUrl(src, size);
}
