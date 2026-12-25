import type { ReadOrder } from "@/lib/seaport";

/**
 * How much of the order book one visitor is willing to carry.
 *
 * Extracted from `useSeaportOrders` when the index arrived, because there are
 * now two ways an order reaches a page — a log scan and a cached read path —
 * and a cap that lives inside one of them protects only that one. The whole
 * point of the cap is that it cannot be bypassed, so it belongs where both
 * sources must pass through it.
 */

/**
 * The most orders one visitor will read the status of.
 *
 * Each surviving candidate costs one `getOrderStatus` plus two fillability
 * reads, batched through multicall3 but real work all the same. 2,000 is far
 * beyond any honest volume this marketplace has seen and small enough that a
 * flood degrades the oldest entries rather than the whole page.
 */
export const MAX_CANDIDATE_ORDERS = 2_000;

/** The shape both sources produce: enough to apply the caps, whatever else they carry. */
interface Capped {
  blockNumber: bigint;
  read: ReadOrder;
}

/**
 * Which orders are kept when there are more than fit: every maker's newest
 * before anybody's second, then everybody's second, and so on.
 *
 * Newest first across the whole book let `validate(Order[])`, which takes an
 * array, publish 2,000 worthless orders in a cheap transaction and push out
 * every genuine listing and bid. By turns, a flood only competes with itself:
 * hiding a wallet's newest order takes over 2,000 other wallets, not one.
 *
 * There used to be a flat quota of 200 orders per wallet as well. It hid a real
 * seller's listings (332 live on 2026-12-23) even when nothing was crowded out,
 * and taking turns already does what it was for.
 *
 * A limit, not a cure: wallets are free to make. Reading the book one
 * collection at a time is what would close it. The index applies the same rule
 * in SQL (`fair_live_orders`, supabase/schema.sql).
 *
 * Returned newest first, whatever was kept.
 */
export function fairSelection<T>(
  all: readonly T[],
  makerOf: (item: T) => string,
  blockOf: (item: T) => bigint,
  total = MAX_CANDIDATE_ORDERS,
): T[] {
  const newestFirst = [...all].sort((a, b) => Number(blockOf(b) - blockOf(a)));
  if (newestFirst.length <= total) return newestFirst;

  const seen = new Map<string, number>();
  const ranked = newestFirst.map((item) => {
    /** Lower-cased, or one address in two spellings would take two turns. */
    const maker = makerOf(item).toLowerCase();
    const rank = (seen.get(maker) ?? 0) + 1;
    seen.set(maker, rank);
    return { item, rank };
  });

  /** The sort is stable, so within a turn the newest still come first. */
  const kept = new Set([...ranked].sort((a, b) => a.rank - b.rank).slice(0, total));
  return ranked.filter((r) => kept.has(r)).map((r) => r.item);
}

/** `fairSelection` over decoded orders, for the chain-scan path. */
export function capCandidates<T extends Capped>(all: readonly T[]): T[] {
  if (all.length > MAX_CANDIDATE_ORDERS) {
    console.warn(`[order book] ${all.length} validated orders in range; showing ${MAX_CANDIDATE_ORDERS}, by turns.`);
  }
  return fairSelection(all, (c) => c.read.maker, (c) => c.blockNumber);
}
