import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicClient } from "viem";
import { SEAPORT_FROM_BLOCK } from "@/config/seaport";
import { floorSnapshotDue, syncSeaport } from "@/lib/indexSync";
import { buildListing } from "@/lib/seaport";

/**
 * The floor snapshot was three of every sync run's four database requests,
 * every thirty seconds. It now runs in the first minute of every ten.
 */
describe("floorSnapshotDue", () => {
  const at = (minute: number, second = 0) => new Date(Date.UTC(2026, 8, 30, 7, minute, second));

  it("is due in the first minute of every ten", () => {
    for (const minute of [0, 10, 20, 30, 40, 50]) {
      expect(floorSnapshotDue(at(minute))).toBe(true);
      expect(floorSnapshotDue(at(minute, 59))).toBe(true);
    }
  });

  it("is not due in any other minute", () => {
    const due = Array.from({ length: 60 }, (_, m) => m).filter((m) => floorSnapshotDue(at(m)));
    expect(due).toEqual([0, 10, 20, 30, 40, 50]);
  });

  it("still lands at least once in every hour, so no hourly bucket is skipped", () => {
    for (let hour = 0; hour < 24; hour++) {
      const minutes = Array.from({ length: 60 }, (_, m) => new Date(Date.UTC(2026, 8, 30, hour, m)));
      expect(minutes.some(floorSnapshotDue)).toBe(true);
    }
  });
});

/**
 * The attack itself: `validate()` takes any uint256 end time, and one order
 * ending at 2^256 - 1 made every sync from then on fail before its cursor moved.
 */
describe("syncSeaport, with an order no database can hold", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("indexes the honest order beside it and moves on", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 7, 5), toFake: ["Date"] }); // no floor snapshot due
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_KEY", "test-key");

    const written: Record<string, Array<Record<string, unknown>>> = {};
    const fits = (n: unknown) => n === undefined || Number.isSafeInteger(n);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        if (init.method === "GET") return Response.json([]);
        const rows = JSON.parse(String(init.body)) as Array<Record<string, unknown>>;
        /** Also refuses one history row outright, for the case nobody foresaw. */
        if (rows.some((r) => !fits(r.end_time) || !fits(r.start_time) || r.log_index === 1)) {
          return new Response('{"code":"22P02","message":"invalid input syntax for type bigint"}', { status: 400 });
        }
        (written[new URL(url).pathname.split("/").at(-1)!] ??= []).push(...rows);
        return new Response(null, { status: 201 });
      }),
    );

    const honest = buildListing({
      seller: "0x1111111111111111111111111111111111111111",
      collection: "0x5Fadc59297e86aceA20Bff519aea0f9651Cdc90B",
      tokenId: 1n,
      priceWei: 10n ** 18n,
    });
    const hash = (n: number) => `0x${String(n).padStart(64, "0")}`;
    const log = (n: number, orderParameters: typeof honest) => ({
      args: { orderHash: hash(n), orderParameters },
      blockNumber: SEAPORT_FROM_BLOCK + 1n,
      transactionHash: hash(99),
      logIndex: n,
    });
    let asked = false;
    const client = {
      getBlockNumber: async () => SEAPORT_FROM_BLOCK + 200n,
      getLogs: async ({ event }: { event: { name: string } }) => {
        if (event.name !== "OrderValidated" || asked) return [];
        asked = true;
        return [log(1, { ...honest, endTime: 2n ** 256n - 1n }), log(2, honest)];
      },
    } as unknown as PublicClient;

    const result = await syncSeaport(client);

    expect(written.orders?.map((r) => r.order_hash)).toEqual([hash(2)]);
    expect(written.events?.map((r) => r.log_index)).toEqual([2]);
    expect(result.quarantined).toBe(1);
    expect(written.index_cursor?.[0]?.last_block).toBe(result.to);
    expect(result.done).toBe(true);
  });
});
