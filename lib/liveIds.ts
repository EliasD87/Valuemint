/**
 * Gather token ids that really exist, from sources that may name ones that do not.
 *
 * The Blind Box is why this walks on (2026-12-26). Its collection page took the
 * explorer's newest 120 ids, kept the ones that answer `ownerOf`, and read "got
 * fewer than I asked for" as "that is all of them". Opening a box burns it, so
 * of those 120 only 36 still existed: the page showed 45 of 8,932 and took the
 * button away. A short batch says nothing about the end; only a source with
 * nothing left does.
 */

/** The next batch of ids to consider, or undefined when there are no more. */
export type IdSource = () => Promise<readonly bigint[] | undefined>;

export async function collectLive(
  sources: readonly IdSource[],
  /** Which of these exist on chain, in the same order. */
  alive: (ids: readonly bigint[]) => Promise<readonly boolean[]>,
  limit: number,
  /** Ids the caller has no use for: never checked, never counted. */
  skip?: ReadonlySet<string>,
): Promise<bigint[]> {
  const seen = new Set<string>(skip);
  const out: bigint[] = [];
  for (const next of sources) {
    while (out.length < limit) {
      const batch = await next();
      if (batch === undefined) break;
      const fresh = batch.filter((id) => !seen.has(id.toString()) && seen.add(id.toString()));
      if (fresh.length === 0) continue;
      const ok = await alive(fresh);
      fresh.forEach((id, i) => {
        if (ok[i] === true) out.push(id);
      });
    }
  }
  return out.slice(0, limit);
}

/** A list already in hand, given out `size` at a time. */
export function fromList(ids: readonly bigint[], size: number): IdSource {
  let at = 0;
  return async () => {
    if (at >= ids.length) return undefined;
    const batch = ids.slice(at, at + size);
    at += size;
    return batch;
  };
}

/** How many ids one request to /api/index/tokens asks for: a few sizes, so visitors share cached answers. */
export const LIVE_IDS_STEP = 600;

/** Newest first. Ids are stored as text, where "9999" sorts above "222220". */
export const newestFirst = (ids: readonly string[]): string[] =>
  ids.map(BigInt).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0)).map(String);
