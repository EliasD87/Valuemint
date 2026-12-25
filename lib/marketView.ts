import { tierClass } from "@/lib/tokenMetadata";
import { isFilterable } from "@/lib/traitRoles";

/**
 * What /market shows, worked out from the listings already in the browser.
 *
 * Nothing here asks a server or the chain for anything. Every listing arrives
 * with its price, its block and its document, because the cards need them, so
 * choosing a collection, a rarity or a price is arithmetic over rows in hand.
 */

export type MarketSort = "traded" | "price-asc" | "price-desc" | "recent";
const SORTS: readonly MarketSort[] = ["traded", "price-asc", "price-desc", "recent"];

export interface MarketQuery {
  /** Lower-cased address, or "" for every collection. */
  collection: string;
  /** "" for all, `s:opened` / `s:sealed`, or `v:<value>` of the collection's main trait. */
  group: string;
  /** Other traits, by name. Only chosen ones are present. */
  traits: Readonly<Record<string, string>>;
  /** As typed, in SOSO. */
  min: string;
  max: string;
  sort: MarketSort;
}

export const EVERYTHING: MarketQuery = { collection: "", group: "", traits: {}, min: "", max: "", sort: "traded" };

/** The parts of a listed piece this file reads. */
export interface OnSale {
  collection: string;
  id: bigint;
  tier?: string | undefined;
  metadata?: { attributes: ReadonlyArray<{ trait_type: string; value: string | number }> } | undefined;
  listing?: { price: bigint } | undefined;
}

const valueOf = (t: OnSale, type: string): string | undefined => {
  const a = t.metadata?.attributes.find((x) => x.trait_type === type);
  return a === undefined ? undefined : String(a.value);
};

/** An amount somebody typed, in wei. Anything that is not a plain number is no limit. */
export function typedWei(text: string): bigint | undefined {
  const m = /^(\d{0,12})(?:[.,](\d{0,18})\d*)?$/.exec(text.trim());
  if (m === null || (m[1] === "" && (m[2] ?? "") === "")) return undefined;
  return BigInt(m[1] === "" ? "0" : m[1]!) * 10n ** 18n + BigInt((m[2] ?? "").padEnd(18, "0"));
}

/* ------------------------------------------------------------ collections */

export interface CollectionOnSale {
  address: string;
  name: string;
  count: number;
}

/** Every collection with something for sale: the house's pinned ones first, then the most listed. */
export function collectionsOnSale(
  listed: ReadonlyArray<OnSale & { collectionName: string }>,
  rank: (address: string) => number,
): CollectionOnSale[] {
  const out = new Map<string, CollectionOnSale>();
  for (const t of listed) {
    const address = t.collection.toLowerCase();
    const row = out.get(address);
    if (row === undefined) out.set(address, { address, name: t.collectionName, count: 1 });
    else row.count++;
  }
  return [...out.values()].sort(
    (a, b) => rank(a.address) - rank(b.address) || b.count - a.count || a.name.localeCompare(b.name),
  );
}

/* ----------------------------------------------------------------- traits */

/** Lowest first. A rarity nobody has named here goes after these. */
const LADDER = ["common", "uncommon", "rare", "superrare", "epic", "legendary", "mythic"];
const rung = (tier: string) => {
  const i = LADDER.indexOf(tierClass(tier) ?? "");
  return i === -1 ? LADDER.length : i;
};

/** More buttons than this is a list, and belongs in a dropdown. */
const MOST_BUTTONS = 12;

export interface MainTrait {
  /** "" when it is the piece's tier, which collections publish under several names. */
  type: string;
  values: Array<{ value: string; count: number }>;
}

function tally(values: Iterable<string | undefined>): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of values) if (v !== undefined && v !== "") out.set(v, (out.get(v) ?? 0) + 1);
  return out;
}

const traitTypes = (pieces: readonly OnSale[]): string[] => {
  const out = new Set<string>();
  for (const t of pieces) for (const a of t.metadata?.attributes ?? []) if (isFilterable(a.trait_type)) out.add(a.trait_type);
  return [...out];
};

/** Some pieces share it and some do not. A name or a serial never repeats, and sorts nothing. */
const divides = (counts: Map<string, number>) => counts.size > 1 && [...counts.values()].some((n) => n > 1);

