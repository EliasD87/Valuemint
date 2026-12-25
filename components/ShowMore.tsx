"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import "./ShowMore.css";

/**
 * The end of a long grid: how much of it is drawn, and the way to draw more.
 *
 * A press rather than loading on scroll, on purpose. Sixty cards are sixty
 * pictures, and scrolling to the footer should not fetch the whole market.
 * Draws nothing once everything is on the page.
 */
export function ShowMore({
  shown,
  total,
  step,
  onMore,
  busy = false,
  note,
}: {
  shown: number;
  total: number;
  step: number;
  onMore: () => void;
  busy?: boolean;
  /** Said under the button instead of "60 of 509". */
  note?: ReactNode;
}) {
  const t = useT();
  if (shown >= total) return null;
  return (
    <div className="show-more">
      <button type="button" className="show-more-btn" disabled={busy} onClick={onMore}>
        {busy ? t("Loading…") : t("Show {count} more", { count: Math.min(step, total - shown) })}
        <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <p className="show-more-count">
        {note ?? t("{shown} of {total}", { shown: shown.toLocaleString("en-US"), total: total.toLocaleString("en-US") })}
      </p>
    </div>
  );
}
