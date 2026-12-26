import { NextResponse } from "next/server";
import { indexClient } from "@/lib/indexSync";
import { indexConfigured } from "@/lib/supabase";
import { readLiveIds } from "@/lib/ownershipIndex";
import { ownershipIndexed } from "@/config/ownershipIndex";
import { LIVE_IDS_STEP } from "@/lib/liveIds";

/**
 * `GET /api/index/tokens?collection=0x…&limit=600`
 *   → `{ ids: ["222220", …], total }`, newest first, burned pieces left out.
 *
 * Which pieces of an indexed collection exist (config/ownershipIndex.ts). The
 * collection page used to walk the explorer for this, whose list keeps every
 * opened box. 503 when the index cannot answer; the caller then falls back to
 * the explorer. A candidate list: the caller confirms each id with `ownerOf`.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const unavailable = () =>
  NextResponse.json({ error: "token index unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });

export async function GET(request: Request): Promise<NextResponse> {
  const params = new URL(request.url).searchParams;
  const collection = (params.get("collection") ?? "").toLowerCase();
  const limit = Number(params.get("limit") ?? LIVE_IDS_STEP);
  /* Whole steps only, so nobody can ask for a thousand differently sized, uncached lists. */
  if (!ownershipIndexed(collection) || !Number.isInteger(limit) || limit <= 0 || limit % LIVE_IDS_STEP !== 0) {
    return NextResponse.json({ error: `an indexed collection and a limit in steps of ${LIVE_IDS_STEP} are required` }, { status: 400 });
  }
  if (!indexConfigured()) return unavailable();

  try {
    const ids = await readLiveIds(collection, await indexClient().getBlockNumber());
    if (ids === undefined) return unavailable();
    return NextResponse.json(
      { ids: ids.slice(0, limit), total: ids.length },
      { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } },
    );
  } catch (err) {
    console.error("[index/tokens] read failed", err);
    return unavailable();
  }
}
