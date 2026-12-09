import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "Mint",
  description:
    "Collections open for minting on ValueChain right now, with their price, supply and how many are left.",
  path: "/mint",
});

export default function MintLayout({ children }: { children: React.ReactNode }) {
  return children;
}
