import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { latestOwners } = await import("@/lib/ownershipIndex");

const BOX = "0x371c4f7f68be3e558b89cc1f0fb113851c76e750";
const T = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const pad = (a: string) => `0x${"0".repeat(24)}${a.slice(2)}` as `0x${string}`;
const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as `0x${string}`;
const hex = (n: number) => `0x${n.toString(16)}` as `0x${string}`;
const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";
const ZERO = "0x0000000000000000000000000000000000000000";
const log = (from: string, to: string, token: number, block: number, index: number) => ({
  address: BOX as `0x${string}`,
  topics: [T, pad(from), pad(to), id(token)] as `0x${string}`[],
  blockNumber: hex(block),
  logIndex: hex(index),
});

describe("latestOwners", () => {
  it("keeps the recipient of each token's last transfer, in chain order whatever order the logs arrive in", () => {
    const out = latestOwners([log(A, B, 7, 20, 0), log(ZERO, A, 7, 10, 0), log(B, A, 7, 20, 3)]);
    expect(out.get(`${BOX}:7`)?.owner).toBe(A);
    expect(out.get(`${BOX}:7`)?.block).toBe(20);
  });

  it("records a burn as the zero address, which no wallet asks for", () => {
    const out = latestOwners([log(ZERO, A, 9, 5, 0), log(A, ZERO, 9, 6, 0)]);
    expect(out.get(`${BOX}:9`)?.owner).toBe(ZERO);
  });

  it("ignores ERC-20 style transfers, which carry only three topics", () => {
    const erc20 = { ...log(A, B, 1, 5, 0), topics: [T, pad(A), pad(B)] as `0x${string}`[] };
    expect(latestOwners([erc20]).size).toBe(0);
  });
});
