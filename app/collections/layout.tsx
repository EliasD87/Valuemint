import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "Collections",
  description:
    "Every NFT collection on ValueChain in one place: floor price, volume, owners and supply, ready to browse and trade.",
  path: "/collections",
});

export default function CollectionsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
