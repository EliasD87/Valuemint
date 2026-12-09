import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "SoDEX KOLs",
  description:
    "One-of-one portraits of the SoDEX KOLs, given rather than sold, minted on ValueChain.",
  path: "/kols",
});

export default function KolsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
