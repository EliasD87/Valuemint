import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { indexClient } from "@/lib/indexSync";
import { indexConfigured } from "@/lib/supabase";
import { readHoldings } from "@/lib/ownershipIndex";
import { ownershipIndexed } from "@/config/ownershipIndex";

/**
 * `GET /api/holdings?owner=0x…&collections=0x…,0x…`
 *   → `{ ids: { [collection]: ["123", …] }, indexedTo }`
 *
 * Which tokens a wallet holds in the collections the index tracks
 * (config/ownershipIndex.ts), from one database read. The portfolio used to
 * read each collection's whole Transfer history in the browser for this.
 *
 * 503 when the index cannot answer (not configured, not filled yet, behind):
 * the caller then reads the chain as before. The answer is a candidate list;
 * the caller still confirms each id with `ownerOf`.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const unavailable = () =>
  NextResponse.json({ error: "holdings index unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });

export async function GET(request: Request): Promise<NextResponse> {
  const params = new URL(request.url).searchParams;
  const owner = params.get("owner") ?? "";
  const collections = (params.get("collections") ?? "").split(",").filter(Boolean);
  if (!isAddress(owner) || collections.length === 0 || collections.length > 10 || !collections.every((c) => isAddress(c) && ownershipIndexed(c))) {
    return NextResponse.json({ error: "owner and up to 10 indexed collections are required" }, { status: 400 });
  }
  if (!indexConfigured()) return unavailable();

  try {
    const head = await indexClient().getBlockNumber();
    const held = await readHoldings(owner, collections, head);
    if (held === undefined) return unavailable();
    return NextResponse.json(
      { ids: held.ids, indexedTo: held.to.toString() },
      { headers: { "cache-control": "public, s-maxage=10, stale-while-revalidate=30" } },
    );
  } catch (err) {
    console.error("[holdings] read failed", err);
    return unavailable();
  }
}
