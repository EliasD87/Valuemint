import "server-only";
import { unstable_cache } from "next/cache";
import { numberToHex, type Hex, type PublicClient } from "viem";
import { CYBEREATOR_OPENER, CYBEREATOR_TOPICS } from "@/lib/cybereator";
import { indexConfigured, select, selectAll } from "@/lib/supabase";
import { CHUNK } from "@/lib/logScan";

/**
 * Every Cybereator opening, read from the opener contract's `Opened` logs.
 *
 * `Opened(uint256 indexed tokenId, address indexed owner, uint256 openBlock,
 * uint256 openIndex, uint256 epoch)`: the chain's own record of which piece
 * was opened, and in what order. `openIndex` counts from 0 and is the same
 * number cybereator.com's gallery and metadata carry (`open_index`), checked
 * for all 268 openings on 2026-11-10.
 *
 * An opening is permanent, so what has been read is kept and each call only
 * reads the blocks since the last one.
 */

export interface Opening {
  id: bigint;
  index: number;
}

/** Before the opener's first log (block 16,733,828, 2026-11-10); nothing earlier can exist. */
export const FROM_BLOCK = 16_730_000n;

/** The index's table and its row in `index_cursor` (supabase/schema.sql, lib/cybereatorIndex.ts). */
export const OPENINGS_TABLE = "cybereator_openings";
export const OPENINGS_CURSOR = "cybereator-opened";

/** Chunk requests in flight at once. The chunk is the node's cap, shared (lib/logScan.ts). */
const PARALLEL = 8;

/** History is kept in marks this far apart (~2-3 days of blocks); only blocks after the last mark are read per call. */
const SETTLE_STEP = 200_000n;

/**
 * Blocks read again on every call, as the index job does (lib/cybereatorIndex.ts).
 *
 * A node can name a new head before it serves that block's logs. Reading each
 * block once, a server that asked in that moment never asked again: #3997 was
 * opened at block 18,627,323 and stayed "sealed" there until a restart, so its
 * holder could not sell it into an "Any opened" offer (2026-12-25). Well under
 * one chunk, so it is still one request.
 */
export const REREAD = 300n;

interface RawLog {
  topics: Hex[];
  data: Hex;
}

let known: { to: bigint; openings: Map<string, Opening> } = { to: FROM_BLOCK - 1n, openings: new Map() };
let pending: Promise<Opening[]> | undefined;

/** Decode one `Opened` log; undefined for anything malformed. */
export function decodeOpened(log: RawLog): Opening | undefined {
  const topic = log.topics[1];
  if (topic === undefined || log.data.length < 2 + 64 * 2) return undefined;
  const index = BigInt(`0x${log.data.slice(2 + 64, 2 + 128)}`);
  if (index > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
  return { id: BigInt(topic), index: Number(index) };
}

/** Openings in [from, to], read in node-sized chunks, a few at a time. */
export async function scan(client: PublicClient, from: bigint, to: bigint): Promise<Opening[]> {
  const ranges: Array<[bigint, bigint]> = [];
  for (let f = from; f <= to; f += CHUNK) ranges.push([f, f + CHUNK - 1n > to ? to : f + CHUNK - 1n]);
  const out: Opening[] = [];
  for (let i = 0; i < ranges.length; i += PARALLEL) {
    const batch = await Promise.all(
      ranges.slice(i, i + PARALLEL).map(
        ([f, t]) =>
          client.request({
            method: "eth_getLogs",
            params: [
              {
                address: CYBEREATOR_OPENER as Hex,
                fromBlock: numberToHex(f),
                toBlock: numberToHex(t),
                topics: [CYBEREATOR_TOPICS.opened],
              },
            ],
          } as never) as Promise<RawLog[]>,
      ),
    );
    for (const logs of batch) {
      for (const log of logs) {
        const o = decodeOpened(log);
        if (o !== undefined) out.push(o);
      }
    }
  }
  return out;
}

/**
 * Openings before `settled`, kept in the server cache that outlives deploys.
 *
 * Reading every block since 10 November one chunk at a time took 18 s by
 * 2026-12-15 (74 requests), and grew every day; a cold server paid it on each
 * cache miss, so the Cybereator page showed no cards for 18 s. Blocks behind a
 * settled mark never change, so they are read once per mark and kept.
 */
function settledOpenings(client: PublicClient, settled: bigint): Promise<Array<[string, number]>> {
  return unstable_cache(
    async () => (await scan(client, FROM_BLOCK, settled - 1n)).map((o): [string, number] => [o.id.toString(), o.index]),
    ["cybereator-openings", settled.toString()],
    { revalidate: false },
  )();
}

/**
 * Openings as the index holds them, and the last block it has read.
 *
 * The 30-second index job (lib/cybereatorIndex.ts) keeps the table current, so
 * a cold server answers with one database read and the few blocks since,
 * instead of reading the chain since 10 November (owner, 2026-12-15: "we can
 * not have them read onchain data for that long"). Undefined when the index
 * is not configured, not created yet or not filled yet; the caller then reads
 * the chain as before.
 */
async function indexedOpenings(): Promise<{ to: bigint; openings: Opening[] } | undefined> {
  if (!indexConfigured()) return undefined;
  try {
    const [cursor] = await select<{ last_block: number }>(`index_cursor?name=eq.${OPENINGS_CURSOR}&select=last_block&limit=1`);
    if (cursor === undefined) return undefined;
    const rows = await selectAll<{ token_id: string; open_index: number }>(`${OPENINGS_TABLE}?select=token_id,open_index&order=open_index.asc`);
    return { to: BigInt(cursor.last_block), openings: rows.map((r) => ({ id: BigInt(r.token_id), index: r.open_index })) };
  } catch (err) {
    console.error("[cybereator] index read failed, reading the chain", err);
    return undefined;
  }
}

/** Where to resume after having read up to `to`: a little before it, never before the first opening. */
export function rereadFrom(to: bigint): bigint {
  const from = to + 1n - REREAD;
  return from > FROM_BLOCK ? from : FROM_BLOCK;
}

/**
 * All openings up to `toBlock`. Pass a block a few behind the head: the node
 * refuses a range that ends on a block it has not finished (-32014).
 */
export function readOpenings(client: PublicClient, toBlock: bigint): Promise<Opening[]> {
  pending ??= (async () => {
    try {
      const openings = new Map(known.openings);
      let from = rereadFrom(known.to);
      /* A cold server starts from the index, or failing that the kept history, never from 10 November. */
      const indexed = known.openings.size === 0 ? await indexedOpenings() : undefined;
      if (indexed !== undefined && indexed.to >= FROM_BLOCK) {
        for (const o of indexed.openings) openings.set(o.id.toString(), o);
        from = rereadFrom(indexed.to);
      } else if (known.openings.size === 0) {
        const settled = (toBlock / SETTLE_STEP) * SETTLE_STEP;
        if (settled > FROM_BLOCK) {
          for (const [id, index] of await settledOpenings(client, settled)) openings.set(id, { id: BigInt(id), index });
          from = settled;
        }
      }
      if (from <= toBlock) for (const o of await scan(client, from, toBlock)) openings.set(o.id.toString(), o);
      if (toBlock > known.to) known = { to: toBlock, openings };
      return [...known.openings.values()];
    } finally {
      pending = undefined;
    }
  })();
  return pending;
}
