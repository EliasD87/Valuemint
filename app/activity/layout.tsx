import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "Activity",
  description:
    "Every sale, listing and offer on ValueMint, newest first, for the whole marketplace, one collection or one wallet.",
  path: "/activity",
});

export default function ActivityLayout({ children }: { children: React.ReactNode }) {
  return children;
}
