import { pageMeta } from "@/lib/pageMeta";

/**
 * Metadata only. The page is a client component, which cannot export its own,
 * so this layout carries the title and description (lib/pageMeta.ts).
 */
export const metadata = pageMeta({
  title: "Approvals",
  description:
    "See which contracts your wallet has allowed to move your NFTs, and withdraw the ones you no longer need.",
  path: "/approvals",
  noindex: true,
});

export default function ApprovalsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