/**
 * The one trait that gets buttons: rarity where there is one, else the first
 * that splits the collection into a handful of groups (The Trenches' depths,
 * Hypno Plush's designs).
 */
export function mainTrait(pieces: readonly OnSale[]): MainTrait | undefined {
  const tiers = tally(pieces.map((t) => t.tier));
  if (tiers.size > 1) {
    return {
      type: "",
      values: [...tiers].map(([value, count]) => ({ value, count })).sort((a, b) => rung(a.value) - rung(b.value)),
    };
  }
  for (const type of traitTypes(pieces)) {
    const counts = tally(pieces.map((t) => valueOf(t, type)));
    if (!divides(counts) || counts.size > MOST_BUTTONS) continue;
    return { type, values: [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count) };
  }
  return undefined;
}

/** The remaining traits worth a dropdown. One that only repeats the tier in capitals is not. */
export function otherTraits(pieces: readonly OnSale[], main: MainTrait | undefined): string[] {
  return traitTypes(pieces).filter((type) => {
    if (type === main?.type) return false;
    if (!divides(tally(pieces.map((t) => valueOf(t, type))))) return false;
    return pieces.some((t) => tierClass(valueOf(t, type)) !== tierClass(t.tier));
  });
}

/* -------------------------------------------------------------- filtering */

/**
 * Does a piece belong in the view? `except` leaves one trait out, which is how
 * that trait's own dropdown counts what each of its values would show.
 */
export function matcher(
  q: MarketQuery,
  main: MainTrait | undefined,
  /** Undefined while the list of openings is still loading: then both kinds show. */
  isOpened: ((id: bigint) => boolean) | undefined,
): (t: OnSale, except?: string) => boolean {
  const min = typedWei(q.min);
  const max = typedWei(q.max);
  const traits = Object.entries(q.traits);
  const value = q.group.startsWith("v:") ? q.group.slice(2) : undefined;
  const seal = q.group === "s:opened" ? true : q.group === "s:sealed" ? false : undefined;

  return (t, except) => {
    if (q.collection !== "" && t.collection.toLowerCase() !== q.collection) return false;
    if (seal !== undefined && isOpened !== undefined && isOpened(t.id) !== seal) return false;
    if (value !== undefined) {
      const has = main === undefined || main.type === "" ? t.tier : valueOf(t, main.type);
      if (has !== value) return false;
    }
    const price = t.listing?.price;
    if (min !== undefined && (price === undefined || price < min)) return false;
    if (max !== undefined && (price === undefined || price > max)) return false;
    return traits.every(([type, v]) => type === except || valueOf(t, type) === v);
  };
}

