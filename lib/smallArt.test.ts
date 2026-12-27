import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { avatarFor, COLLECTION_COVERS } from "@/config/covers";
import { FEATURED } from "@/config/featured";
import { BAND_ART, CASCADE, WALLET_ART } from "@/config/exploreStory";
import { firstFrame, thumbUrl } from "@/lib/smallArt";

const shown = [
  ...Object.keys(COLLECTION_COVERS).map((address) => avatarFor(address)),
  ...FEATURED.map((f) => f.image),
  ...CASCADE.map((c) => c.image),
  ...WALLET_ART,
  ...BAND_ART,
].filter((src): src is string => src !== undefined && src.startsWith("/"));

describe("small copies of our own pictures", () => {
  /* Missing? Run `node scripts/make-thumbs.mjs`. */
  it("has a thumbnail file for every picture the home page shows small", () => {
    expect(shown.length).toBeGreaterThan(10);
    expect(shown.map(thumbUrl).filter((t) => !existsSync(`public${t}`))).toEqual([]);
  });

  it("has a first frame for every animation it holds back", () => {
    const frames = ["/hero/wickborn-dealer.webp", "/art/wickborn/cover-1.webp", "/boxes/cybereator.webp"].map(firstFrame);
    expect(frames.filter((f) => f === undefined || !existsSync(`public${f}`))).toEqual([]);
    expect(firstFrame("/covers/5fadc592-1.webp")).toBeUndefined();
  });

  it("leaves other people's art to the image route", () => {
    expect(thumbUrl("https://example.com/a.png")).not.toMatch(/^\/thumbs/);
  });
});
