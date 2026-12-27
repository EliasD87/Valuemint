"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Hex } from "viem";
import { useAccount } from "wagmi";
import { decodeParams, type JsonOrderParameters } from "@/lib/indexRows";
import { indexLagMs } from "@/lib/indexLag";
import { INDEX_RETRIES, INDEX_TIMEOUT_MS, indexRetryDelay } from "@/lib/browserScan";
import { readOrder, type OrderParameters, type ReadOrder } from "@/lib/seaport";
import { decodeChecks, type ServerChecks, type WireChecks } from "@/lib/orderChecks";

/**
 * The order book from the index, when there is one.
 *
 * This replaces a log scan and nothing else. What comes back is the same set of
 * `OrderValidated` announcements `useSeaportOrders` used to walk the chain for;
 * every check that decides whether an order is real, open, priced and fillable
 * still happens afterwards, against Seaport itself.
 *
 * So the index is not trusted, it is merely *asked*. The worst a wrong answer
 * can do is put an order in front of the status check that will reject it, or
 * leave one out that the chain would have shown. Neither can mislead a wallet,
 * because no price here ever reaches one: `readOrder` derives it from the
 * parameters, exactly as it does on the scanned path.
 */

/**
 * How stale the index may be before the chain is read as well.
 *
 * `indexedAt` advances on every successful pass whether or not anything new was
 * found, so it is a heartbeat rather than a record of activity — a quiet market
 * does not look like a stopped reader. At a thirty-second schedule, three
 * minutes is six missed runs: comfortably past jitter, well short of anyone
 * noticing a stale price.
 *
 * The stale book is kept and the browser adds only the blocks since
 * (lib/browserScan.ts). Throwing it away and reading the whole chain instead was
 * cheap when it was written and thousands of requests by 2026-12-27.
 */
const STALE_MS = 180_000;

export interface IndexedCandidate {
  hash: Hex;
  params: OrderParameters;
  blockNumber: bigint;
  read: ReadOrder;
}

export interface IndexedBook {
  candidates: IndexedCandidate[];
  voidedAfter: Map<string, bigint>;
  /**
   * The server's status and fillability answers for these orders, when it
   * had them. A head start for drawing the page; the browser's own reads
   * replace them as they land (lib/orderChecks.ts).
   */
  checks?: ServerChecks;
  /** The index held more live orders than it sent. */
  truncated: boolean;
  /** The last block the index has read. */
  indexedBlock: bigint;
  /** The index has stopped reading; the chain since `indexedBlock` is needed too. */
  behind: boolean;
}

interface Payload {
  orders: Array<{ hash: string; params: JsonOrderParameters; blockNumber: number }>;
  counters: Array<{ offerer: string; blockNumber: number }>;
  indexedBlock: number;
  indexedAt: string | null;
  servedAt?: string;
  checks?: WireChecks;
  /** More live orders exist than the feed carries. */
  truncated?: boolean;
}

/**
 * The index's rows, decoded and re-read here rather than trusted as sent.
 * `readOrder` is the one door an order comes through on every path in this app:
 * it is what refuses a bundle, a foreign currency, or a consideration that pays
 * a stranger. An index that skipped it would be a second, laxer door.
 */
function toCandidates(orders: Payload["orders"]): IndexedCandidate[] {
  return orders.flatMap((order) => {
    let params: OrderParameters;
    try {
      params = decodeParams(order.params);
    } catch {
      return []; // A row that will not decode is a row this build cannot price.
    }
    const read = readOrder(params);
    if (read === undefined) return [];
    return [{ hash: order.hash as Hex, params, blockNumber: BigInt(order.blockNumber), read }];
  });
}

/** One wallet's own live orders. */
async function fetchOwn(maker: string): Promise<IndexedCandidate[]> {
  const response = await fetch(`/api/index/orders?maker=${maker}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`own orders: ${response.status}`);
  return toCandidates(((await response.json()) as Pick<Payload, "orders">).orders);
}

/**
 * `null` means "there is no usable index" — not configured, unreachable, or
 * too far behind. It is distinct from `undefined`, which means the question has
 * not been answered yet, and the difference is what stops the page starting a
 * chain scan it may not need.
 */
async function fetchBook(): Promise<IndexedBook | null> {
  const response = await fetch("/api/index/orders", { cache: "no-store", signal: AbortSignal.timeout(INDEX_TIMEOUT_MS) });

  /**
   * 503 is "no index configured", which asking again will not change. Anything
   * else, 502 included, is a bad moment: thrown, so it is retried and the book
   * already on screen stays.
   */
  if (response.status === 503) return null;
  if (!response.ok) throw new Error(`order book: ${response.status}`);

  const payload = (await response.json()) as Payload;

  if (payload.indexedAt === null) return null;
  const lag = indexLagMs(payload);
  const behind = !Number.isFinite(lag) || lag > STALE_MS;
  if (behind) console.warn(`[order book] index is ${Math.round(lag / 1000)}s stale; adding the blocks since.`);

  const candidates = toCandidates(payload.orders);

  const voidedAfter = new Map<string, bigint>();
  for (const c of payload.counters) {
    voidedAfter.set(c.offerer.toLowerCase(), BigInt(c.blockNumber));
  }

  /** See the matching line on the scanned path: which source answered, in dev only. */
  if (process.env.NODE_ENV === "development") {
    console.info(`[order book] index: ${candidates.length} candidates`);
  }
  const checks = decodeChecks(payload.checks);
  const book = { candidates, voidedAfter, truncated: payload.truncated === true, indexedBlock: BigInt(payload.indexedBlock), behind };
  return checks === undefined ? book : { ...book, checks };
}

export function useIndexedOrders(enabled = true) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["indexed-orders"],
    enabled,
    /**
     * The same cadence the scan polls at, so switching source changes nothing
     * anyone can see. The route is cached at the edge for a minute, so polling
     * faster only re-reads the same copy — and every poll is a billed CDN
     * request (2026-10-18; it was 30s).
     */
    refetchInterval: (q) => (q.state.status === "error" ? 10_000 : 60_000),
    /* Asked again rather than given up on: there is no whole-chain read to fall back to. */
    retry: INDEX_RETRIES,
    retryDelay: indexRetryDelay,
    queryFn: fetchBook,
  });

  /**
   * The connected wallet's own orders, only when the shared feed had to leave
   * some out, so nobody loses sight of their own listings or bids in a flood.
   * On an ordinary day this asks for nothing. An addition, not a dependency:
   * if it fails, the shared feed still stands.
   */
  const maker = useAccount().address?.toLowerCase();
  const { data: own } = useQuery({
    queryKey: ["indexed-orders", "own", maker],
    enabled: enabled && maker !== undefined && data?.truncated === true,
    refetchInterval: 60_000,
    retry: 1,
    queryFn: () => fetchOwn(maker!),
  });

  const book = useMemo(() => {
    if (data === undefined || data === null || !data.truncated || own === undefined) return data ?? undefined;
    const known = new Set(data.candidates.map((c) => c.hash.toLowerCase()));
    const missing = own.filter((c) => !known.has(c.hash.toLowerCase()));
    return missing.length === 0 ? data : { ...data, candidates: [...data.candidates, ...missing] };
  }, [data, own]);

  return {
    book,
    isLoading,
    /** There is no index at all: this deployment has none. */
    missing: data === null,
    /** Asked several times and never answered. Still asking, every ten seconds. */
    unreachable: isError && data === undefined,
  };
}
