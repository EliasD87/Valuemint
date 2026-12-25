import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SupabaseError, upsertIsolating } from "./supabase";

/**
 * `upsertIsolating` against a stand-in PostgREST that refuses any batch holding
 * a bad row, answering as the live database did on 2026-12-23. One such row
 * used to fail every sync from then on.
 */

interface Row {
  id: string;
  bad?: boolean;
}

const BAD_VALUE = '{"code":"22P02","details":null,"hint":null,"message":"invalid input syntax for type bigint: \\"1.157920892373162e+77\\""}';

let landed: string[] = [];
let refuse: ((rows: Row[]) => Response | undefined) | undefined;

beforeEach(() => {
  landed = [];
  refuse = (rows) => (rows.some((r) => r.bad) ? new Response(BAD_VALUE, { status: 400 }) : undefined);
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_KEY", "test-key");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const rows = JSON.parse(String(init.body)) as Row[];
      const no = refuse?.(rows);
      if (no !== undefined) return no;
      landed.push(...rows.map((r) => r.id));
      return new Response(null, { status: 201 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const rows = (n: number, bad: number[] = []): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}`, ...(bad.includes(i) ? { bad: true } : {}) }));
const write = (r: Row[]) => upsertIsolating("orders", r, "id", (x) => x.id);

describe("upsertIsolating", () => {
  it("writes a clean batch in one request", async () => {
    expect(await write(rows(10))).toEqual([]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("steps past the bad rows and writes every other", async () => {
    const refused = await write(rows(12, [0, 6, 11]));
    expect(refused.map((q) => q.row)).toEqual(["r0", "r6", "r11"]);
    expect(refused[0]!.reason).toMatch(/bigint/);
    expect(new Set(landed)).toEqual(new Set(["r1", "r2", "r3", "r4", "r5", "r7", "r8", "r9", "r10"]));
  });

  it("splits a batch that is too large to send", async () => {
    refuse = (r) => (r.length > 3 ? new Response("too large", { status: 413 }) : undefined);
    expect(await write(rows(10))).toEqual([]);
    expect(landed).toHaveLength(10);
  });

  /** These are not a row's fault. Skipping through them would lose real orders. */
  it.each([
    ["an outage", 503, "down"],
    ["a bad key", 401, '{"message":"Invalid API key"}'],
    ["a column missing from the schema", 400, '{"code":"PGRST204","message":"Could not find the column"}'],
  ])("throws on %s and skips nothing", async (_name, status, body) => {
    refuse = () => new Response(body, { status });
    await expect(write(rows(3))).rejects.toBeInstanceOf(SupabaseError);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
