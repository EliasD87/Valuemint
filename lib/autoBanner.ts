/**
 * How to build a collection's header out of its own artwork.
 *
 * Three kinds of picture turned up in the collections people have made here,
 * and each wants a different header (owner, 2026-12-25):
 *
 *   canvas  a figure on one flat colour: the band becomes that colour and the
 *           figures stand on it together, as if drawn as one picture
 *   scene   something wide: it fills the band by itself
 *   cards   anything else: the pieces in a row, over their own colours
 *
 * Decided from the picture's shape and its edge pixels. Pure, so it is tested
 * without a browser; components/AutoBanner.tsx does the loading.
 */

/** Pictures are read at this many pixels a side. Enough to find an edge. */
export const SAMPLE = 48;

export type Rgb = readonly [number, number, number];

export interface ArtRead {
  src: string;
  /** Width over height. */
  ratio: number;
  /** The colour around the figure. `undefined` where the edge is transparent. */
  edge: Rgb | undefined;
  /** Whether the edge is one colour. */
  flat: boolean;
  /** Where the figure is, as fractions of the picture. The whole of it where it is not flat. */
  box: { left: number; top: number; right: number; bottom: number };
}

export type Banner =
  | { kind: "canvas"; edge: Rgb | undefined; pieces: ArtRead[] }
  | { kind: "scene"; piece: ArtRead }
  | { kind: "cards"; pieces: ArtRead[] };

const WHOLE = { left: 0, top: 0, right: 1, bottom: 1 } as const;

/** Furthest apart on any one channel. */
const apart = (a: Rgb, b: Rgb) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** JPEG noise and a soft vignette stay inside this; a drawn background does not. */
const SAME = 26;

/** Reads one picture, given as `SAMPLE` × `SAMPLE` RGBA pixels. */
export function readArt(src: string, ratio: number, px: ArrayLike<number>): ArtRead {
  const at = (x: number, y: number) => {
    const i = (y * SAMPLE + x) * 4;
    return { rgb: [px[i]!, px[i + 1]!, px[i + 2]!] as Rgb, clear: px[i + 3]! < 40 };
  };

  /* Top and both sides. Not the bottom: a figure drawn to the waist ends there. */
  const rim: ReturnType<typeof at>[] = [];
  for (let i = 0; i < SAMPLE; i++) for (const d of [0, 1]) rim.push(at(i, d), at(d, i), at(SAMPLE - 1 - d, i));

  const clear = rim.filter((p) => p.clear).length > rim.length * 0.8;
  const edge: Rgb = [0, 1, 2].map((c) => median(rim.map((p) => p.rgb[c]!))) as unknown as Rgb;
  const isBack = (p: ReturnType<typeof at>) => (clear ? p.clear : apart(p.rgb, edge) <= SAME);
  if (rim.filter(isBack).length < rim.length * 0.92) return { src, ratio, edge, flat: false, box: WHOLE };

  let left = SAMPLE, top = SAMPLE, right = 0, bottom = 0;
  for (let y = 0; y < SAMPLE; y++) {
    for (let x = 0; x < SAMPLE; x++) {
      if (isBack(at(x, y))) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  /* A blank picture has no figure to stand anywhere. */
  if (right <= left || bottom <= top) return { src, ratio, edge, flat: false, box: WHOLE };

  /* A sample's width of room, so a thin line at the figure's edge is not cut. */
  const box = {
    left: Math.max(0, left - 1) / SAMPLE,
    top: Math.max(0, top - 1) / SAMPLE,
    right: Math.min(SAMPLE, right + 1) / SAMPLE,
    bottom: Math.min(SAMPLE, bottom + 1) / SAMPLE,
  };
  return { src, ratio, edge: clear ? undefined : edge, flat: true, box };
}

/** Which header these pictures make, or `undefined` for none at all. */
export function planBanner(arts: readonly ArtRead[]): Banner | undefined {
  const first = arts[0];
  if (first === undefined) return undefined;

  /* The figures that can share one background: the most common edge wins. */
  const shares = (a: ArtRead, b: ArtRead) =>
    a.flat && b.flat && (a.edge === undefined || b.edge === undefined ? a.edge === b.edge : apart(a.edge, b.edge) <= 14);
  const together = arts
    .map((a) => arts.filter((b) => shares(a, b)))
    .reduce((best, group) => (group.length > best.length ? group : best), []);
  if (together.length > 0 && together.length * 2 >= arts.length) {
    return { kind: "canvas", edge: together[0]!.edge, pieces: together };
  }

  const wide = arts.find((a) => a.ratio >= 1.4);
  if (wide !== undefined) return { kind: "scene", piece: wide };

  return { kind: "cards", pieces: [...arts] };
}

/** `count` places filled from a few pictures, taking turns. */
export function fillPlaces<T>(items: readonly T[], count: number): T[] {
  if (items.length === 0) return [];
  return Array.from({ length: Math.max(count, items.length) }, (_, i) => items[i % items.length]!);
}
