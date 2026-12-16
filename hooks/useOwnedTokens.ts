"use client";

import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { erc721Abi, parseAbiItem, type Address } from "viem";
import { scanLogs } from "@/lib/logScan";
import { orderBookFloor } from "@/lib/seaport";
import { deployment } from "@/config/contracts";
import { ownershipIndexed } from "@/config/ownershipIndex";

/**
 * Which tokens an address holds in a collection that cannot be asked directly.
 *
 * `tokenOfOwnerByIndex` is ERC721**Enumerable**, an optional extension, and the
 * SoDEX treasure boxes skip it — so the app knows *how many* a wallet holds
 * (`balanceOf` is mandatory) and nothing about *which*. Without an id there is
 * no token page, no listing and no trade.
 *
 * ---
 *
 * **This used to ask the explorer, and the explorer could not answer.**
 *
 * Blockscout indexes NFTs by owner, which sounded ideal: one request instead of
 * a log walk. It paged at 50, so the hook walked up to `MAX_PAGES` of them and
 * then capped the result at `MAX_PER_COLLECTION = 100`. That is fine for a
 * wallet holding five and wrong for this launch, where 10-20k boxes are handed
 * out unevenly and one holder may have thousands.
 *
 * Measured against a real wallet on 2026-09-18:
 *
 *     balanceOf                626 boxes
 *     explorer walk (6 pages)  295 ids found
 *     after the 100 cap        100 shown
 *
 * 526 boxes invisible, and therefore unlistable and unsellable. Raising the
 * caps does not fix it either: the cost of the explorer route grows with the
 * number held, so the holder it fails hardest for is the one it costs most to
 * serve.
 *
 * ---
 *
 * **Transfer logs cost the same whatever you hold.**
 *
 * Every token that has ever arrived at an address left a `Transfer(_, to, id)`
 * behind, and the node filters on that indexed `to` itself — so the work is set
 * by the block span, not by the answer's size. Measured over 200,000 blocks:
 * 22 requests, 4.3s, 707 distinct ids ever received. The same 22 requests for a
 * wallet holding 3,000.
 *
 * `scanLogs` then makes every call after the first nearly free: it remembers the
 * watermark per query and asks only for blocks mined since, which on a
 * two-second chain is a few hundred.
 *
 * The chain still decides. An inbound log says a token *arrived*, never that it
 * is still here, so every candidate is confirmed with `ownerOf` before it counts
 * as sellable. That also sidesteps the ordering problem: a token can leave and
 * come back, and same-block in-then-out cannot be resolved from logs alone
 * without a log index. Asking who owns it now is both simpler and correct.
 *
 * A wrong or lagging answer therefore costs completeness, never correctness —
 * the same rule this hook has always followed.
 */

const TRANSFER = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
);

/**
 * A ceiling on confirmed ids per collection.
 *
 * Not a display limit — the portfolio groups and counts rather than drawing one
 * card per token — but `ownerOf` is one multicall entry each and the metadata
 * that follows is a fetch each, so something has to bound it. 2,000 is the
 * order book's own candidate ceiling, which makes this the point past which a
 * holder could not list more anyway.
 */
const MAX_PER_COLLECTION = 2_000;

/** The explorer backup's limit: 50 per page, so up to 3,000 pieces across every collection. */
const EXPLORER_PAGES = 60;

/**
 * The block a collection was deployed at, so the walk starts where the tokens
 * could first exist rather than at an arbitrary floor.
 *
 * This is worth one request because the span is the whole cost. Both box
 * collections were deployed at block 14,394,118 against a head of 14,479,705 —
 * 85,587 blocks, which is 5 chunks. Starting from `orderBookFloor` instead
 * would be 4,500,000 blocks and 225 chunks, for identical results.
 *
 * A contract's creation block never changes, so this is cached for the life of
 * the tab. The explorer is asked because nothing on chain reports it cheaply -
 * and if it cannot answer, the order book's floor is the fallback: slower, and
 * still correct.
 */
const firstBlock = new Map<string, bigint>();

