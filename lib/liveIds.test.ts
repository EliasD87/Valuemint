import { describe, expect, it, vi } from "vitest";
import { collectLive, fromList, newestFirst, type IdSource } from "@/lib/liveIds";

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => BigInt(from - i));

describe("collectLive", () => {
  it("keeps going past burned pieces until it has a full page", async () => {
    /* Seven in ten gone, as among the newest Blind Boxes. */
    const alive = async (ids: readonly bigint[]) => ids.map((id) => id % 10n < 3n);
    const got = await collectLive([fromList(range(222_220, 1_000), 50)], alive, 60);
    expect(got).toHaveLength(60);
    expect(got.every((id) => id % 10n < 3n)).toBe(true);
  });

  it("gives everything there is, once each, when that is less than asked for", async () => {
    const got = await collectLive([fromList([3n, 2n, 1n], 2), fromList([1n, 2n, 3n, 4n], 10)], async (ids) => ids.map(() => true), 60);
    expect(got).toEqual([3n, 2n, 1n, 4n]);
  });

  it("fills the page past the ones it was told to skip, without checking them", async () => {
    const alive = vi.fn(async (ids: readonly bigint[]) => ids.map(() => true));
    const got = await collectLive([fromList(range(100, 100), 20)], alive, 5, new Set(["100", "99", "98"]));
    expect(got).toEqual([97n, 96n, 95n, 94n, 93n]);
    expect(alive.mock.calls.flatMap(([ids]) => ids)).not.toContain(100n);
  });

  it("asks a later source only when the earlier ones fall short", async () => {
    const spare = vi.fn<IdSource>(async () => undefined);
    await collectLive([fromList(range(100, 80), 50), spare], async (ids) => ids.map(() => true), 60);
    expect(spare).not.toHaveBeenCalled();
  });

  it("does not hide a failed read as an empty collection", async () => {
    await expect(collectLive([fromList([1n], 1)], async () => { throw new Error("rpc down"); }, 60)).rejects.toThrow("rpc down");
  });
});

describe("newestFirst", () => {
  it("orders by number, not by text", () => {
    expect(newestFirst(["9999", "222220", "100000"])).toEqual(["222220", "100000", "9999"]);
  });
});
