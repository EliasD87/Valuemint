import { describe, expect, it } from "vitest";
import { displayName } from "@/lib/collectionName";
import { readTokenMetadata } from "@/lib/tokenMetadata";

describe("displayName", () => {
  it("shows SoDEX's boxes as SoDEX Blind Box however they are spelled", () => {
    expect(displayName("SoDEXTreasureBox")).toBe("SoDEX Blind Box");
    expect(displayName("SoDEX Treasure Box")).toBe("SoDEX Blind Box");
  });

  it("leaves every other name alone", () => {
    expect(displayName("TestSoDEXTreasureBox")).toBe("TestSoDEXTreasureBox");
    expect(displayName("CybeReator")).toBe("CybeReator");
    expect(displayName(undefined)).toBeUndefined();
  });

  it("renames a box's own document too", () => {
    const doc = readTokenMetadata({ name: "SoDEXTreasureBox", image: "ipfs://x", attributes: [] });
    expect(doc?.name).toBe("SoDEX Blind Box");
  });
});

describe("search by the old name", () => {
  it("finds SoDEX Blind Box when someone types treasure box", async () => {
    const { searchResults } = await import("@/lib/search");
    const out = searchResults([{ address: "0x371c4f7f68be3e558b89cc1f0fb113851c76e750", name: "SoDEX Blind Box", symbol: "SOBOX" }], "treasure box");
    expect(Array.isArray(out) && out.length).toBe(1);
  }, 20_000);
});
