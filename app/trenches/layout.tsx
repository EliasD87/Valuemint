import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "The Trenches",
  description:
    "Free NFTs for SoDEX traders. Each depth you reach by trading volume unlocks one more piece to claim on ValueChain.",
  path: "/trenches",
});

export default function TrenchesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
