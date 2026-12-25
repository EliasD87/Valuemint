import { describe, expect, it } from "vitest";
import { fillPlaces, planBanner, readArt, SAMPLE, type Rgb } from "@/lib/autoBanner";

type Paint = (x: number, y: number) => readonly [number, number, number, number];
function pixels(paint: Paint): number[] {
  const out: number[] = [];
  for (let y = 0; y < SAMPLE; y++) for (let x = 0; x < SAMPLE; x++) out.push(...paint(x, y));
  return out;
}
const figure = (back: Rgb, alpha = 255): Paint => (x, y) =>
  x >= 12 && x < 36 && y >= 8 ? [200, 20, 20, 255] : [back[0], back[1], back[2], alpha];
const busy: Paint = (x, y) => [(x * 37) % 255, (y * 53) % 255, ((x + y) * 29) % 255, 255];

const onWhite = readArt("w", 1, pixels(figure([254, 254, 254])));
const onCream = readArt("c", 1, pixels(figure([250, 248, 246])));
const onBlack = readArt("b", 1, pixels(figure([4, 4, 4])));
const card = readArt("k", 0.66, pixels(busy));
const wide = readArt("s", 1.5, pixels(busy));

describe("readArt", () => {
  it("finds a figure on a flat colour, cut off at the bottom", () => {
    expect(onWhite.flat).toBe(true);
    expect(onWhite.edge).toEqual([254, 254, 254]);
    expect(onWhite.box).toEqual({ left: 11 / SAMPLE, top: 7 / SAMPLE, right: 37 / SAMPLE, bottom: 1 });
  });
  it("puts up with a little noise in the background", () => {
    const noisy = readArt("n", 1, pixels((x, y) => (x >= 12 && x < 36 && y >= 8 ? [0, 0, 0, 255] : [240 + ((x * y) % 12), 245, 245, 255])));
    expect(noisy.flat).toBe(true);
  });
  it("treats a transparent edge as no colour", () => {
    const cut = readArt("t", 1, pixels(figure([0, 0, 0], 0)));
    expect(cut.flat).toBe(true);
    expect(cut.edge).toBeUndefined();
  });
  it("keeps the whole of a busy or a blank picture", () => {
    expect(card.flat).toBe(false);
    expect(card.box).toEqual({ left: 0, top: 0, right: 1, bottom: 1 });
    expect(readArt("e", 1, pixels(() => [9, 9, 9, 255])).flat).toBe(false);
  });
});

describe("planBanner", () => {
  it("stands figures with the same background together", () => {
    const got = planBanner([onWhite, onCream, onWhite]);
    expect(got?.kind).toBe("canvas");
    expect(got?.kind === "canvas" && got.pieces).toHaveLength(3);
  });
  it("leaves out the odd background, and never mixes two", () => {
    const got = planBanner([onBlack, onWhite, onCream]);
    expect(got?.kind === "canvas" && got.pieces.map((p) => p.src)).toEqual(["w", "c"]);
  });
  it("fills the band with a wide picture, and lines up the rest", () => {
    expect(planBanner([card, wide])).toEqual({ kind: "scene", piece: wide });
    expect(planBanner([card, card])?.kind).toBe("cards");
    expect(planBanner([])).toBeUndefined();
  });
});

describe("fillPlaces", () => {
  it("takes turns, and never drops a picture", () => {
    expect(fillPlaces(["a", "b"], 5)).toEqual(["a", "b", "a", "b", "a"]);
    expect(fillPlaces(["a", "b", "c"], 2)).toEqual(["a", "b", "c"]);
    expect(fillPlaces([], 5)).toEqual([]);
  });
});