/** One trait's values within the current view, most common first. The chosen one never drops off. */
export function traitValues(
  pieces: readonly OnSale[],
  type: string,
  matches: (t: OnSale, except?: string) => boolean,
  chosen: string | undefined,
): Array<{ value: string; count: number }> {
  const counts = tally(pieces.filter((t) => matches(t, type)).map((t) => valueOf(t, type)));
  if (chosen !== undefined && !counts.has(chosen)) counts.set(chosen, 0);
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/** How many filters sit behind the Filters button. */
export const hiddenFilters = (q: MarketQuery): number =>
  Object.keys(q.traits).length + (typedWei(q.min) !== undefined || typedWei(q.max) !== undefined ? 1 : 0);

/* ----------------------------------------------------------- the top rows */

/** A number that looks random and is the same every time for the same words (FNV-1a). */
function shuffleKey(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  /* Mixed once more: short texts that differ only at the end stay close otherwise. */
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

/**
 * The house order, opening on a shuffled mix instead of a row of the same thing.
 *
 * Takes turns between the named collections, and within each between its
 * rarities, so the first rows show what the market has. Then `rows` as it was.
 *
 * Drawn from the cheapest `among` of each rarity, not all of them: anyone can
 * list at any price, and a true random draw would open the market on whoever
 * asked 100,000. Nor anything over ten times the cheapest of its rarity, which
 * matters where a rarity has only a few listed.
 *
 * The same `seed` gives the same mix, so the cards hold still while the book
 * refreshes underneath them, and a new visit gets a new one.
 */
export function mixTop<T extends OnSale>(
  rows: readonly T[],
  {
    collections,
    rarityOf,
    seed,
    size,
    among = 6,
  }: {
    collections: readonly string[];
    rarityOf: (t: T) => string | undefined;
    seed: string;
    size: number;
    among?: number;
  },
): T[] {
  const queues = collections.map((address) => {
    const byRarity = new Map<string, T[]>();
    for (const t of rows) {
      if (t.collection.toLowerCase() !== address.toLowerCase()) continue;
      const rarity = tierClass(rarityOf(t));
      if (rarity === undefined) continue;
      const bucket = byRarity.get(rarity);
      if (bucket === undefined) byRarity.set(rarity, [t]);
      else bucket.push(t);
    }
    const key = (t: T) => shuffleKey(`${seed}:${address.toLowerCase()}:${t.id}`);
    const buckets = [...byRarity]
      .sort((a, b) => shuffleKey(`${seed}:${address}:${a[0]}`) - shuffleKey(`${seed}:${address}:${b[0]}`))
      .map(([, ts]) =>
        ts
          .sort((a, b) => {
            const d = (a.listing?.price ?? 0n) - (b.listing?.price ?? 0n);
            return d < 0n ? -1 : d > 0n ? 1 : 0;
          })
          .filter((t, _, all) => (t.listing?.price ?? 0n) <= 10n * (all[0]?.listing?.price ?? 0n))
          .slice(0, among)
          .sort((a, b) => key(a) - key(b)),
      );
    const queue: T[] = [];
    for (let i = 0; i < among; i++) for (const b of buckets) if (b[i] !== undefined) queue.push(b[i]!);
    return queue;
  });

  const top: T[] = [];
  for (let i = 0; top.length < size && queues.some((q) => i < q.length); i++) {
    for (const q of queues) if (q[i] !== undefined && top.length < size) top.push(q[i]!);
  }
  const picked = new Set(top);
  return [...top, ...rows.filter((t) => !picked.has(t))];
}

/* ------------------------------------------------------------ the address */

/**
 * The view, in the page's address, so that opening a piece and coming back, a
 * reload, or a link sent to a friend all land on the same view. Read strictly:
 * anybody can write a link.
 */
export function toSearch(q: MarketQuery, shown: number, page: number): string {
  const p = new URLSearchParams();
  if (q.collection !== "") p.set("c", q.collection);
  if (q.group !== "") p.set("g", q.group);
  for (const [type, v] of Object.entries(q.traits)) p.append("t", `${type}:${v}`);
  if (typedWei(q.min) !== undefined) p.set("min", q.min.trim());
  if (typedWei(q.max) !== undefined) p.set("max", q.max.trim());
  if (q.sort !== EVERYTHING.sort) p.set("sort", q.sort);
  if (shown > page) p.set("show", String(shown));
  const s = p.toString();
  return s === "" ? "" : `?${s}`;
}

/** Cards a link may ask for at once. More are one press away; a page of hundreds is slow. */
const MOST_PAGES = 5;

export function fromSearch(search: string, page: number): { query: MarketQuery; shown: number } {
  const p = new URLSearchParams(search);
  const c = (p.get("c") ?? "").toLowerCase();
  const collection = /^0x[0-9a-f]{40}$/.test(c) ? c : "";
  const g = p.get("g") ?? "";
  const traits: Record<string, string> = {};
  if (collection !== "") {
    for (const pair of p.getAll("t").slice(0, 20)) {
      const at = pair.indexOf(":");
      if (at > 0 && at < pair.length - 1) traits[pair.slice(0, at)] = pair.slice(at + 1);
    }
  }
  const amount = (k: string) => {
    const v = p.get(k) ?? "";
    return typedWei(v) === undefined ? "" : v;
  };
  const sort = SORTS.find((s) => s === p.get("sort")) ?? EVERYTHING.sort;
  const pages = Math.ceil(Number(p.get("show") ?? 0) / page);
  return {
    query: {
      collection,
      group: collection !== "" && (g === "s:opened" || g === "s:sealed" || /^v:.+/.test(g)) ? g : "",
      traits,
      min: amount("min"),
      max: amount("max"),
      sort,
    },
    shown: Number.isFinite(pages) ? page * Math.min(MOST_PAGES, Math.max(1, pages)) : page,
  };
}
