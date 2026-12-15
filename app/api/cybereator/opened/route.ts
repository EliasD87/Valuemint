import { NextResponse } from "next/server";
import { indexClient } from "@/lib/indexSync";
import { readOpenings } from "@/lib/cybereatorOpenings";

/**
 * Which Cybereators have been opened, for the Opened / Sealed filter.
 *
 * `GET /api/cybereator/opened` → `{ ids: ["488", …], scannedTo }`.
 *
 * The chain already says so: every opening emits `Opened(tokenId, …)` on the
 * opener contract, so the list is those logs and nothing else — no metadata
 * read per token, no guessing from a page of cards.
 *
 * "Opened" here means the opening was committed on chain. The piece's art can
 * still be Rendering for up to a minute after; the card shows whatever its
 * metadata says, and the watcher refreshes it.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The node refuses a range ending on a block it has not finished (-32014). */
const BEHIND = 3n;

export async function GET(): Promise<NextResponse> {
  try {
    const client = indexClient();
    const head = await client.getBlockNumber();
    const to = head - BEHIND;
    /*
      The same reader as the trait sets (lib/cybereatorOpenings.ts): history
      kept across deploys, only recent blocks read. This route used to walk
      every block since 10 November one request at a time, 18 s by 2026-12-15.
    */
    const ids = (await readOpenings(client as never, to)).map((o) => o.id.toString());
    return NextResponse.json(
      { ids, scannedTo: to.toString() },
      { headers: { "cache-control": "public, s-maxage=20, stale-while-revalidate=60" } },
    );
  } catch (err) {
    console.error("[cybereator] opened scan failed", err);
    return NextResponse.json({ error: "Could not read openings just now." }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
