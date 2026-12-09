import type { MetadataRoute } from "next";
import { CREATE_ENABLED } from "@/config/features";
import { siteUrl } from "@/lib/site";
import { KNOWN_COLLECTIONS } from "@/config/known";
import { isHidden } from "@/config/hidden";
import { MAIN_COLLECTIONS, PINNED_COLLECTIONS } from "@/config/featured";

/**
 * The pages worth indexing.
 *
 * Deliberately not every token. The marketplace holds thousands and they are
 * discovered from the chain at request time, so enumerating them here would
 * mean a full chain scan on every sitemap fetch to produce a list that is stale
 * the moment it is written. Collections are the durable, linkable unit;
 * crawlers reach individual pieces from there.
 *
 * Hidden collections are excluded — a sitemap is a recommendation, and
 * recommending something the site itself refuses to list is incoherent.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const now = new Date();

  const staticPages: MetadataRoute.Sitemap = (
    [
      { url: base, changeFrequency: "hourly", priority: 1 },
      { url: `${base}/mint`, changeFrequency: "hourly", priority: 0.9 },
      { url: `${base}/market`, changeFrequency: "hourly", priority: 0.9 },
      { url: `${base}/collections`, changeFrequency: "daily", priority: 0.8 },
      { url: `${base}/trenches`, changeFrequency: "daily", priority: 0.7 },
      { url: `${base}/kols`, changeFrequency: "weekly", priority: 0.6 },
      { url: `${base}/stats`, changeFrequency: "daily", priority: 0.6 },
      { url: `${base}/guide`, changeFrequency: "monthly", priority: 0.5 },
      { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.2 },
      { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.2 },
      /* Left out while creation is off — see config/features.ts. Listing a
         page in a sitemap is telling search engines it is worth indexing, and
         a page that only explains it is unavailable is not. */
      ...(CREATE_ENABLED
        ? [{ url: `${base}/create`, changeFrequency: "monthly" as const, priority: 0.5 }]
        : []),
    ] satisfies MetadataRoute.Sitemap
  ).map((p) => ({ ...p, lastModified: now }));

  /**
   * Every collection the site itself puts on show, once each (2026-12-09).
   *
   * This used to be `KNOWN_COLLECTIONS` alone, which is the list of contracts
   * the explorer might miss, not the list of collections that matter: it left
   * out Wickborn, pinned third on /market, and every collection on the
   * /collections first screen that the factory made. The pinned and main lists
   * in config/featured.ts are the owner's own "these are what we are about",
   * so the sitemap follows them. Addresses are compared lower-cased, so a
   * casing difference between the lists cannot list one collection twice.
   */
  const seen = new Set<string>();
  const addresses = [...PINNED_COLLECTIONS, ...MAIN_COLLECTIONS, ...KNOWN_COLLECTIONS.map((c) => c.address)].filter(
    (address) => {
      const key = address.toLowerCase();
      if (seen.has(key) || isHidden(address)) return false;
      seen.add(key);
      return true;
    },
  );

  const collections: MetadataRoute.Sitemap = addresses.map((address) => ({
    url: `${base}/collection/${address}`,
    lastModified: now,
    changeFrequency: "daily" as const,
    priority: 0.8,
  }));

  return [...staticPages, ...collections];
}
