/**
 * Collections whose current owners the index keeps (lib/ownershipIndex.ts).
 *
 * Only collections that cannot list a wallet's tokens themselves (no
 * ERC721Enumerable) and are big enough that reading their history per visit
 * hurts. Without this the portfolio read every Transfer since each one was
 * deployed, in the visitor's browser: 5 requests in September, ~190 by
 * 2026-12-16, and it looked stuck ("reading Cybereator").
 *
 * `fromBlock` is where the contract was created (explorer, checked 2026-12-16):
 * nothing can have been transferred earlier.
 */
export const OWNERSHIP_INDEXED: ReadonlyArray<{ address: string; name: string; fromBlock: bigint }> = [
  { address: "0x371c4f7f68be3e558b89cc1f0fb113851c76e750", name: "SoDEX Blind Box", fromBlock: 14_451_995n },
  { address: "0xcd30d4bcaa99e556b70a2c4bdfc4050d26e48d30", name: "Cybereator", fromBlock: 14_451_995n },
];

export function ownershipIndexed(address: string): boolean {
  return OWNERSHIP_INDEXED.some((c) => c.address === address.toLowerCase());
}
