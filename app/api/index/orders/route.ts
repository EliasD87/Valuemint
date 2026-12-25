import { NextResponse, after } from "next/server";
import { indexConfigured, select, selectAll } from "@/lib/supabase";
import { fairOrders, ownOrders, type OrderRowOut } from "@/lib/orderFeed";
import { CURSOR, indexClient } from "@/lib/indexSync";
import { healIfCold } from "@/lib/indexHeal";
import { decodeParams } from "@/lib/indexRows";
import { checkOrders, type CheckTarget, type WireChecks } from "@/lib/orderChecks";
import { readOrder } from "@/lib/seaport";
import { isAddress, type Hex } from "viem";

/**
 * The order book, without making the visitor scan for it.
 *
 * `GET /api/index/orders` → the same `OrderValidated` events a browser used to
 * walk eleven `eth_getLogs` to collect, and which grows by about two more
 * requests a day for as long as the chain keeps mining.
 *
 * ---
 *
 * **This route replaces the scan and nothing else.** It hands back order
 * parameters and block numbers — no prices, no fillability, no opinion about
 * whether an order is any good. The client still asks Seaport `getOrderStatus`
 * for every one of them, still reads `ownerOf` and the approval, still derives
 * the price from the parameters with `readOrder`. So an index that is wrong,
 * stale, or replaced by an attacker can only ever cause an order to be *shown*
 * or *missed*, never mispriced and never filled on worse terms than the wallet
 * displays.
 *
 * That is the whole reason it is safe to put a database in front of a
 * marketplace: the database is not permitted an opinion about anything that
 * settles.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * How long the chain gets to answer before the book goes out without its
 * checks. A miss here only costs the head start: the browser asks the same
 * questions itself, exactly as it did before the server did.
 */
const CHECK_BUDGET_MS = 8_000;

/**
 * The book's status and fillability answers, read once here instead of by
 * every visitor (lib/orderChecks.ts). Undefined when the chain was slow or
 * refused, which the client reads as "ask for yourself".
 */
async function checksFor(rows: OrderRowOut[]): Promise<WireChecks | undefined> {
  const targets: CheckTarget[] = [];
  for (const row of rows) {
    try {
      const params = decodeParams(row.params);
      const read = readOrder(params);
      if (read !== undefined) targets.push({ hash: row.order_hash as Hex, params, read });
    } catch {
      /* A row this build cannot decode is a row it does not price, here as in the browser. */
    }
  }
  if (targets.length === 0) return undefined;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), CHECK_BUDGET_MS);
  });
  try {
    return await Promise.race([checkOrders(indexClient(), targets), timeout]);
  } catch (err) {
    console.warn("[index] order checks failed; sending the book without them", err);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

const wire = (rows: OrderRowOut[]) =>
  rows.map((o) => ({ hash: o.order_hash, params: o.params, blockNumber: o.block_number }));

interface CounterRowOut {
  offerer: string;
  voided_after_block: number;
}

interface CursorRowOut {
  last_block: number;
  updated_at: string;
}

export async function GET(request: Request): Promise<NextResponse> {
  /**
   * Not an error. A build with no index reads the chain, which is what the
   * site did before this route existed and what it will do again the moment
   * anyone unsets the variable. 503 rather than 200-with-empty so a caller
   * cannot mistake "no index" for "no orders" — that mistake would render an
   * empty market over a full order book.
   */
  if (!indexConfigured()) {
    return NextResponse.json({ error: "index not configured" }, { status: 503 });
  }

  /**
   * `?maker=0x…`: one wallet's own live orders, whatever the shared feed had
   * room for. The page asks only when that feed says it was cut, so a flood can
   * never hide a person's listings from them, or their bids from the WSOSO
   * allowance sum `useOwnOfferExposure` builds out of them.
   */
  const maker = new URL(request.url).searchParams.get("maker");
  if (maker !== null) {
    if (!isAddress(maker, { strict: false })) {
      return NextResponse.json({ error: "maker must be an address" }, { status: 400 });
    }
    try {
      const own = await ownOrders(maker);
      return NextResponse.json(
        { orders: wire(own.rows), truncated: own.truncated },
        { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } },
      );
    } catch (err) {
      console.error("[index] own orders failed", err);
      return NextResponse.json({ error: "index unavailable" }, { status: 502 });
    }
  }

  try {
    const [{ rows: orders, truncated }, counters, cursor] = await Promise.all([
      fairOrders(),
      selectAll<CounterRowOut>(`counters?select=offerer,voided_after_block`),
      select<CursorRowOut>(`index_cursor?name=eq.${CURSOR}&select=last_block,updated_at&limit=1`),
    ]);

    const head = cursor[0];
    const checks = await checksFor(orders);

    /**
     * If the cursor has gone cold, this read repairs it.
     *
     * `after` runs once the response has been sent, so nothing here is on the
     * path of the request that triggered it — and the edge cache above means
     * the origin sees this route roughly four times a minute however busy the
     * site is, which is the rate limit on how often it can fire.
     *
     * The scheduler stays the primary way the index advances. This exists
     * because on 2026-09-22 the scheduler stopped for four and three quarter
     * hours and the only symptom was the site being slower, which nobody can
     * be expected to spot. See lib/indexHeal.ts.
     */
    after(() => healIfCold(head?.updated_at ?? null));

    return NextResponse.json(
      {
        orders: wire(orders),
        /** More live orders exist than are here, so a wallet should ask for its own. */
        truncated,
        counters: counters.map((c) => ({
          offerer: c.offerer,
          blockNumber: c.voided_after_block,
        })),
        /**
         * When the reader last committed, so the client can decide for itself
         * whether to trust this.
         *
         * A timestamp rather than a block lag, because the alternative costs an
         * `eth_blockNumber` on the server to have anything to compare against —
         * and the client is about to talk to the chain regardless. Wall clock is
         * free and answers the only question that matters: has the reader
         * stopped?
         */
        indexedBlock: head?.last_block ?? 0,
        indexedAt: head?.updated_at ?? null,
        /** When this copy was built, so the client measures lag by server clocks (lib/indexLag.ts). */
        servedAt: new Date().toISOString(),
        /**
         * Each order's status and fillability as the chain answered just now,
         * so a page can draw before its own reads land. A head start only:
         * the browser re-asks and its answers win (lib/orderChecks.ts).
         */
        ...(checks === undefined ? {} : { checks }),
      },
      {
        headers: {
          /**
           * A minute at the edge, and five of serving the old copy while a new
           * one is fetched (2026-10-18; it was 15s/60s). Every miss reads the
           * whole book from Supabase, and those reads were most of the free
           * plan's 5 GB monthly egress. A listing still faces Seaport before
           * anyone can act on it, so a minute-old copy costs a rejected check
           * at worst, never a wrong trade.
           */
          "cache-control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      },
    );
  } catch (err) {
    console.error("[index] orders failed", err);
    /**
     * 502 rather than an empty list, for the same reason as the 503 above: the
     * client must be able to tell "the index is down" from "nobody is selling
     * anything", because only one of those means fall back to the chain.
     */
    return NextResponse.json({ error: "index unavailable" }, { status: 502 });
  }
}
