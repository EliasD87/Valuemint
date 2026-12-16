"use client";

import { useEffect, useRef } from "react";
import { useReadContracts } from "wagmi";
import { erc721Abi } from "viem";
import { useBestListings } from "@/hooks/useSeaportOrders";
import { toListing } from "@/lib/seaport";
import { useTokenDocuments } from "@/hooks/useTokenDocuments";
import { resolveMediaUrl } from "@/lib/format";
import { useAllCollections } from "@/hooks/useAllCollections";
import { useOwnedTokens } from "@/hooks/useOwnedTokens";
import type { TokenMetadata } from "@/hooks/useCollection";
import type { ChainToken } from "@/hooks/useEverything";
import { tierOf, traitOf } from "@/lib/tokenMetadata";

/**
 * Exactly what one address holds, across every collection.
 *
 * Deliberately not the sampling approach the browse pages use. Walking the first
 * N tokens of each collection and filtering by owner silently hides holdings
 * past N - a portfolio that under-reports what you own is worse than no portfolio.
 *
 * Instead this asks each collection how many the address holds, then reads back
 * exactly those ids through `tokenOfOwnerByIndex`. Two rounds of multicall, and
 * the answer is complete regardless of collection size.
 *
 * Enumerable is an optional ERC-721 extension. Collections that lack it report a
 * balance but cannot list which ids, so they are surfaced as a known gap rather
 * than being quietly dropped.
 */

const ZERO = "0x0000000000000000000000000000000000000000";

