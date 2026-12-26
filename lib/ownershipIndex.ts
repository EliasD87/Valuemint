import "server-only";
import { numberToHex, type Hex, type PublicClient } from "viem";
import { CHUNK, CONFIRMATIONS } from "@/lib/logScan";
import { OWNERSHIP_INDEXED } from "@/config/ownershipIndex";
import { newestFirst } from "@/lib/liveIds";
import { rpc, select, selectAll, upsert } from "@/lib/supabase";

/**
 * Who owns each token of the collections in config/ownershipIndex.ts, kept by
 * the 30-second index sync (app/api/index/sync) and read by /api/holdings.
 *
 * One row per token: the `to` of its latest Transfer. Same shape as the other
 * index jobs: a cursor row in `index_cursor`, a re-read of the last few hundred
 * blocks every run so a reorg heals itself (the writes are upserts), and the
 * cursor moved only after the rows are written. A burn leaves the zero address
 * as owner, which no wallet asks for.
 */

export const OWNERS_TABLE = "token_owners";
/** "-v2" since 2026-12-16: a fresh cursor so the whole history is re-read under upsert_token_owners, correcting the rows plain upserts left stale. */
export const OWNERS_CURSOR = "token-owners-v2";

/** keccak256("Transfer(address,address,uint256)"). ERC-721 indexes all three, so its logs have four topics. */
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

/** The chunk is the node's cap, shared (lib/logScan.ts): 1,000 blocks since 2026-12-16. */
const PARALLEL = 8;
const REWIND = 300n;

/**
 * Blocks per step. Each step is read, written and committed (cursor moved)
 * before the next, so progress is saved as it goes.
 *
 * It was one 40,000-block read per run until 2026-12-16, when the first fill
 * met ~117,000 Blind Box transfers inside 8,000 blocks just past 16.16M: the
 * read and the write together outlasted the function's 60 s, the cursor never
 * moved, and every run started the same stretch again. At 3,000 blocks the
 * densest step is about 44,000 rows.
 */
const STEP_BLOCKS = 3_000n;

/** Rows written at once: this many requests in flight, each of `WRITE_ROWS` rows. */
const WRITE_STREAMS = 4;
const WRITE_ROWS = 1_000;

/**
 * Rows are written through `upsert_token_owners` (supabase/schema.sql), which
 * keeps a row's existing owner when the incoming one comes from an older
 * block. Plain upserts let a slow run's older step overwrite a newer one:
 * during the first fill on 2026-12-16 overlapping runs undid ~15,700 burns
 * (the index said 24,848 boxes owned against a supply of 9,131). With "only
 * if newer" the order of writes no longer matters: re-reads, retries and
 * overlapping runs all converge on the latest owner.
 */
async function writeOwners(rows: ReadonlyArray<{ collection: string; token_id: string; owner: string; block: number }>) {
  const batches: (typeof rows)[] = [];
  for (let i = 0; i < rows.length; i += WRITE_ROWS) batches.push(rows.slice(i, i + WRITE_ROWS));
  for (let i = 0; i < batches.length; i += WRITE_STREAMS) {
    await Promise.all(batches.slice(i, i + WRITE_STREAMS).map((batch) => rpc("upsert_token_owners", { payload: batch })));
  }
}

const FIRST_BLOCK = OWNERSHIP_INDEXED.reduce((m, c) => (c.fromBlock < m ? c.fromBlock : m), OWNERSHIP_INDEXED[0]!.fromBlock);

export interface RawLog {
  address: Hex;
  topics: Hex[];
  blockNumber: Hex;
  logIndex: Hex;
}

const topicAddress = (t: Hex) => `0x${t.slice(26)}`.toLowerCase();

/**
 * One range of transfers, split in half until the node will answer it.
 *
 * Measured 2026-12-16: a 1,000-block stretch of Blind Box mints returned more
 * than 10 MB, past what a response may carry, so the range cap alone is not
 * enough. A single block that still fails is a real error and is thrown; the
 * cursor has not moved, so the next run reads it again.
 */
async function transfersIn(client: PublicClient, from: bigint, to: bigint): Promise<RawLog[]> {
  try {
    return (await client.request({
      method: "eth_getLogs",
      params: [
        {
          address: OWNERSHIP_INDEXED.map((c) => c.address as Hex),
          fromBlock: numberToHex(from),
          toBlock: numberToHex(to),
          topics: [TRANSFER_TOPIC],
        },
      ],
    } as never)) as RawLog[];
  } catch (err) {
    if (to <= from) throw err;
    const mid = from + (to - from) / 2n;
    return [...(await transfersIn(client, from, mid)), ...(await transfersIn(client, mid + 1n, to))];
  }
}

async function transfers(client: PublicClient, from: bigint, to: bigint): Promise<RawLog[]> {
  const ranges: Array<[bigint, bigint]> = [];
  for (let f = from; f <= to; f += CHUNK) ranges.push([f, f + CHUNK - 1n > to ? to : f + CHUNK - 1n]);
  const out: RawLog[] = [];
  for (let i = 0; i < ranges.length; i += PARALLEL) {
    const batch = await Promise.all(ranges.slice(i, i + PARALLEL).map(([f, t]) => transfersIn(client, f, t)));
    for (const logs of batch) out.push(...logs);
  }
  return out;
}

