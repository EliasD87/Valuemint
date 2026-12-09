import type { Metadata } from "next";
import { isAddress } from "viem";
import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only: the page is a client component and cannot export its own.
 * An owner's console, so it stays out of search indexes like /manage itself.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<Metadata> {
  const { address } = await params;
  const short = isAddress(address) ? `${address.slice(0, 6)}…${address.slice(-4)}` : "collection";
  return pageMeta({
    title: `Manage ${short}`,
    description: "Owner controls for one collection on ValueChain.",
    path: `/manage/${address}`,
    noindex: true,
  });
}

export default function ManageCollectionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
