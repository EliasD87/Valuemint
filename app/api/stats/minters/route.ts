import { NextResponse } from "next/server";
import { mintersOnValueMint } from "@/lib/minters";
import { mintersFromIndex } from "@/lib/mintsIndex";
import { indexClient } from "@/lib/indexSync";
import { indexConfigured } from "@/lib/supabase";

/**
 * GET /api/stats/minters
 *   → { minters: [[wallet, latestMintBlock]…], collections, head }
 *
 * Wallets that have minted on ValueMint (see lib/minters.ts), for the stats
 * page's wallet count. Its own request so /stats never waits on it, and cached
 * at the edge: ten minutes fresh, then served stale while it refreshes, so a
 * visitor almost never pays for the chain scan.
 */

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  try {
    /*
      From the index (lib/mintsIndex.ts) wherever there is one. The chain walk
      below is kept only for a build without a database: since the node's
      1,000-block cap (2026-12-16) it cannot finish inside this function.
    */
    if (indexConfigured()) {
      const body = await mintersFromIndex(await indexClient().getBlockNumber());
      if (body === undefined) {
        return NextResponse.json(
          { error: "Mints are still being read. Try again in a few minutes." },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
      return NextResponse.json(body, {
        headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400" },
      });
    }
    const body = await mintersOnValueMint();
    return NextResponse.json(body, {
      headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400" },
    });
  } catch (err) {
    console.error("[minters] failed", err);
    return NextResponse.json({ error: "Could not read mints just now." }, { status: 503 });
  }
}
