/**
 * How much of the chain a visitor's browser may read to cover for our index.
 *
 * It used to be all of it: from Seaport's first block, whenever one request to
 * the index failed. That was a few hundred requests when a node answered 29,800
 * blocks at a time. Since 2026-12-16 it answers 1,000, and by 2026-12-27 the
 * same fallback was about 17,000 reads, each with a CORS preflight. One failed
 * request on a slow line started it, and it starved the line of everything
 * else, the next try at the index included (owner's screenshot: 607 requests).
 *
 * So: a request that fails is asked again (`indexRetryDelay`), what is already
 * on screen stays, and the browser reads only the blocks since the index last
 * ran, never more than this many.
 */
export const BROWSER_SCAN_BLOCKS = 30_000n;

/** Where a browser's read starts: just after the index, within the limit, never before `deployedAt`. */
export function browserScanFrom(head: bigint, indexedBlock: bigint | undefined, deployedAt: bigint): bigint {
  const oldest = head > BROWSER_SCAN_BLOCKS ? head - BROWSER_SCAN_BLOCKS : 0n;
  const after = indexedBlock === undefined ? oldest : indexedBlock + 1n;
  const from = after > oldest ? after : oldest;
  return from > deployedAt ? from : deployedAt;
}

/** Does a read from there reach back to where the index stopped? If not, something in between is missing. */
export function scanCoversGap(head: bigint, indexedBlock: bigint | undefined): boolean {
  return indexedBlock !== undefined && head - indexedBlock <= BROWSER_SCAN_BLOCKS;
}

/** The index is asked this many times more before a page says it cannot reach it. */
export const INDEX_RETRIES = 4;
export const indexRetryDelay = (attempt: number) => Math.min(1_000 * 2 ** attempt, 8_000);

/** A slow line needs a while for 100 KB; a dead connection must still end. */
export const INDEX_TIMEOUT_MS = 45_000;
