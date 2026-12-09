import type { Metadata } from "next";

/**
 * The link-preview card for every page that does not bring its own art.
 *
 * Without it a shared valuemint.store link showed a bare title on X. Named in
 * metadata rather than as app/opengraph-image.jpg because a file-based image
 * outranks the metadata object, and the collection and token pages must keep
 * showing their own artwork.
 */
export const SHARE_IMAGE = {
  url: "/og.jpg",
  width: 1200,
  height: 630,
  alt: "ValueMint, the NFT marketplace on ValueChain",
};

/** Every document title ends with this. The root layout's template. */
export const TITLE_TEMPLATE = "%s · ValueMint";

/**
 * A page's title, description and link preview, in one call (2026-12-09).
 *
 * Ten routes had none of their own, so /market, /mint, /collections and the
 * rest all shared the home page's title and description: in a search result
 * or a tab bar they were indistinguishable. Most of them are client
 * components, which cannot export metadata, so each gets it from a small
 * `layout.tsx` beside it that calls this.
 *
 * `openGraph` and `twitter` are spelled out rather than inherited because Next
 * merges metadata one level deep: a page that sets only `title` keeps the root
 * layout's whole `openGraph` block, so a shared /market link would still have
 * previewed as the home page. Setting them here replaces it, which is why the
 * share image has to be named again too.
 *
 * `title` is bare. The root layout's template appends "· ValueMint" to the
 * document title, but not to `og:title`, so the suffix is added here for the
 * preview only.
 *
 * The title goes out as `{ default, template }` rather than a string, and the
 * template is the root's own, passed on. Next takes a title's template from
 * the closest parent segment that sets a title at all, so a layout with a
 * plain string title cuts the pages below it off from the root template:
 * /manage/[address] lost its "· ValueMint" that way, and the Trenches
 * giveaway pages under /trenches would have too. On a page, the template is
 * simply ignored.
 */
export function pageMeta({
  title,
  description,
  path,
  noindex = false,
}: {
  title: string;
  description: string;
  /** The page's path, for `og:url`. Resolved against `metadataBase`. */
  path: string;
  /** For pages that only mean something to a connected wallet. */
  noindex?: boolean;
}): Metadata {
  const shareTitle = `${title} · ValueMint`;
  return {
    title: { default: title, template: TITLE_TEMPLATE },
    description,
    openGraph: {
      title: shareTitle,
      description,
      url: path,
      siteName: "ValueMint",
      type: "website",
      images: [SHARE_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: shareTitle,
      description,
      images: [SHARE_IMAGE],
    },
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  };
}
