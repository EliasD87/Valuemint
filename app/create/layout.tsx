import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "Create a collection",
  description:
    "Launch an NFT collection on ValueChain: upload the artwork, set the price and supply, and open minting. Open to approved creators, with an application form for everyone else.",
  path: "/create",
});

export default function CreateLayout({ children }: { children: React.ReactNode }) {
  return children;
}