const ownerIndexAbi = [
  {
    inputs: [
      { name: "owner", type: "address" },
      { name: "index", type: "uint256" },
    ],
    name: "tokenOfOwnerByIndex",
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
] as const;





export function useHoldings(address: `0x${string}` | undefined) {
  const { collections, isLoading: loadingCollections } = useAllCollections();

  /** Listings come from the shared Seaport scan, not a call per token held. */
  const { best: bestListings } = useBestListings();

  // How many of each collection this address holds.
  const { data: balances, isLoading: loadingBalances } = useReadContracts({
    contracts: collections.map((c) => ({
      address: c.address,
      abi: erc721Abi,
      functionName: "balanceOf" as const,
      args: [address ?? ZERO],
    })),
    query: { enabled: address !== undefined && collections.length > 0, refetchInterval: 20_000 },
  });

  /** One slot per token held, so the ids can be fetched in a single multicall. */
  const slots: Array<{ collection: (typeof collections)[number]; index: number }> = [];
  collections.forEach((c, i) => {
    const entry = balances?.[i];
    if (entry?.status !== "success") return;

    const held = Number(entry.result as bigint);
    for (let n = 0; n < held; n++) slots.push({ collection: c, index: n });
  });

  const { data: idResults, isLoading: loadingIds } = useReadContracts({
    contracts: slots.map((s) => ({
      address: s.collection.address,
      abi: ownerIndexAbi,
      functionName: "tokenOfOwnerByIndex" as const,
      args: [address ?? ZERO, BigInt(s.index)],
    })),
    query: { enabled: address !== undefined && slots.length > 0 },
  });

  const enumerated = slots
    .map((s, i) => {
      const entry = idResults?.[i];
      return entry?.status === "success"
        ? { collection: s.collection, id: entry.result as bigint }
        : undefined;
    })
    .filter((v): v is { collection: (typeof collections)[number]; id: bigint } => v !== undefined);

  /**
   * Collections this wallet holds in but could not enumerate.
   *
   * `tokenOfOwnerByIndex` is the Enumerable extension and plenty of ordinary
   * ERC-721s skip it. For those, `balanceOf` says how many and nothing says
   * which — and without an id there is no token page and no way to list.
   */
  const needsFallback = collections
    .filter((c, i) => {
      const balance = balances?.[i];
      if (balance?.status !== "success" || (balance.result as bigint) === 0n) return false;
      return !enumerated.some((h) => h.collection.address === c.address);
    })
    .map((c) => c.address);

  const { byCollection: recoveredIds, isLoading: loadingTransfers } = useOwnedTokens(
    needsFallback,
    address,
  );

  const recovered = collections.flatMap((c) =>
    (recoveredIds[c.address.toLowerCase()] ?? []).map((id) => ({ collection: c, id })),
  );

  const held = [...enumerated, ...recovered];

  const { data: details, isLoading: loadingDetails } = useReadContracts({
    contracts: held.map((h) => ({
      address: h.collection.address,
      abi: erc721Abi,
      functionName: "tokenURI" as const,
      args: [h.id],
    })),
    query: { enabled: held.length > 0, refetchInterval: 25_000 },
  });

  const uris = held.map((_, i) => {
    const entry = details?.[i];
    return entry?.status === "success" ? (entry.result as string) : undefined;
  });

  const { documents: metadata, isLoading: loadingMeta } = useTokenDocuments(uris);

  const tokens: ChainToken[] = held.map((h, i) => {
    const order = bestListings.get(`${h.collection.address.toLowerCase()}-${h.id}`);
    const m = metadata?.[i];

    return {
      collection: h.collection.address,
      collectionName: h.collection.name,
      id: h.id,
      owner: address,
      listing: order === undefined ? undefined : toListing(order),
      metadata: m,
      design: traitOf(m, "Design") ?? m?.name,
      tier: tierOf(m),
      edition: traitOf(m, "Edition"),
      image: resolveMediaUrl(m?.image),
    };
  });

  /**
   * Genuinely unreachable: a balance the chain confirms, no Enumerable index,
   * and no Transfer history that resolves to a token this wallet still holds.
   * That is rare now — it means the collection neither enumerates nor emits
   * a Transfer we can follow.
   */
  /**
   * And only once discovery has actually finished.
   *
   * "No ids for this collection" is true of *every* non-Enumerable collection
   * while recovery is still running, so computing this eagerly made the
   * portfolio open by announcing that the visitor's boxes could not be
   * identified — and then take it back a second later once the ids arrived.
   * For a wallet holding 626 of them that is an alarming thing to read about
   * your own property.
   *
   * A conclusion drawn from missing data is not a conclusion. Until the reads
   * that would populate it have settled, there is nothing to report.
   */
  const stillLooking = loadingCollections || loadingBalances || loadingIds || loadingTransfers;

  /**
   * Collections this wallet has a balance in that have produced no ids yet.
   *
   * Mid-scan they are simply not found yet; once the scan is done they are
   * found *and unreachable*. Same set, opposite meanings, so it is computed
   * once and handed out under two names — which also stops the two answers
   * from ever disagreeing.
   */
  const unresolved = collections.filter((c, i) => {
    const balance = balances?.[i];
    if (balance?.status !== "success" || Number(balance.result as bigint) === 0) return false;
    return !held.some((h) => h.collection.address === c.address);
  });

  /**
   * How many pieces the chain says this wallet has, whether or not they have
   * been identified yet.
   *
   * `balanceOf` answers in one multicall; resolving ids for a collection with
   * no Enumerable index takes a Transfer-log scan and seconds. Without this
   * number the portfolio has no way to say "14 more coming" rather than
   * quietly ending the grid — which reads as "that is everything you own".
   */
  /**
   * The chain's own count per collection (lower-cased address), whatever the
   * portfolio could load. A holder past the 2,000-per-collection ceiling in
   * useOwnedTokens holds more than the cards show; the list says so.
   */
  const heldBy: Record<string, number> = {};
  collections.forEach((c, i) => {
    const entry = balances?.[i];
    if (entry?.status === "success") heldBy[c.address.toLowerCase()] = Number(entry.result as bigint);
  });

  const expected = (balances ?? []).reduce(
    (sum, entry) => sum + (entry?.status === "success" ? Number(entry.result as bigint) : 0),
    0,
  );

  const settled =
    !loadingCollections && !loadingBalances && !loadingIds && !loadingTransfers && !loadingDetails && !loadingMeta;

  /**
   * The last complete answer, kept while a new one is being built.
   *
   * On the live site the collection list arrives in two parts — the site's
   * own, then the explorer's a few seconds later — and every change to it is a
   * new balances query. That used to empty the portfolio: the cards went, the
   * skeletons came back, and everything loaded again (reported 2026-09-27).
   * Now a reload shows the pieces already known until the new answer is
   * complete, then swaps it in. The first load still fills in as it goes.
   */
  const last = useRef<
    { address: string; tokens: ChainToken[]; collections: typeof collections; expected: number; heldBy: Record<string, number> } | undefined
  >(undefined);
  useEffect(() => {
    if (settled && address !== undefined) last.current = { address, tokens, collections, expected, heldBy };
  });
  const previous = last.current;
  if (!settled && previous !== undefined && previous.address === address) {
    return {
      tokens: previous.tokens,
      collections: previous.collections,
      unlistable: [],
      pending: [],
      expected: previous.expected,
      held: previous.heldBy,
      isDiscovering: false,
      isLoading: false,
    };
  }

  return {
    tokens,
    collections,
    unlistable: stillLooking ? [] : unresolved,
    /** Collections still being resolved, by name, for a "still looking" line. */
    pending: stillLooking ? unresolved : [],
    expected,
    held: heldBy,
    /** Ids are still being discovered — more cards are coming. */
    isDiscovering: stillLooking,
    isLoading:
      loadingCollections || loadingBalances || loadingIds || loadingTransfers || loadingDetails || loadingMeta,
  };
}
