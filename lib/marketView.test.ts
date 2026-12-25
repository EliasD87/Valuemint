import { describe, expect, it } from "vitest";
import {
  collectionsOnSale, EVERYTHING, fromSearch, hiddenFilters, mainTrait, matcher, mixTop, otherTraits, toSearch, traitValues, typedWei,
  type MarketQuery, type OnSale,
} from "./marketView";

const SOSO = 10n ** 18n;
const CYB = "0xcd30d4bcaa99e556b70a2c4bdfc4050d26e48d30";
const piece = (id: number, price: number, traits: Record<string, string>, tier?: string, collection = CYB) => ({
  collection,
  collectionName: collection === CYB ? "Cybereator" : "Other",
  id: BigInt(id),
  tier,
  metadata: { attributes: Object.entries(traits).map(([trait_type, value]) => ({ trait_type, value })) },
  listing: { price: BigInt(price) * SOSO },
});
const cyb = [
  piece(1, 50, { Rarity: "Rare", Race: "Male", Name: "a" }, "Rare"),
  piece(2, 20, { Rarity: "Common", Race: "Female", Name: "b" }, "Common"),
  piece(3, 30, { Rarity: "Common", Race: "Male", Name: "c" }, "Common"),
  piece(4, 10, { Status: "Unopened" }),
];
const ids = (rows: readonly OnSale[], q: Partial<MarketQuery>, opened?: (id: bigint) => boolean) =>
  rows.filter((t) => matcher({ ...EVERYTHING, ...q }, mainTrait(rows), opened)(t)).map((t) => Number(t.id));

describe("typedWei", () => {
  it("reads amounts, with either decimal mark", () => {
    expect(typedWei("20")).toBe(20n * SOSO);
    expect(typedWei("0,5")).toBe(SOSO / 2n);
    expect(typedWei(".5")).toBe(SOSO / 2n);
    expect(typedWei("0")).toBe(0n);
  });
  it("is no limit for anything else", () => {
    for (const s of ["", " ", ".", "abc", "-1", "1e9", "1.2.3"]) expect(typedWei(s)).toBeUndefined();
  });
});

describe("collectionsOnSale", () => {
  it("puts pinned first, then the most listed", () => {
    const rows = [
      piece(1, 1, {}, undefined, "0xAA"), piece(2, 1, {}, undefined, "0xbb"),
      piece(3, 1, {}, undefined, "0xbb"), piece(4, 1, {}, undefined, "0xcc"),
    ];
    const got = collectionsOnSale(rows, (a) => (a === "0xcc" ? 0 : 1));
    expect(got.map((c) => [c.address, c.count])).toEqual([["0xcc", 1], ["0xbb", 2], ["0xaa", 1]]);
  });
});

describe("traits", () => {
  it("leads with rarity, lowest first", () => {
    expect(mainTrait(cyb)).toEqual({ type: "", values: [{ value: "Common", count: 2 }, { value: "Rare", count: 1 }] });
  });
  it("offers the others, without the rarity again or a value nobody shares", () => {
    expect(otherTraits(cyb, mainTrait(cyb))).toEqual(["Race"]);
  });
  it("uses the first trait that groups pieces where there is no rarity", () => {
    const rows = [piece(1, 1, { Depth: "Halo", Serial: "1" }), piece(2, 1, { Depth: "Halo", Serial: "2" }), piece(3, 1, { Depth: "Hellion", Serial: "3" })];
    expect(mainTrait(rows)?.type).toBe("Depth");
    expect(otherTraits(rows, mainTrait(rows))).toEqual([]);
  });
});

