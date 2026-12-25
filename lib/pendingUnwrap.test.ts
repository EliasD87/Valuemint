import { describe, expect, it } from "vitest";
import { followUnwrap, pendingUnwrap } from "./pendingUnwrap";

const address = "0xabc";
const pause = async () => undefined;

describe("followUnwrap", () => {
  it("stays pending until the balance has changed and been re-read", async () => {
    const reads = [5n, 5n, 0n];
    const seen: string[] = [];
    await followUnwrap({
      address,
      held: 5n,
      landed: async () => {
        seen.push(`mined:${pendingUnwrap()?.state}`);
        return true;
      },
      readHeld: async () => {
        seen.push(`read:${pendingUnwrap()?.state}`);
        return reads.shift()!;
      },
      refresh: async () => seen.push(`refresh:${pendingUnwrap()?.held}`),
      pause,
    });
    expect(seen).toEqual(["mined:working", "read:working", "read:working", "read:working", "refresh:5"]);
    expect(pendingUnwrap()).toBeUndefined();
  });

  it("says so when it reverted, then clears", async () => {
    let during: string | undefined;
    await followUnwrap({
      address,
      held: 5n,
      landed: async () => false,
      readHeld: async () => 5n,
      refresh: async () => undefined,
      pause: async () => {
        during = pendingUnwrap()?.state;
      },
    });
    expect(during).toBe("failed");
    expect(pendingUnwrap()).toBeUndefined();
  });

  it("never sticks when the node stops answering", async () => {
    const boom = async () => {
      throw new Error("down");
    };
    await followUnwrap({ address, held: 5n, landed: boom, readHeld: boom, refresh: boom, pause });
    expect(pendingUnwrap()).toBeUndefined();
    await followUnwrap({ address, held: 5n, landed: async () => true, readHeld: boom, refresh: boom, pause });
    expect(pendingUnwrap()).toBeUndefined();
  });
});
