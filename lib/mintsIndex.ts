import "server-only";
import { numberToHex, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { CHUNK, CONFIRMATIONS } from "@/lib/logScan";
import { firstBlockOf, mintedHere, type Minters } from "@/lib/minters";
import { select, selectAll, upsert } from "@/lib/supabase";

/**
 * Every mint on ValueMint's own collections, kept by the 30-second index sync
 * (app/api/index/sync) and read by /api/stats/minters.
 *
 * The stats route used to read every collection's mint history on request.
 * When the node's range cap fell to 1,000 blocks (2026-12-16) that walk could
 * no longer finish inside the function's 60 s and the route answered 504
 * every time.
 *
 * One row per minted token, (collection, token_id) → minter and block. A mint
 * never changes, so writes are plain idempotent upserts and their order does
 * not matter. Each collection keeps its own cursor (`mints:<address>` in
 * `index_cursor`): a collection created or named later is read from its own
 * start without holding the others back, and once every cursor reaches the
 * head they move together in one request per run.
 */

export const MINTS_TABLE = "mints";
const CURSOR_PREFIX = "mints:";

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const ZERO_TOPIC = `0x${"0".repeat(64)}` as Hex;

/** Blocks per step: twenty requests at the node's 1,000-block cap. */
const STEP_BLOCKS = 20_000n;
const PARALLEL = 8;
const REWIND = 300n;

interface RawLog {
  address: Hex;
  topics: Hex[];
  blockNumber: Hex;
}

/** One range of mints, split in half until the node will answer it. */
async function mintsIn(client: PublicClient, addresses: readonly Address[], from: bigint, to: bigint): Promise<RawLog[]> {
  try {
    return (await client.request({
      method: "eth_getLogs",
      params: [{ address: addresses, fromBlock: numberToHex(from), toBlock: numberToHex(to), topics: [TRANSFER_TOPIC, ZERO_TOPIC] }],
    } as never)) as RawLog[];
  } catch (err) {
    if (to <= from) throw err;
    const mid = from + (to - from) / 2n;
    return [...(await mintsIn(client, addresses, from, mid)), ...(await mintsIn(client, addresses, mid + 1n, to))];
  }
}

export async function mintsOver(client: PublicClient, addresses: readonly Address[], from: bigint, to: bigint): Promise<RawLog[]> {
  const ranges: Array<[bigint, bigint]> = [];
  for (let f = from; f <= to; f += CHUNK) ranges.push([f, f + CHUNK - 1n > to ? to : f + CHUNK - 1n]);
  const out: RawLog[] = [];
  for (let i = 0; i < ranges.length; i += PARALLEL) {
    const batch = await Promise.all(ranges.slice(i, i + PARALLEL).map(([f, t]) => mintsIn(client, addresses, f, t)));
    for (const logs of batch) out.push(...logs);
  }
  return out;
}

export interface MintsSyncResult {
  collections: number;
  mints: number;
  behind: number;
  done: boolean;
}

/** Read forward, a step at a time, until every collection reaches the head or `deadline`. */
export async function syncMints(client: PublicClient, deadline: number): Promise<MintsSyncResult> {
  const head = await client.getBlockNumber();
  const safeHead = head > CONFIRMATIONS ? head - CONFIRMATIONS : 0n;
  const collections = await mintedHere();

  const rows = await select<{ name: string; last_block: number }>(
    `index_cursor?name=like.${encodeURIComponent(`${CURSOR_PREFIX}*`)}&select=name,last_block`,
  );
  const stored = new Map(rows.map((r) => [r.name.slice(CURSOR_PREFIX.length), BigInt(r.last_block)]));

  /* Where each collection stands; a new one starts just before its own first block. */
  const cursor = new Map<string, bigint>();
  for (const c of collections) {
    const key = c.address.toLowerCase();
    const known = stored.get(key);
    if (known !== undefined) {
      cursor.set(key, known > REWIND ? known - REWIND : 0n);
    } else {
      cursor.set(key, (await firstBlockOf(c, head)) - 1n);
    }
  }

  let mints = 0;
  while (Date.now() < deadline) {
    const pending = collections.filter((c) => cursor.get(c.address.toLowerCase())! < safeHead);
    if (pending.length === 0) break;

    /*
      The furthest behind go first, and every collection this step will pass
      joins it: re-reading a few blocks a collection already has is harmless
      (the writes are idempotent), while reading each from its own start
      would repeat the shared history once per collection. So the history is
      read once, and a newer collection joins as the read reaches it.
    */
    const low = pending.reduce((m, c) => {
      const at = cursor.get(c.address.toLowerCase())!;
      return at < m ? at : m;
    }, safeHead);
    const group = pending.filter((c) => cursor.get(c.address.toLowerCase())! < low + STEP_BLOCKS).map((c) => c.address);
    const from = low + 1n;
    const to = from + STEP_BLOCKS - 1n > safeHead ? safeHead : from + STEP_BLOCKS - 1n;

    const latest = new Map<string, { collection: string; token_id: string; minter: string; block: number }>();
    for (const log of await mintsOver(client, group, from, to)) {
      if (log.topics.length !== 4) continue;
      const collection = log.address.toLowerCase();
      const id = BigInt(log.topics[3]!).toString();
      latest.set(`${collection}:${id}`, {
        collection,
        token_id: id,
        minter: `0x${log.topics[2]!.slice(26)}`.toLowerCase(),
        block: Number(BigInt(log.blockNumber)),
      });
    }
    const at = new Date().toISOString();
    await upsert(MINTS_TABLE, [...latest.values()].map((r) => ({ ...r, updated_at: at })), "collection,token_id");
    await upsert(
      "index_cursor",
      group.map((a) => ({ name: `${CURSOR_PREFIX}${a.toLowerCase()}`, last_block: Number(to), updated_at: at })),
      "name",
    );
    for (const a of group) cursor.set(a.toLowerCase(), to);
    mints += latest.size;
  }

  const behind = collections.reduce((m, c) => {
    const gap = Number(safeHead - cursor.get(c.address.toLowerCase())!);
    return gap > m ? gap : m;
  }, 0);
  return { collections: collections.length, mints, behind, done: behind === 0 };
}

/**
 * Every wallet that minted, with the block of its latest mint, from the index.
 * Undefined when the index has not been filled (no cursor yet), so the caller
 * can say "not ready" rather than show a count that is only partly read.
 */
export async function mintersFromIndex(head: bigint): Promise<Minters | undefined> {
  const collections = await mintedHere();
  if (collections.length === 0) return { minters: [], collections: 0, head: Number(head) };
  const keys = collections.map((c) => c.address.toLowerCase());

  const cursors = await select<{ name: string; last_block: number }>(
    `index_cursor?name=like.${encodeURIComponent(`${CURSOR_PREFIX}*`)}&select=name,last_block`,
  );
  const read = new Map(cursors.map((r) => [r.name.slice(CURSOR_PREFIX.length), BigInt(r.last_block)]));
  /* Every collection must be read to within an hour of the head, or the count is partial. */
  if (keys.some((k) => read.get(k) === undefined || head - read.get(k)! > 1_800n)) return undefined;

  const rows = await selectAll<{ minter: string; block: number }>(
    `${MINTS_TABLE}?collection=in.(${keys.join(",")})&select=minter,block`,
  );
  const latest = new Map<string, number>();
  for (const r of rows) {
    if (r.minter === zeroAddress) continue;
    if ((latest.get(r.minter) ?? -1) < r.block) latest.set(r.minter, r.block);
  }
  return { minters: [...latest.entries()], collections: collections.length, head: Number(head) };
}
