import type { Metadata } from "next";
import { isAddress } from "viem";
import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only: the page is a client component and cannot export its own.
 *
 * The title names the wallet, shortened the way the rest of the site shows
 * addresses, so a tab or a shared link says whose holdings it is. Nothing is
 * read from the chain here: a metadata call that waited on an RPC would hold
 * up the page it describes.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<Metadata> {
  const { address } = await params;
  if (!isAddress(address)) {
    return pageMeta({
      title: "Address",
      description: "Not a ValueChain address.",
      path: `/address/${address}`,
      noindex: true,
    });
  }
  const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
  return pageMeta({
    title: short,
    description: `The NFTs ${short} holds on ValueChain, with its listings, offers and trades on ValueMint.`,
    path: `/address/${address}`,
  });
}

export default function AddressLayout({ children }: { children: React.ReactNode }) {
  return children;
}
