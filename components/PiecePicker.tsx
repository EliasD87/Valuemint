"use client";

import type { ReactNode } from "react";
import { firstPieces, pieceKey, togglePiece } from "@/lib/piecePick";
import { useT } from "@/lib/i18n";
import "./PiecePicker.css";

export interface PieceChoice {
  id: bigint;
  /** A design or name, shown when it tells pieces apart. */
  note?: string;
  /** Its picture. Where a caller gives any, every piece is drawn as a tile. */
  art?: string;
}

/**
 * Every piece as a toggle, for choosing exactly which go (2026-10-09).
 *
 * Used where a count used to decide on its own: bulk listing and selling into
 * a batch offer. The count still makes the starting selection; this is where
 * #123 goes in and #455 comes out. See lib/piecePick.ts.
 *
 * Numbers alone for bulk listing, where the pieces are one level of one
 * collection and mostly share a picture. Selling into an offer passes the
 * artwork: there the question is which one to part with.
 */
export function PiecePicker({
  pieces,
  selected,
  onChange,
  max,
  disabled = false,
  label,
}: {
  pieces: readonly PieceChoice[];
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** The most that can be chosen. Every piece when not given. */
  max?: number;
  disabled?: boolean;
  /** What is being chosen, for screen readers: "Pieces to list". */
  label: string;
}) {
  const t = useT();
  const cap = Math.min(max ?? pieces.length, pieces.length);
  const count = pieces.filter((p) => selected.has(pieceKey(p.id))).length;
  const full = count >= cap;
  const ids = pieces.map((p) => p.id);
  const tiles = pieces.some((p) => p.art !== undefined);
  /** One to choose: picking another swaps it, rather than asking to unpick the first. */
  const single = cap === 1;

  return (
    <div className="pp" role="group" aria-label={t(label)}>
      {single ? null : <div className="pp-head">
        <span className="pp-count">
          {withSlot(t("{count} of {total} chosen", { total: pieces.length }), "{count}", <b>{count}</b>)}
          {cap < pieces.length ? <span className="pp-cap">{t(" · up to {cap}", { cap })}</span> : null}
        </span>
        <span className="pp-acts">
          <button
            type="button"
            className="pp-link"
            disabled={disabled || count === cap}
            onClick={() => onChange(firstPieces(ids, cap))}
          >
            {cap < pieces.length ? t("First {cap}", { cap }) : t("All")}
          </button>
          <button
            type="button"
            className="pp-link"
            disabled={disabled || count === 0}
            onClick={() => onChange(new Set())}
          >
            {t("None")}
          </button>
        </span>
      </div>}
      <div className={tiles ? "pp-grid pp-tiles" : "pp-grid"}>
        {pieces.map((p) => {
          const on = selected.has(pieceKey(p.id));
          return (
            <button
              key={pieceKey(p.id)}
              type="button"
              className={`${tiles ? "pp-tile" : "pp-chip"}${on ? " is-on" : ""}`}
              aria-pressed={on}
              disabled={disabled || (!on && full && !single)}
              onClick={() => onChange(single ? new Set([pieceKey(p.id)]) : togglePiece(selected, p.id, cap))}
            >
              {tiles ? (
                <span className="pp-art">
                  {p.art === undefined || p.art === "" ? null : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.art} alt="" loading="lazy" decoding="async" />
                  )}
                </span>
              ) : null}
              <span className="pp-id">#{p.id.toString()}</span>
              {p.note !== undefined ? <small>{p.note}</small> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A translated sentence with one piece of markup in it: the text is split at
 * `slot` and `node` goes where the placeholder was, so the sentence stays one
 * key in the dictionary and the markup survives in either language.
 */
function withSlot(text: string, slot: string, node: ReactNode): ReactNode {
  const at = text.indexOf(slot);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      {node}
      {text.slice(at + slot.length)}
    </>
  );
}
