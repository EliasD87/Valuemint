"use client";

import { useMemo } from "react";
import { useReadContract } from "wagmi";
import { ValueChainCollectionAbi } from "@/config/contracts";
import { useTokenDocuments } from "@/hooks/useTokenDocuments";
import { resolveMediaUrl } from "@/lib/format";

/**
 * Tokens asked for: enough to meet a collection's different designs, which are
 * dealt out at random. One request between them for a collection made here.
 */
const IDS = [1, 2, 3, 4, 5, 6, 7, 8];

/**
 * A few of a collection's own images, for a header that has nothing named.
 *
 * Collections without a composed banner (config/heroes.ts) or committed
 * thumbnails (config/covers.ts) had an empty grey band and initials for an
 * avatar, which is every collection a creator makes here (owner, 2026-11-30:
 * fill it from the artwork; the custom ones stay).
 *
 * `baseURI` rather than `tokenURI`, because `tokenURI(1)` reverts while
 * nothing is minted and `/api/metadata` answers for any id of a manifest
 * collection whether minted or not. The documents go through
 * `useTokenDocuments`, the same cache the page's own grid uses, so ids the
 * grid also shows cost nothing extra.
 *
 * Empty until something resolves, and empty for a contract with no `baseURI`.
 */
export function useCollectionPreview(address: `0x${string}`, enabled: boolean): string[] {
  const { data: base } = useReadContract({
    address,
    abi: ValueChainCollectionAbi,
    functionName: "baseURI",
    query: { enabled, staleTime: Infinity },
  });

  const uris = useMemo(
    () => (enabled && typeof base === "string" && base !== "" ? IDS.map((id) => `${base}${id}`) : []),
    [enabled, base],
  );
  const { documents } = useTokenDocuments(uris);

  return useMemo(() => {
    const images: string[] = [];
    for (const doc of documents) {
      const url = resolveMediaUrl(doc?.image);
      if (url !== undefined && url !== "" && !images.includes(url)) images.push(url);
    }
    return images;
  }, [documents]);
}
