import "server-only";
import type { PublicClient } from "viem";
import { CONFIRMATIONS } from "@/lib/logScan";
import { FROM_BLOCK, OPENINGS_CURSOR, OPENINGS_TABLE, scan } from "@/lib/cybereatorOpenings";
import { select, upsert } from "@/lib/supabase";

/**
 * Cybereator openings into the index, as part of the 30-second sync
 * (app/api/index/sync, called by pg_cron).
 *
 * The site used to find which pieces are opened by reading every `Opened` log
 * since 10 November on each cold request: 18 s by 2026-12-15, and growing. Now
 * this job reads only the blocks since its last run into `cybereator_openings`,
 * and lib/cybereatorOpenings.ts answers from the table.
 *
 * Same shape as the Seaport sync: a cursor row in `index_cursor`, a re-read
 * of the last few hundred blocks every run so a reorg heals itself (the writes
 * are upserts), and the cursor moved only after the rows are written.
 */

/** Re-read on every run; more than `CONFIRMATIONS`, which bounds what can still move. */
const REWIND = 300n;

/** One run covers at most this many blocks, so the first fill is a few ordinary runs. */
const MAX_BLOCKS_PER_RUN = 400_000n;

export interface OpeningsSyncResult {
  from: number;
  to: number;
  openings: number;
  done: boolean;
}

export async function syncCybereatorOpenings(client: PublicClient): Promise<OpeningsSyncResult> {
  const head = await client.getBlockNumber();
  const safeHead = head > CONFIRMATIONS ? head - CONFIRMATIONS : 0n;

  const [cursor] = await select<{ last_block: number }>(
    `index_cursor?name=eq.${OPENINGS_CURSOR}&select=last_block&limit=1`,
  );
  const committed = cursor === undefined ? FROM_BLOCK - 1n : BigInt(cursor.last_block);
  const rewound = committed - REWIND > FROM_BLOCK ? committed - REWIND : FROM_BLOCK;
  const capped = rewound + MAX_BLOCKS_PER_RUN - 1n;
  const to = capped > safeHead ? safeHead : capped;
  if (rewound > to) return { from: Number(rewound), to: Number(committed), openings: 0, done: true };

  const found = await scan(client, rewound, to);
  const at = new Date().toISOString();
  await upsert(
    OPENINGS_TABLE,
    found.map((o) => ({ token_id: o.id.toString(), open_index: o.index, updated_at: at })),
    "token_id",
  );
  await upsert("index_cursor", [{ name: OPENINGS_CURSOR, last_block: Number(to), updated_at: at }], "name");

  return { from: Number(rewound), to: Number(to), openings: found.length, done: to >= safeHead };
}
