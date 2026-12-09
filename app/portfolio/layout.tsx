import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "Portfolio",
  description:
    "Everything your wallet holds on ValueChain, with your listings, offers and trades.",
  path: "/portfolio",
  noindex: true,
});

export default function PortfolioLayout({ children }: { children: React.ReactNode }) {
  return children;
}
