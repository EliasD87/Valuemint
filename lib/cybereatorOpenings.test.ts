import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/supabase", () => ({ indexConfigured: () => false, select: vi.fn(), selectAll: vi.fn() }));

import { FROM_BLOCK, readOpenings, rereadFrom } from "@/lib/cybereatorOpenings";

const word = (n: bigint) => n.toString(16).padStart(64, "0");
const opened = (id: bigint, index: bigint) => ({
  topics: ["0x0", `0x${word(id)}`],
  data: `0x${word(1n)}${word(index)}`,
});

describe("reading Cybereator openings", () => {
  it("finds an opening whose logs the node served late", async () => {
    const at = FROM_BLOCK + 500n;
    let served = false;
    const request = vi.fn(async ({ params }: { params: [{ fromBlock: string; toBlock: string }] }) => {
      const covers = BigInt(params[0].fromBlock) <= at && at <= BigInt(params[0].toBlock);
      return served && covers ? [opened(3997n, 735n)] : [];
    });
    const client = { request } as never;

    expect(await readOpenings(client, at + 5n)).toEqual([]);
    served = true;
    request.mockClear();
    expect((await readOpenings(client, at + 20n)).map((o) => o.id)).toEqual([3997n]);
    // Reading those blocks again costs no extra request.
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("never resumes before the first opening", () => {
    expect(rereadFrom(FROM_BLOCK - 1n)).toBe(FROM_BLOCK);
    expect(rereadFrom(FROM_BLOCK + 1_000n)).toBe(FROM_BLOCK + 701n);
  });
});
