import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "Market",
  description:
    "Every NFT listed for sale on ValueChain, across all collections. Buy at the listed price or make an offer in WSOSO.",
  path: "/market",
});

export default function MarketLayout({ children }: { children: React.ReactNode }) {
  return children;
}