describe("matcher", () => {
  it("narrows by group, trait and price together", () => {
    expect(ids(cyb, { collection: CYB })).toEqual([1, 2, 3, 4]);
    expect(ids(cyb, { group: "v:Common" })).toEqual([2, 3]);
    expect(ids(cyb, { group: "v:Common", traits: { Race: "Male" } })).toEqual([3]);
    expect(ids(cyb, { min: "20", max: "30" })).toEqual([2, 3]);
  });
  it("splits opened from sealed, and shows both until that is known", () => {
    const opened = (id: bigint) => id !== 4n;
    expect(ids(cyb, { group: "s:opened" }, opened)).toEqual([1, 2, 3]);
    expect(ids(cyb, { group: "s:sealed" }, opened)).toEqual([4]);
    expect(ids(cyb, { group: "s:sealed" })).toEqual([1, 2, 3, 4]);
  });
  it("counts a trait's values under the other filters, keeping the chosen one", () => {
    const q = { ...EVERYTHING, group: "v:Common", traits: { Race: "Robot" } };
    expect(traitValues(cyb, "Race", matcher(q, mainTrait(cyb), undefined), "Robot")).toEqual([
      { value: "Female", count: 1 }, { value: "Male", count: 1 }, { value: "Robot", count: 0 },
    ]);
  });
});

describe("mixTop", () => {
  const BOX = "0xb0";
  const rarities = ["Common", "Uncommon", "Rare"];
  const rows = [
    ...Array.from({ length: 12 }, (_, i) => piece(i + 1, i + 1, {}, rarities[i % 3], BOX)),
    ...Array.from({ length: 30 }, (_, i) => piece(i + 1, i + 1, {}, rarities[i % 3])),
    piece(99, 1, {}),
    piece(5, 1, {}, undefined, "0xother"),
  ];
  const mix = (seed: string) => mixTop(rows, { collections: [BOX, CYB], rarityOf: (t) => t.tier, seed, size: 12, among: 4 });

  it("takes turns between the collections and shows every rarity", () => {
    const top = mix("a").slice(0, 12);
    expect(top.map((t) => t.collection)).toEqual(Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? BOX : CYB)));
    for (const c of [BOX, CYB]) {
      expect(new Set(top.filter((t) => t.collection === c).slice(0, 3).map((t) => t.tier))).toEqual(new Set(rarities));
    }
  });
  it("keeps every listing once, and the rest in the order it came", () => {
    const got = mix("a");
    expect(new Set(got).size).toBe(rows.length);
    expect(got).toHaveLength(rows.length);
    const tail = got.slice(12);
    expect(tail).toEqual(rows.filter((t) => tail.includes(t)));
  });
  it("draws from the cheaper end of each rarity", () => {
    for (const seed of ["a", "b", "c", "d"]) {
      for (const t of mix(seed).slice(0, 12)) expect(t.listing.price <= 12n * SOSO).toBe(true);
    }
  });
  it("leaves out a price far above the rest of its rarity", () => {
    const epics = [piece(1, 1499, {}, "Epic"), piece(2, 80_000, {}, "Epic"), piece(3, 1500, {}, "Epic")];
    const got = mixTop(epics, { collections: [CYB], rarityOf: (t) => t.tier, seed: "a", size: 3 });
    expect(got[2]!.id).toBe(2n);
  });
  it("holds still for one visit and differs between visits", () => {
    const top = (seed: string) => mix(seed).slice(0, 12).map((t) => `${t.collection}-${t.id}`).join();
    expect(top("a")).toBe(top("a"));
    expect(new Set(["a", "b", "c", "d"].map(top)).size).toBeGreaterThan(1);
  });
  it("leaves the order alone when there is nothing to mix", () => {
    expect(mixTop(rows, { collections: ["0xnone"], rarityOf: (t) => t.tier, seed: "a", size: 12 })).toEqual(rows);
  });
});

describe("the address", () => {
  it("comes back as it went in", () => {
    const query: MarketQuery = { collection: CYB, group: "v:Super Rare", traits: { Race: "Male", Drink: "Tea: hot" }, min: "1", max: "20.5", sort: "price-asc" };
    expect(fromSearch(toSearch(query, 120, 60), 60)).toEqual({ query, shown: 120 });
    expect(hiddenFilters(query)).toBe(3);
    expect(toSearch(EVERYTHING, 60, 60)).toBe("");
  });
  it("ignores what it does not recognise", () => {
    expect(fromSearch("?c=evil&g=v:Rare&t=a:b&min=x&sort=nope&show=99999", 60)).toEqual({ query: EVERYTHING, shown: 300 });
    expect(fromSearch("?show=abc", 60).shown).toBe(60);
  });
});
