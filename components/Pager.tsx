"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "@/components/Arrows";
import { useLocale, useT } from "@/lib/i18n";

export const PAGE_SIZE = 10;

/**
 * Ten rows at a time, over rows already in hand.
 *
 * `about` is whose rows they are: a different wallet starts at page one. The
 * page is clamped rather than reset when the list changes length, so a trade
 * landing while somebody reads page four does not throw them back to the top.
 */
export function usePages<T>(rows: readonly T[], about: string) {
  const [at, setAt] = useState({ about, page: 0 });
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = at.about === about ? Math.min(at.page, pages - 1) : 0;

  /** Goes on the panel. Turning a page brings its top back if it has scrolled off. */
  const top = useRef<HTMLDivElement>(null);
  const turned = useRef(false);
  useEffect(() => {
    if (!turned.current) return;
    turned.current = false;
    const el = top.current;
    if (el !== null && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  }, [page]);

  return {
    shown: rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    top,
    pager: {
      page,
      pages,
      total: rows.length,
      onPage: (next: number) => {
        turned.current = true;
        setAt({ about, page: next });
      },
    },
  };
}

/** Where you are in a list, and the way to the pages either side. */
export function Pager({
  page,
  pages,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const t = useT();
  const english = useLocale() === "en";
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label={t("Pages")}>
      <span className="pager-at" aria-live="polite">
        {t("{from}–{to} of {total}", {
          from: page * PAGE_SIZE + 1,
          to: Math.min(total, (page + 1) * PAGE_SIZE),
          total,
        })}
      </span>
      <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
        <ArrowLeft />
        {/* "Next" alone is already "next step" in the dictionary. */}
        {english ? "Prev" : t("Previous page")}
      </button>
      <button type="button" className="btn btn-sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        {english ? "Next" : t("Next page")}
        <ArrowRight />
      </button>
    </nav>
  );
}
