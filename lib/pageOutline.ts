/**
 * What a page looks like before it arrives: a wall of cards, or a page of text
 * and panels. Drawn over the old page while a new one is on its way
 * (components/NavProgress.tsx).
 */
export type Outline = "cards" | "page";

const CARDS = new Set(["/market", "/collections", "/mint", "/portfolio", "/manage"]);

export function outlineFor(pathname: string): Outline {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return CARDS.has(path) || /^\/(collection|address|manage)\/[^/]+$/.test(path) ? "cards" : "page";
}

/**
 * The pages the header leads to, least wanted first.
 *
 * Next prepares the pages behind visible links, newest link first. The header
 * is drawn before the page under it, so on the home page its own links came
 * last, behind every collection in the tables: six seconds after landing on a
 * 1.6 Mbps line, Market had not been asked for (measured 2026-12-27). Asking
 * for these again, a moment after the links, puts them in front.
 */
export const HEADER_PAGES = ["/portfolio", "/collections", "/mint", "/market"] as const;
