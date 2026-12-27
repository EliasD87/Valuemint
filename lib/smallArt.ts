import { stillUrl } from "@/lib/media";

/**
 * Our own pictures at the size they are shown.
 *
 * The home page filled a 44px thumbnail with a 275 KB animation and a 41px one
 * with a 130 KB picture (measured 2026-12-27). On a slow line those bytes were
 * the wait: they shared the connection with the page somebody had pressed.
 * The copies are made by scripts/make-thumbs.mjs.
 */
const OURS = /^\/(covers|featured|boxes|art\/wickborn\/cover-)/;

/** A still, 96px wide: for thumbnails up to 48px. Art from elsewhere goes through `/api/still`. */
export function thumbUrl(src: string): string {
  return OURS.test(src) ? `/thumbs${src.replace(/\.\w+$/, "")}.webp` : stillUrl(src, 96);
}

const MOVING = new Set(["/hero/wickborn-dealer.webp", "/art/wickborn/cover-1.webp", "/boxes/cybereator.webp"]);

/** The first frame of an animation of ours, or `undefined` for a picture that does not move. */
export function firstFrame(src: string): string | undefined {
  return MOVING.has(src) ? `/stills${src}` : undefined;
}
