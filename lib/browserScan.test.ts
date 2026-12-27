import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BROWSER_SCAN_BLOCKS, browserScanFrom, indexRetryDelay, scanCoversGap } from "@/lib/browserScan";

const DEPLOYED = 14_407_869n;
const HEAD = 18_729_251n;

describe("what a browser may read from the chain", () => {
  it("starts where the index stopped", () => {
    expect(browserScanFrom(HEAD, HEAD - 500n, DEPLOYED)).toBe(HEAD - 499n);
    expect(scanCoversGap(HEAD, HEAD - 500n)).toBe(true);
  });

  /* The bug: the whole 4.3 million blocks, in thousands of requests. */
  it("never reads more than the limit, whatever the index said", () => {
    for (const indexed of [undefined, 0n, DEPLOYED, HEAD - 1_000_000n]) {
      expect(HEAD - browserScanFrom(HEAD, indexed, DEPLOYED)).toBeLessThanOrEqual(BROWSER_SCAN_BLOCKS);
      expect(scanCoversGap(HEAD, indexed)).toBe(false);
    }
    expect(BROWSER_SCAN_BLOCKS / 1_000n).toBeLessThanOrEqual(30n);
  });

  it("does not start before the contract existed", () => {
    expect(browserScanFrom(DEPLOYED + 10n, undefined, DEPLOYED)).toBe(DEPLOYED);
  });

  it("waits longer between tries, up to eight seconds", () => {
    expect([0, 1, 2, 3, 9].map(indexRetryDelay)).toEqual([1_000, 2_000, 4_000, 8_000, 8_000]);
  });

  /* `orderBookFloor` is the server's start block. In a hook it means the whole book, from a browser. */
  it.each(["useSeaportOrders", "useActivity", "useOwnedTokens"])("%s does not walk the whole history", (hook) => {
    expect(readFileSync(`hooks/${hook}.ts`, "utf8")).not.toMatch(/orderBookFloor\(/);
  });
});