/**
 * The owner of each token after these logs, in chain order: the `to` of its
 * last Transfer. One row per token, so an upsert never touches a row twice.
 * Logs that are not ERC-721 transfers (fewer than four topics) are ignored.
 */
export function latestOwners(logs: readonly RawLog[]): Map<string, { collection: string; token_id: string; owner: string; block: number }> {
  const ordered = logs
    .filter((l) => l.topics.length === 4)
    .slice()
    .sort((a, b) => {
      const byBlock = BigInt(a.blockNumber) - BigInt(b.blockNumber);
      return byBlock !== 0n ? (byBlock < 0n ? -1 : 1) : Number(BigInt(a.logIndex) - BigInt(b.logIndex));
    });
  const latest = new Map<string, { collection: string; token_id: string; owner: string; block: number }>();
  for (const l of ordered) {
    const collection = l.address.toLowerCase();
    const id = BigInt(l.topics[3]!).toString();
    latest.set(`${collection}:${id}`, { collection, token_id: id, owner: topicAddress(l.topics[2]!), block: Number(BigInt(l.blockNumber)) });
  }
  return latest;
}

export interface OwnersSyncResult {
  from: number;
  to: number;
  tokens: number;
  done: boolean;
}

/**
 * Read forward in steps until the head or `deadline` (a Date.now() value),
 * committing after each step. A step is only started before the deadline, so
 * pass one that leaves room for a dense step (~20 s) inside the function's
 * time limit.
 */
export async function syncTokenOwners(client: PublicClient, deadline: number): Promise<OwnersSyncResult> {
  const head = await client.getBlockNumber();
  const safeHead = head > CONFIRMATIONS ? head - CONFIRMATIONS : 0n;

  const [cursor] = await select<{ last_block: number }>(
    `index_cursor?name=eq.${OWNERS_CURSOR}&select=last_block&limit=1`,
  );
  const committed = cursor === undefined ? FIRST_BLOCK - 1n : BigInt(cursor.last_block);
  const rewound = committed - REWIND > FIRST_BLOCK ? committed - REWIND : FIRST_BLOCK;
  if (rewound > safeHead) return { from: Number(rewound), to: Number(committed), tokens: 0, done: true };

  let from = rewound;
  let reached = committed;
  let tokens = 0;
  while (from <= safeHead && Date.now() < deadline) {
    const to = from + STEP_BLOCKS - 1n > safeHead ? safeHead : from + STEP_BLOCKS - 1n;
    const rows = [...latestOwners(await transfers(client, from, to)).values()];
    await writeOwners(rows);
    await upsert("index_cursor", [{ name: OWNERS_CURSOR, last_block: Number(to), updated_at: new Date().toISOString() }], "name");
    tokens += rows.length;
    reached = to;
    from = to + 1n;
  }

  return { from: Number(rewound), to: Number(reached), tokens, done: reached >= safeHead };
}

/**
 * The tokens `owner` holds in `collections`, and the block the index has read
 * to. Undefined while the index is not filled to within `MAX_LAG` of the head,
 * so a half-built index never answers as if it were the truth.
 */
const MAX_LAG = 3_000n;

/** The block the index has read to, or undefined while it is too far behind to answer from. */
async function currentTo(head: bigint): Promise<bigint | undefined> {
  const [cursor] = await select<{ last_block: number }>(
    `index_cursor?name=eq.${OWNERS_CURSOR}&select=last_block&limit=1`,
  );
  if (cursor === undefined) return undefined;
  const to = BigInt(cursor.last_block);
  return head - to > MAX_LAG ? undefined : to;
}

export async function readHoldings(
  owner: string,
  collections: readonly string[],
  head: bigint,
): Promise<{ to: bigint; ids: Record<string, string[]> } | undefined> {
  const to = await currentTo(head);
  if (to === undefined) return undefined;

  const rows = await selectAll<{ collection: string; token_id: string }>(
    `${OWNERS_TABLE}?owner=eq.${owner.toLowerCase()}&collection=in.(${collections.map((c) => c.toLowerCase()).join(",")})&select=collection,token_id`,
  );
  const ids: Record<string, string[]> = {};
  for (const r of rows) (ids[r.collection] ??= []).push(r.token_id);
  return { to, ids };
}

const ZERO_ADDRESS = `0x${"0".repeat(40)}`;
const LIVE_IDS_MS = 60_000;
const liveIds = new Map<string, { at: number; ids: string[] }>();

/**
 * Every piece of a collection that still exists, newest first: the rows whose
 * latest transfer was not a burn. Kept for a minute, so asking for the next
 * stretch of a long collection does not read its nine thousand rows again.
 */
export async function readLiveIds(collection: string, head: bigint): Promise<string[] | undefined> {
  const key = collection.toLowerCase();
  const kept = liveIds.get(key);
  if (kept !== undefined && Date.now() - kept.at < LIVE_IDS_MS) return kept.ids;
  if ((await currentTo(head)) === undefined) return undefined;

  /* Ordered, because pages of an unordered read may repeat or skip rows. */
  const rows = await selectAll<{ token_id: string }>(
    `${OWNERS_TABLE}?collection=eq.${key}&owner=neq.${ZERO_ADDRESS}&select=token_id&order=token_id.asc`,
  );
  const ids = newestFirst(rows.map((r) => r.token_id));
  liveIds.set(key, { at: Date.now(), ids });
  return ids;
}
