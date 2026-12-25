import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fairOrders, MAX_ORDERS, ownOrders } from "./orderFeed";

/**
 * The feed against a stand-in PostgREST holding `live_orders` and, when
 * `viewDeployed`, `fair_live_orders` ranked the way supabase/schema.sql does.
 * Newest first and cut at 2,000, one cheap flood hid every genuine listing.
 */

interface Row {
  order_hash: string;
  params: { offerer: string };
  block_number: number;
}

let live: Row[] = [];
let viewDeployed = true;
let served = 0;
let next = 0;

const row = (offerer: string, block: number): Row => ({
  order_hash: `0x${(next++).toString(16).padStart(64, "0")}`,
  params: { offerer },
  block_number: block,
});

const newest = (a: Row, b: Row) => b.block_number - a.block_number || (a.order_hash < b.order_hash ? -1 : 1);

function answer(url: URL): Response {
  const q = url.searchParams;
  const table = url.pathname.split("/").at(-1);
  let rows = [...live].sort(newest);

  if (table === "fair_live_orders") {
    if (!viewDeployed) return new Response('{"code":"PGRST205","message":"Could not find the table"}', { status: 404 });
    const seen = new Map<string, number>();
    const rank = new Map(
      rows.map((r) => {
        const n = (seen.get(r.params.offerer) ?? 0) + 1;
        seen.set(r.params.offerer, n);
        return [r, n];
      }),
    );
    rows.sort((a, b) => rank.get(a)! - rank.get(b)! || newest(a, b));
  } else {
    const who = q.get("offerer")?.replace("eq.", "");
    if (who !== undefined) rows = rows.filter((r) => r.params.offerer === who);
  }

  const offset = Number(q.get("offset"));
  const page = rows.slice(offset, offset + Math.min(Number(q.get("limit")), 1000));
  served += page.length;
  return Response.json(page);
}

beforeEach(() => {
  live = [];
  viewDeployed = true;
  served = 0;
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_KEY", "test-key");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => answer(new URL(url))));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each([
  ["with the view", true],
  ["before the view exists", false],
])("fairOrders, %s", (_name, deployed) => {
  beforeEach(() => {
    viewDeployed = deployed;
  });

  it("keeps older real listings through a flood", async () => {
    const real = Array.from({ length: 300 }, (_, i) => row(`0xreal${i}`, i));
    live = [...real, ...Array.from({ length: 5_000 }, (_, i) => row(`0xspam${i % 3}`, 10_000 + i))];

    const { rows, truncated } = await fairOrders();
    const sent = new Set(rows.map((r) => r.order_hash));
    expect(real.every((r) => sent.has(r.order_hash))).toBe(true);
    expect(rows).toHaveLength(MAX_ORDERS);
    expect(truncated).toBe(true);
  });

  it("sends everything, a large seller included, when it fits", async () => {
    live = [...Array.from({ length: 332 }, (_, i) => row("0xbig", i)), row("0xother", 1)];
    const { rows, truncated } = await fairOrders();
    expect(rows).toHaveLength(333);
    expect(truncated).toBe(false);
  });

  it("reads a bounded number of rows", async () => {
    live = Array.from({ length: 30_000 }, (_, i) => row(`0x${i % 4000}`, i));
    await fairOrders();
    expect(served).toBeLessThanOrEqual(deployed ? 3_000 : 20_000);
  });
});

it("falls back when the view exists but the server may not read it", async () => {
  live = [row("0xa", 1), row("0xb", 2)];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("fair_live_orders")
        ? new Response('{"code":"42501","message":"permission denied for view fair_live_orders"}', { status: 403 })
        : answer(new URL(url)),
    ),
  );
  expect((await fairOrders()).rows).toHaveLength(2);
});

it("does not hide an outage behind the fallback", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
  await expect(fairOrders()).rejects.toThrow();
});

it("finds a wallet's own orders whatever the flood", async () => {
  live = [...Array.from({ length: 5_000 }, (_, i) => row("0xspam", 100 + i)), row("0xmine", 7), row("0xmine", 8)];
  const { rows } = await ownOrders("0xMINE");
  expect(rows.map((r) => r.block_number)).toEqual([8, 7]);
});
