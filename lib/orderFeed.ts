import "server-only";
import { selectAll, SupabaseError } from "@/lib/supabase";
import { fairSelection, MAX_CANDIDATE_ORDERS } from "@/lib/orderBook";
import type { JsonOrderParameters } from "@/lib/indexRows";

/**
 * What /api/index/orders sends: the shared order feed, and one wallet's own.
 * Out here rather than in the route so the selection can be tested.
 */

/**
 * The most orders one response may carry. `validate()` is permissionless and
 * costs a fraction of a cent, so the set is attacker-controlled; the same
 * number the browser is willing to check.
 */
export const MAX_ORDERS = MAX_CANDIDATE_ORDERS;

/** Rows read before choosing, while `fair_live_orders` is not in the database. */
const FALLBACK_READ = 20_000;

export interface OrderRowOut {
  order_hash: string;
  params: JsonOrderParameters;
  block_number: number;
}

export interface OrderFeed {
  rows: OrderRowOut[];
  /** There were more live orders than this carries. */
  truncated: boolean;
}

const COLUMNS = "select=order_hash,params,block_number";

/** PostgREST's answer when a view is not in the schema (yet), or is there but not granted to the server. */
const missingView = (err: unknown) => err instanceof SupabaseError && /PGRST205|42P01|42501/.test(err.detail);

/** One row past the cap is read, which is how a full feed knows it was cut. */
const capped = (rows: OrderRowOut[]): OrderFeed => ({
  rows: rows.slice(0, MAX_ORDERS),
  truncated: rows.length > MAX_ORDERS,
});

/**
 * Live orders only, by turns: every wallet's newest before anybody's second.
 *
 * It used to be every open row, expired and voided ones included, newest first
 * and cut at 2,000, so 2,000 junk orders hid every real listing. The database
 * does the choosing. Until that view exists this reads the newest live orders
 * and applies the same rule here, which protects against a smaller flood.
 */
export async function fairOrders(): Promise<OrderFeed> {
  try {
    return capped(
      await selectAll<OrderRowOut>(
        `fair_live_orders?${COLUMNS}&order=maker_rank.asc,block_number.desc,order_hash.asc`,
        1000,
        MAX_ORDERS + 1,
      ),
    );
  } catch (err) {
    if (!missingView(err)) throw err;
  }

  const recent = await selectAll<OrderRowOut>(
    `live_orders?${COLUMNS}&order=block_number.desc,order_hash.asc`,
    1000,
    FALLBACK_READ,
  );
  const rows = fairSelection(recent, (r) => r.params.offerer, (r) => BigInt(r.block_number), MAX_ORDERS);
  return { rows, truncated: rows.length < recent.length };
}

/** One wallet's own live orders, newest first. */
export async function ownOrders(maker: `0x${string}`): Promise<OrderFeed> {
  return capped(
    await selectAll<OrderRowOut>(
      `live_orders?${COLUMNS}&offerer=eq.${maker.toLowerCase()}&order=block_number.desc,order_hash.asc`,
      1000,
      MAX_ORDERS + 1,
    ),
  );
}