async function firstBlockOf(address: Address, head: bigint): Promise<bigint> {
  const key = address.toLowerCase();
  const known = firstBlock.get(key);
  if (known !== undefined) return known;

  let from = orderBookFloor(head, 0n);
  try {
    const res = await fetch(`${deployment.explorer}/api/v2/addresses/${address}`, {
      signal: AbortSignal.timeout(8_000),
    });
    if (res.ok) {
      const body = (await res.json()) as { creation_transaction_hash?: string; creation_tx_hash?: string };
      const tx = body.creation_transaction_hash ?? body.creation_tx_hash;
      if (tx !== undefined && tx !== "") {
        const txRes = await fetch(`${deployment.explorer}/api/v2/transactions/${tx}`, {
          signal: AbortSignal.timeout(8_000),
        });
        if (txRes.ok) {
          const t = (await txRes.json()) as { block_number?: number };
          // Never trust it past the floor: a wrong answer must cost speed, not
          // correctness, and a too-late start would silently hide tokens.
          if (typeof t.block_number === "number" && BigInt(t.block_number) >= from) {
            from = BigInt(t.block_number);
          }
        }
      }
    }
  } catch {
    // Fall through to the floor.
  }

  firstBlock.set(key, from);
  return from;
}

export function useOwnedTokens(
  /** Only the collections that actually need it — non-Enumerable ones. */
  collections: readonly Address[],
  owner: Address | undefined,
) {
  const client = usePublicClient();

  // Stable key: the same set in a different order is the same question.
  const key = [...collections].map((a) => a.toLowerCase()).sort().join(",");

  const query = useQuery({
    queryKey: ["owned-by-transfers", key, owner],
    enabled: client !== undefined && owner !== undefined && collections.length > 0,
    staleTime: 30_000,
    queryFn: async (): Promise<Record<string, bigint[]>> => {
      const head = await client!.getBlockNumber();
      const candidates = new Map<string, Set<string>>();
      const add = (address: string, id: bigint | string | undefined) => {
        if (id === undefined) return;
        const k = address.toLowerCase();
        const set = candidates.get(k) ?? new Set<string>();
        set.add(id.toString());
        candidates.set(k, set);
      };

      /*
        The Blind Box and Cybereator from the index (config/ownershipIndex.ts),
        one request, plus the few blocks since it last ran, so a piece received
        seconds ago still shows. Their whole history read here took ~190
        requests by 2026-12-16 and the portfolio looked stuck.

        Asked twice before giving up: one slow answer under load is not a
        reason to take a path that cannot finish (seen once in a 25-wallet
        test, 2026-12-16).
      */
      const indexed = collections.filter((c) => ownershipIndexed(c));
      const fromChain: readonly Address[] = collections.filter((c) => !ownershipIndexed(c));
      let indexAnswered = indexed.length === 0;
      for (let attempt = 0; attempt < 2 && !indexAnswered; attempt++) {
        try {
          const res = await fetch(`/api/holdings?owner=${owner!}&collections=${indexed.join(",")}`, {
            signal: AbortSignal.timeout(10_000),
          });
          if (!res.ok) continue;
          const body = (await res.json()) as { ids: Record<string, string[]>; indexedTo: string };
          for (const [address, ids] of Object.entries(body.ids)) for (const id of ids) add(address, id);
          const since = BigInt(body.indexedTo) + 1n;
          if (since <= head) {
            const recent = await client!.getLogs({
              address: indexed,
              event: TRANSFER,
              args: { to: owner! },
              fromBlock: since,
              toBlock: head,
            });
            for (const log of recent) add(log.address, log.args.tokenId);
          }
          indexAnswered = true;
        } catch {
          // Try once more, then the explorer below.
        }
      }

      /** Every token that ever arrived at the owner in `address`, from the chain's own history. */
      const readHistory = async (address: Address) => {
        const inbound = await scanLogs(client!, {
          address,
          event: TRANSFER,
          args: { to: owner! },
          fromBlock: await firstBlockOf(address, head),
        });
        for (const log of inbound) add(address, (log.args as { tokenId?: bigint }).tokenId);
      };

      /**
       * The explorer's list of what `owner` holds, kept to `addresses`.
       *
       * The backup for the indexed collections, in place of their whole
       * history: since the node's range cap fell to 1,000 blocks (2026-12-16)
       * that history is thousands of requests and never finishes in a page.
       * The explorer pages 50 at a time across every collection, so it is
       * bounded too, at `EXPLORER_PAGES`. Its answers are candidates like any
       * other and are confirmed with `ownerOf` below.
       */
      const fromExplorer = async (addresses: readonly Address[]) => {
        const want = new Set(addresses.map((a) => a.toLowerCase()));
        let next = "";
        for (let page = 0; page < EXPLORER_PAGES; page++) {
          const res = await fetch(`${deployment.explorer}/api/v2/addresses/${owner!}/nft?type=ERC-721${next}`, {
            signal: AbortSignal.timeout(10_000),
          });
          if (!res.ok) return;
          const body = (await res.json()) as {
            items?: Array<{ id?: string; token?: { address_hash?: string; address?: string } }>;
            next_page_params?: Record<string, string | number> | null;
          };
          for (const item of body.items ?? []) {
            const address = (item.token?.address_hash ?? item.token?.address ?? "").toLowerCase();
            if (want.has(address) && item.id !== undefined) add(address, item.id);
          }
          if (!body.next_page_params) return;
          next = `&${new URLSearchParams(Object.entries(body.next_page_params).map(([k, v]) => [k, String(v)])).toString()}`;
        }
      };

      await Promise.all(fromChain.map(readHistory));
      if (!indexAnswered) await fromExplorer(indexed).catch(() => undefined);

      /**
       * The logs (or the index) propose; the chain disposes.
       *
       * An arrival is not possession. Every id is checked against `ownerOf`, so
       * a token sold, burned or moved on since simply fails the check. A wrong
       * index row can therefore never show a piece the wallet does not own.
       * A check that fails is asked once more before the piece is dropped, so a
       * node's bad moment does not read as "not yours".
       */
      const ownersOf = async (list: ReadonlyArray<{ addr: string; id: bigint }>) => {
        const ask = async (part: ReadonlyArray<{ addr: string; id: bigint }>) => {
          try {
            return await client!.multicall({
              contracts: part.map((f) => ({
                address: f.addr as Address,
                abi: erc721Abi,
                functionName: "ownerOf" as const,
                args: [f.id],
              })),
              allowFailure: true,
            });
          } catch {
            return part.map(() => ({ status: "failure" as const, error: new Error("multicall failed") }));
          }
        };
        const answers: Array<{ status: string; result?: unknown }> = await ask(list);
        const failed = answers.flatMap((a, i) => (a.status === "success" ? [] : [i]));
        if (failed.length > 0) {
          const again = await ask(failed.map((i) => list[i]!));
          failed.forEach((i, j) => {
            answers[i] = again[j]!;
          });
        }
        return answers;
      };

      const confirm = async (): Promise<Record<string, bigint[]>> => {
        const flat = [...candidates.entries()].flatMap(([addr, ids]) =>
          [...ids].slice(0, MAX_PER_COLLECTION * 2).map((id) => ({ addr, id: BigInt(id) })),
        );
        if (flat.length === 0) return {};
        const checked = await ownersOf(flat);
        const out: Record<string, bigint[]> = {};
        checked.forEach((r, i) => {
          const f = flat[i];
          if (f === undefined || r.status !== "success") return;
          if ((r.result as Address).toLowerCase() !== owner!.toLowerCase()) return;
          const list = out[f.addr] ?? [];
          if (list.length < MAX_PER_COLLECTION) list.push(f.id);
          out[f.addr] = list;
        });
        return out;
      };

      let out = await confirm();

      /*
        And it cannot miss one either (owner, 2026-12-16: "it can not make
        mistake"). The chain's own count, `balanceOf`, is compared with what
        was found; any indexed collection short of it is filled from the
        explorer and checked again. Not from the whole history: at the node's
        1,000-block cap that read never finishes, and a page stuck on
        "reading" is worse than one that shows what it has confirmed.
      */
      if (indexed.length > 0) {
        const balances = await client!.multicall({
          contracts: indexed.map((address) => ({
            address,
            abi: erc721Abi,
            functionName: "balanceOf" as const,
            args: [owner!],
          })),
          allowFailure: true,
        });
        const short = indexed.filter((address, i) => {
          const b = balances[i];
          if (b?.status !== "success") return false;
          const want = (b.result as bigint) > BigInt(MAX_PER_COLLECTION) ? BigInt(MAX_PER_COLLECTION) : (b.result as bigint);
          return BigInt(out[address.toLowerCase()]?.length ?? 0) < want;
        });
        if (short.length > 0) {
          await fromExplorer(short).catch(() => undefined);
          out = await confirm();
        }
      }

      // Newest first, so a holder sees what arrived most recently at the top.
      for (const addr of Object.keys(out)) out[addr]!.sort((a, b) => (a > b ? -1 : 1));

      return out;
    },
  });

  return {
    byCollection: query.data ?? {},
    isLoading: query.isLoading,
    /** True when the lookup was needed and could not be answered at all. */
    unavailable: query.isError,
  };
}
