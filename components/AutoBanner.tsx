"use client";

import type { CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { fillPlaces, planBanner, readArt, SAMPLE, type ArtRead, type Banner } from "@/lib/autoBanner";
import { stillUrl } from "@/lib/media";
import "./AutoBanner.css";

/** Pictures a header is made from. More would be a download nobody can see. */
const MOST = 6;

/** Longer than a first resize of a heavy original; past it the header goes on without that one. */
const PATIENCE_MS = 25_000;

/** One picture, loaded and read. `undefined` where it will not load. */
function load(src: string): Promise<ArtRead | undefined> {
  return new Promise((resolve) => {
    const img = new Image();
    const stop = setTimeout(() => resolve(undefined), PATIENCE_MS);
    const done = (read: ArtRead | undefined) => {
      clearTimeout(stop);
      resolve(read);
    };
    img.onerror = () => done(undefined);
    img.onload = () => {
      const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = SAMPLE;
        canvas.height = SAMPLE;
        const pen = canvas.getContext("2d", { willReadFrequently: true })!;
        pen.drawImage(img, 0, 0, SAMPLE, SAMPLE);
        done(readArt(src, ratio, pen.getImageData(0, 0, SAMPLE, SAMPLE).data));
      } catch {
        /* Another site's picture: it can be shown, but its pixels cannot be read. */
        done({ src, ratio, edge: undefined, flat: false, box: { left: 0, top: 0, right: 1, bottom: 1 } });
      }
    };
    img.src = src;
  });
}

/**
 * A header made from a collection's own artwork, for one with no composed
 * banner in config/heroes.ts. See lib/autoBanner.ts for the three kinds.
 *
 * Drawn over the soft colours the band already shows, and only once it is
 * ready, so nothing jumps. The pictures are our own resized copies, which the
 * CDN keeps for a year.
 */
export function AutoBanner({ art }: { art: readonly string[] }) {
  const sources = art.slice(0, MOST).map((src) => stillUrl(src, 512));

  const { data: banner } = useQuery({
    queryKey: ["auto-banner", sources],
    enabled: sources.length > 0,
    staleTime: Infinity,
    retry: 1,
    queryFn: async (): Promise<Banner> => {
      const arts = (await Promise.all(sources.map(load))).filter((a) => a !== undefined);
      const plan = planBanner(arts);
      if (plan === undefined) throw new Error("no artwork loaded");
      return plan;
    },
  });
  if (banner === undefined) return null;

  if (banner.kind === "scene") {
    /* The one picture drawn large, so it is asked for larger. */
    const full = art[sources.indexOf(banner.piece.src)] ?? banner.piece.src;
    return (
      <div className="ab" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- already sized by /api/still */}
        <img className="ab-scene" src={stillUrl(full, 1280)} alt="" decoding="sync" />
      </div>
    );
  }

  if (banner.kind === "canvas") {
    const style = banner.edge === undefined ? {} : { background: `rgb(${banner.edge.join(" ")})` };
    return (
      <div className="ab ab-canvas" style={style} aria-hidden="true">
        {fillPlaces(banner.pieces, banner.pieces.length < 3 ? 5 : 0).map((p, i) => (
          <Figure key={i} art={p} />
        ))}
      </div>
    );
  }

  return (
    <div className="ab ab-cards" aria-hidden="true">
      {fillPlaces(banner.pieces, 9).map((p, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- already sized by /api/still
        <img key={i} src={p.src} alt="" decoding="sync" style={{ aspectRatio: p.ratio }} />
      ))}
    </div>
  );
}

/** One figure, cropped to itself so the gaps between figures are the ones asked for. */
function Figure({ art }: { art: ArtRead }) {
  const { left, top, right, bottom } = art.box;
  const w = right - left;
  const h = bottom - top;
  return (
    <span
      className="ab-figure"
      /* Drawn to the waist: it stands on the floor of the band, not in mid-air. */
      data-cut={bottom >= 1 ? "" : undefined}
      style={{ aspectRatio: (w * art.ratio) / h } as CSSProperties}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- already sized by /api/still */}
      <img
        src={art.src}
        alt=""
        decoding="sync"
        style={{ width: `${100 / w}%`, height: `${100 / h}%`, left: `${(-left / w) * 100}%`, top: `${(-top / h) * 100}%` }}
      />
    </span>
  );
}
