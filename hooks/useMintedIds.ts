"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { BaseError, erc721Abi, HttpRequestError, TimeoutError, type Address } from "viem";
import { deployment } from "@/config/contracts";
import { ownershipIndexed } from "@/config/ownershipIndex";
import { collectLive, fromList, LIVE_IDS_STEP, type IdSource } from "@/lib/liveIds";

/**
 * Which token ids a collection has actually minted, when it will not say.
 *
 * `tokenByIndex` is ERC721**Enumerable**, an optional extension. Where it is
 * missing, `useTokenIds` fell back to guessing `1, 2, 3 …` — which is right for
 * every collection from our own factory and wrong the moment a contract numbers
 * its tokens any other way.
 *
 * TestSoDEXTreasureBox is the proof, and it is not a near miss:
 *
 *     totalSupply()       3121
 *     lowest id on chain  4408
 *     found by 1..3121    0
 *
 * So its collection page rendered sixty cards for tokens #1 to #60 — none of
 * which exist — each a permanent skeleton with no owner and no metadata,
 * linking to a token page for nothing, while all 3,121 real pieces were
 * invisible. A guess that misses quietly is worse than no answer: it fabricates
 * inventory.
 *
 * Same shape as `useOwnedTokens`, one axis over. The explorer is asked *which
 * ids to consider* and the chain is asked *whether they are real*: every
 * candidate must answer `ownerOf` before it is shown. The explorer can
 * therefore only ever omit a token, never invent one.
 *
 * Three sources of candidates, one gate:
 *
 *   our own index   for the Blind Box and Cybereator (config/ownershipIndex.ts).
 *                   Asked first: it leaves burned pieces out, and the explorer
 *                   does not. Opening a box burns it, so most of the explorer's
 *                   newest boxes are gone (2026-12-26).
 *   the explorer    knows the real ids, including ones nothing would guess.
 *                   These are task rewards on ValueChain - handed out as people
 *                   earn them - so the numbering follows nothing at all.
 *   1..limit        costs one extra entry in a multicall the page already makes,
 *                   and is exactly right for a collection that is sequential but
 *                   simply does not implement Enumerable. It is the safety net
 *                   for the explorer being slow, down, or wrong.
 *
 * All are only ever *candidates*. Every id from any source must answer
 * `ownerOf` before it reaches the page, so a guess can no longer put a ghost on
 * screen - that gate is the actual fix, not the extra source.
 */

interface ExplorerInstance {
  id?: string;
}

/**
 * How far to walk the explorer, 50 ids a page.
 *
 * These pages are fetched one after another because each needs the previous
 * one's cursor, so the ceiling is what stops a page render turning into a
 * minute of serial round trips to a third party.
 */
const HARD_PAGE_CAP = 24;

/** The explorer's list, newest first. Best effort: a failure ends it, it never throws. */
function explorerSource(collection: Address): IdSource {
  let cursor: Record<string, unknown> | undefined;
  let last = "";
  let page = 0;
  let done = false;
  return async () => {
    if (done || page >= HARD_PAGE_CAP) return undefined;
    page += 1;
    const url = new URL(`${deployment.explorer}/api/v2/tokens/${collection}/instances`);
    // The whole cursor. Passing one field of it back is what made the
    // owner-side version loop on the same page forever.
    for (const [k, v] of Object.entries(cursor ?? {})) {
      if (v !== null && v !== undefined) url.searchParams.set(k, String(v));
    }
    /* Tried twice: one slow answer must not look like the end of the collection. */
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) continue;
        const body = (await res.json()) as {
          items?: ExplorerInstance[];
          next_page_params?: Record<string, unknown> | null;
        };
        const np = body.next_page_params ?? undefined;
        const key = JSON.stringify(np ?? null);
        // No next page, or a cursor that is not moving.
        done = np === undefined || key === last;
        cursor = np;
        last = key;
        return (body.items ?? []).flatMap((i) => (i.id === undefined ? [] : [BigInt(i.id)]));
      } catch {
        // Once more, then give up below.
      }
    }
    done = true;
    return undefined;
  };
}

/** The index's list for the collections it covers; undefined where it cannot answer. */
async function indexedIds(collection: Address, limit: number): Promise<bigint[] | undefined> {
  if (!ownershipIndexed(collection)) return undefined;
  /* A little over, for boxes opened since the index last ran. */
  const ask = Math.ceil((limit + 60) / LIVE_IDS_STEP) * LIVE_IDS_STEP;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`/api/index/tokens?collection=${collection.toLowerCase()}&limit=${ask}`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) continue;
      return ((await res.json()) as { ids: string[] }).ids.map(BigInt);
    } catch {
      // Once more, then the explorer.
    }
  }
  return undefined;
}

export function useMintedIds(
  collection: Address | undefined,
  /** Only worth asking for collections that failed `tokenByIndex`. */
  enabled: boolean,
  limit = 60,
  /** Leave these out and fill the page with others: the opened ones, for Cybereator's "Sealed". */
  skip?: ReadonlySet<string>,
) {
  const client = usePublicClient();

  const query = useQuery({
    queryKey: ["minted-ids", collection?.toLowerCase(), limit, skip?.size ?? 0],
    enabled: enabled && collection !== undefined && client !== undefined,
    staleTime: 30_000,
    /**
     * `limit` is in the key, so asking for more is a different query. Without
     * this the grid empties to skeletons on every "Load more" and fills back
     * in — the cards you were already looking at disappear to be replaced by
     * themselves plus sixty.
     */
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<bigint[]> => {
      /**
       * The chain decides. `ownerOf` reverts for an id that was never minted or
       * has been burned, so this is what stops a stale list putting a ghost on
       * the page. A node that did not answer is a different thing and is
       * thrown: read as "none of these exist" it would empty the grid.
       */
      const alive = async (ids: readonly bigint[]) => {
        const checked = await client!.multicall({
          contracts: ids.map((id) => ({
            address: collection!,
            abi: erc721Abi,
            functionName: "ownerOf" as const,
            args: [id],
          })),
          allowFailure: true,
        });
        const unread = checked.find(
          (r) =>
            r.status === "failure" &&
            r.error instanceof BaseError &&
            r.error.walk((e) => e instanceof HttpRequestError || e instanceof TimeoutError) !== null,
        );
        if (unread !== undefined) throw unread.error;
        return checked.map((r) => r.status === "success");
      };

      const indexed = await indexedIds(collection!, limit + (skip?.size ?? 0));
      if (indexed !== undefined) return collectLive([fromList(indexed, limit + 20)], alive, limit, skip);

      /**
       * `1..limit` last, and only when the explorer falls short: exactly right
       * for a sequential collection that is not Enumerable, and nothing at all
       * for a scattered one. `ownerOf` gates it like everything else.
       */
      const sequential = fromList(Array.from({ length: limit }, (_, i) => BigInt(i + 1)), limit);
      return collectLive([explorerSource(collection!), sequential], alive, limit, skip);
    },
  });

  return {
    ids: query.data ?? [],
    isLoading: query.isLoading,
    /** A longer list is on its way; the one being returned is the old one. */
    isFetching: query.isFetching,
    /**
     * Whether this has finished having an opinion.
     *
     * Not `!isLoading`: a disabled query is not loading and has not answered
     * either, and the caller needs to tell those apart. A collection that turns
     * out to have no recoverable ids has to reach a settled, empty answer -
     * otherwise the page waits on it forever and shows skeletons where it
     * should say plainly that there is nothing to list.
     */
    settled: !enabled || query.isFetched,
    /** True when the lookup was needed and could not be answered at all. */
    unavailable: enabled && query.isError,
  };
}
