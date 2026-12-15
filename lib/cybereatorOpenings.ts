import "server-only";
import { unstable_cache } from "next/cache";
import { numberToHex, type Hex, type PublicClient } from "viem";
import { CYBEREATOR_OPENER, CYBEREATOR_TOPICS } from "@/lib/cybereator";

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
const FROM_BLOCK = 16_730_000n;

/** Under the node's measured ~29,800-block cap per request. */
const CHUNK = 20_000n;

/** Chunk requests in flight at once. */
const PARALLEL = 6;

/** History is kept in marks this far apart (~2-3 days of blocks); only blocks after the last mark are read per call. */
const SETTLE_STEP = 200_000n;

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
async function scan(client: PublicClient, from: bigint, to: bigint): Promise<Opening[]> {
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
 * All openings up to `toBlock`. Pass a block a few behind the head: the node
 * refuses a range that ends on a block it has not finished (-32014).
 */
export function readOpenings(client: PublicClient, toBlock: bigint): Promise<Opening[]> {
  pending ??= (async () => {
    try {
      const openings = new Map(known.openings);
      let from = known.to + 1n;
      /* A cold server starts from the kept history, not from 10 November. */
      if (known.openings.size === 0) {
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
