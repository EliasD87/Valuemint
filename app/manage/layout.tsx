import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "Manage",
  description:
    "The collections your wallet owns, and the owner controls for each.",
  path: "/manage",
  noindex: true,
});

export default function ManageLayout({ children }: { children: React.ReactNode }) {
  return children;
}
