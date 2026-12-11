/**
 * The name the site shows for a collection, where it differs from what the
 * contract and its token documents say.
 *
 * SoDEX's box contract and every box's document call it "SoDEXTreasureBox",
 * and SoDEX now calls them blind boxes (sodex.com/blind-box). The owner asked
 * for "SoDEX Blind Box" on 2026-12-11. The contract cannot be renamed, so the
 * name is changed where it is read: token documents (lib/tokenMetadata.ts) and
 * the contract's own `name()` in every place that shows it.
 *
 * Matched on letters only, case ignored, so "SoDEXTreasureBox" and "SoDEX
 * Treasure Box" both match. The hidden test contract, "TestSoDEXTreasureBox",
 * is a different name and is left alone.
 */
const RENAMED: Record<string, string> = {
  sodextreasurebox: "SoDEX Blind Box",
};

const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The name to show for a collection or token named `name`. */
export function displayName(name: string): string;
export function displayName(name: string | undefined): string | undefined;
export function displayName(name: string | undefined): string | undefined {
  if (name === undefined) return undefined;
  return RENAMED[key(name)] ?? name;
}

/** Earlier names a shown name replaced, so a search for "treasure box" still finds it. */
export function formerNames(shown: string): string[] {
  return Object.entries(RENAMED)
    .filter(([, now]) => now === shown)
    .map(([before]) => before);
}
