"use client";

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useBulkList } from "@/hooks/useBulkList";
import { useSeaportTrade } from "@/hooks/useSeaportTrade";
import { Soso } from "@/components/Soso";
import { formatSoso, formatCount } from "@/lib/format";
import { splitFee } from "@/lib/seaport";
import { tierClass } from "@/lib/tokenMetadata";
import { parseEther } from "viem";
import { PiecePicker, type PieceChoice } from "@/components/PiecePicker";
import { chosenPieces, firstPieces } from "@/lib/piecePick";
import { useT } from "@/lib/i18n";
import "@/styles/bulklist.css";

/**
 * List many of one collection's tokens at a single price — one level at a time.
 *
 * The treasure boxes arrive in the thousands and unevenly, and every box of a
 * given level is interchangeable: Common #4556 and Common #4557 are the same
 * thing. So "price each one individually" is not a real workflow. What a holder
 * wants is "put fifty of my Commons up at 0.4".
 *
 * **Level is not optional here, it is the whole point.** The first version of
 * this listed N pieces at one price by taking whichever ids came first, and a
 * wallet's boxes are mixed — the portfolio screenshot that caught it showed
 * Uncommon, Common, Common, Common in the first four cards. "List 100 at 0.001"
 * would have put SuperRares up at a Common's price, and someone would have
 * bought them. A single order is easy to check before signing; a hundred built
 * in one click is not, which is exactly why the grouping has to be the UI's job
 * rather than the seller's.
 *
 * Tokens with no level at all (most collections publish none) fall into one
 * group and behave as before.
 */

/** The typed price as wei, or undefined while it is not yet a number. */
function priceOf(text: string): bigint | undefined {
  if (text.trim() === "") return undefined;
  try {
    const wei = parseEther(text);
    return wei > 0n ? wei : undefined;
  } catch {
    return undefined;
  }
}

/** Tokens with no published level are one group, labelled plainly. */
const NO_LEVEL = "Unsorted";

/** A level is a trait value, so it stays as its collection wrote it. "Unsorted" is ours. */
const levelName = (t: (text: string) => string, name: string) => (name === NO_LEVEL ? t(name) : name);

/**
 * What the box will accept, clamped as it is typed.
 *
 * `type="number"` with a `max` does not stop anybody typing past it — the
 * attribute only drives the spinner and native form validation, neither of
 * which is in play here. So the field happily showed "2" against one unlisted
 * piece while the summary and the button underneath both said "1".
 *
 * Nothing unsafe came of that: `wanted` is clamped, the ids are sliced to it,
 * and `planBulkListing` dedupes on top. But a field that displays a number the
 * rest of the panel quietly overrules is a field asking to be misread, and
 * somebody reasonably concludes they are about to list two.
 *
 * An empty box still means "all of them" — that is what the placeholder says.
 */
function clampCount(raw: string, max: number): string {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits === "") return "";

  const n = Number.parseInt(digits, 10);
  if (!Number.isFinite(n)) return "";

  return String(Math.min(Math.max(n, 1), max));
}

export interface BulkListItem {
  id: bigint;
  tier?: string;
  /** The design, shown beside the id when choosing pieces by hand. */
  name?: string;
}

export function BulkList({
  collection,
  collectionName,
  /** Tokens the wallet holds here that are not already listed. */
  items,
  /**
   * How many unlisted pieces make this control worth offering.
   *
   * Two on the portfolio, where every piece already has its own card with its
   * own way in and a bulk button beside a single token is just clutter. One in
   * the home page prompt, where there is no card and no other route — a holder
   * told "you have 1 Cybereator not for sale" and given nothing to press has
   * been told about a dead end.
   *
   * A parameter rather than a different component: listing is an approval, a
   * per-level price, a batched `validate` and a gas price ValueChain's own
   * suggestion is too low for, and a second implementation of that is a second
   * place for a seller to lose a transaction.
   */
  minimum = 2,
  /**
   * Whether the panel is open, when the surface around it needs a say.
   *
   * Uncontrolled by default, which is what `/portfolio` wants: each collection
   * has its own heading, its own room, and two open at once is fine there. The
   * home page prompt is a fixed card in the corner, where two open panels stack
   * into something taller than the screen with no way to reach either end — so
   * it keeps one at a time and needs to be able to close the other.
   */
  open: controlledOpen,
  onOpenChange,
}: {
  collection: `0x${string}`;
  collectionName: string;
  items: readonly BulkListItem[];
  minimum?: number;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { listMany, progress, error, perTransaction, reset } = useBulkList(collection);
  const t = useT();

  /**
   * Approval is per collection and once, so the bulk path needs exactly the
   * same grant the single path does. Reusing `useSeaportTrade` keeps one answer
   * to "is Seaport allowed to move these".
   */
  const trade = useSeaportTrade(collection);

  const [selfOpen, setSelfOpen] = useState(false);

  /** Controlled when a caller supplies both, its own otherwise. */
  const open = controlledOpen ?? selfOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange !== undefined) onOpenChange(next);
    else setSelfOpen(next);
  };
  const [level, setLevel] = useState<string | undefined>(undefined);
  const [count, setCount] = useState("");
  const [price, setPrice] = useState("");

  /**
   * Choosing pieces by hand (2026-10-09). Off, the count takes the first N of
   * the level, as it always has. On, `selected` is exactly what gets listed,
   * starting from those same N.
   */
  const [choosing, setChoosing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  /** Whether the chips are showing. Hiding them keeps the choice. */
  const [pickerOpen, setPickerOpen] = useState(false);

  /** Unlisted holdings grouped by level, largest group first. */
  const groups = useMemo(() => {
    const map = new Map<string, BulkListItem[]>();
    for (const it of items) {
      const key = it.tier ?? NO_LEVEL;
      map.set(key, [...(map.get(key) ?? []), it]);
    }
    return [...map.entries()]
      .map(([name, members]) => {
        /* A design is worth showing on each chip only where it differs. */
        const varied = new Set(members.map((m) => m.name)).size > 1;
        return {
          name,
          ids: members.map((m) => m.id),
          pieces: members.map((m): PieceChoice => ({ id: m.id, note: varied ? m.name : undefined })),
        };
      })
      .sort((a, b) => b.ids.length - a.ids.length);
  }, [items]);

  /** Default to the biggest group, and never leave a stale level selected. */
  const chosen = groups.find((g) => g.name === level) ?? groups[0];
  useEffect(() => {
    if (chosen !== undefined && chosen.name !== level) setLevel(chosen.name);
  }, [chosen, level]);

  const max = chosen?.ids.length ?? 0;

  /** How many to list: blank means all of that level, which is the common intent. */
  const counted = useMemo(() => {
    if (count.trim() === "") return max;
    const n = Number.parseInt(count, 10);
    if (!Number.isFinite(n) || n < 1) return 0;
    return Math.min(n, max);
  }, [count, max]);

  /** Exactly what will be listed: the first N, or what was chosen by hand. */
  const ids = useMemo(
    () => (chosen === undefined ? [] : choosing ? chosenPieces(chosen.ids, selected) : chosen.ids.slice(0, counted)),
    [chosen, choosing, selected, counted],
  );
  const wanted = ids.length;

  const priceWei = priceOf(price);
  const ready = wanted > 0 && priceWei !== undefined && !progress.busy;
  const batches = Math.ceil(wanted / perTransaction);

  /** What the seller keeps, at this price, across the whole run. */
  const proceeds = useMemo(() => {
    if (priceWei === undefined) return undefined;
    const { net } = splitFee(priceWei);
    return net * BigInt(wanted);
  }, [priceWei, wanted]);

  if (items.length < minimum || chosen === undefined) return null;

  if (!open) {
    /*
      The whole bar is the control.

      It was a small outline button with `margin-left: auto` in a container
      that is not a flex row — so the auto did nothing and it sat under the
      collection's heading, alone and unexplained, looking like something left
      behind. A seller holding 626 boxes has no reason to guess that the way to
      price them is a button marked "List several…".

      So the bar says what there is to list before it offers to list it, and it
      is one target rather than a small one next to some text.
    */
    return (
      <button
        className="bulk-open"
        onClick={() => setOpen(true)}
        title={
          items.length === 1
            ? t("Put this one up for sale")
            : groups.length > 1
              ? t("List several at once — {count} unlisted across {levels} levels, one price per level", {
                  count: formatCount(BigInt(items.length)),
                  levels: groups.length,
                })
              : t("List several at once — {count} unlisted, one price per level", {
                  count: formatCount(BigInt(items.length)),
                })
        }
      >
        <span className="bulk-open-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
            <rect x="3.25" y="3.25" width="8" height="8" rx="2" />
            <rect x="12.75" y="3.25" width="8" height="8" rx="2" />
            <rect x="3.25" y="12.75" width="8" height="8" rx="2" />
            <rect x="12.75" y="12.75" width="8" height="8" rx="2" />
          </svg>
        </span>

        {/*
          The count is the label now, and the rest is the title.

          As a full-width bar this said what there was to list before offering
          to list it, which is the right shape for a banner and the wrong one
          for a control sitting beside a link. The same facts are still here —
          the tooltip carries the long form, and the panel it opens says it
          again in full before anything is priced.
        */}
        <span className="bulk-open-text">{t("List {count}", { count: formatCount(BigInt(items.length)) })}</span>
      </button>
    );
  }

  return (
    <div className="bulk">
      {/*
        Level first, and it drives everything below it. A Common and a SuperRare
        are different goods; pricing them together is the mistake this exists to
        make impossible.
      */}
      <div className="bulk-levels" role="radiogroup" aria-label={t("Which level to list")}>
        {groups.map((g) => (
          <button
            key={g.name}
            type="button"
            role="radio"
            aria-checked={g.name === chosen.name}
            className={`bulk-level chip chip-${tierClass(g.name) ?? "common"}${
              g.name === chosen.name ? " is-on" : ""
            }`}
            disabled={progress.busy}
            onClick={() => {
              setLevel(g.name);
              setCount("");
              /* Blank means all of the new level, by hand as by count. */
              if (choosing) setSelected(firstPieces(g.ids, g.ids.length));
            }}
          >
            {levelName(t, g.name)}
            <b>{formatCount(BigInt(g.ids.length))}</b>
          </button>
        ))}
      </div>

      <div className="bulk-row">
        <label className="bulk-field">
          <span>{t("How many")}</span>
          <input
            type="number"
            min={1}
            max={max}
            inputMode="numeric"
            placeholder={String(max)}
            value={count}
            onChange={(e) => {
              const next = clampCount(e.target.value, max);
              setCount(next);
              /* While choosing, a count starts the selection over from the top. */
              if (choosing) setSelected(firstPieces(chosen.ids, next === "" ? max : Number(next)));
            }}
            disabled={progress.busy}
          />
          <small>
            {t("of {count} unlisted {level}", { count: formatCount(BigInt(max)), level: levelName(t, chosen.name) })}
          </small>
        </label>

        <label className="bulk-field">
          <span>{t("Price each")}</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            disabled={progress.busy}
          />
          <small>SOSO</small>
        </label>
      </div>

      {max > 1 ? (
        <button
          type="button"
          className="btn btn-sm pp-toggle"
          aria-expanded={choosing && pickerOpen}
          disabled={progress.busy}
          onClick={() => {
            /* Once chosen by hand it stays chosen by hand; this only shows or hides the chips. */
            if (!choosing) {
              setSelected(firstPieces(chosen.ids, counted));
              setChoosing(true);
              setPickerOpen(true);
            } else setPickerOpen(!pickerOpen);
          }}
        >
          {!choosing
            ? chosen.name === NO_LEVEL
              ? t("Choose which pieces")
              : t("Choose which {level} pieces", { level: levelName(t, chosen.name) })
            : pickerOpen
              ? t("Hide the list")
              : t("Change which pieces")}
        </button>
      ) : null}

      {choosing && !pickerOpen ? (
        <p className="bulk-chosen">
          {ids.length === 0
            ? t("Listing nothing yet")
            : ids.length <= 12
              ? t("Listing {pieces}", { pieces: ids.map((id) => `#${id.toString()}`).join(", ") })
              : t("Listing {pieces} and {more} more", {
                  pieces: ids.slice(0, 10).map((id) => `#${id.toString()}`).join(", "),
                  more: ids.length - 10,
                })}
        </p>
      ) : null}

      {choosing && pickerOpen ? (
        <PiecePicker
          label={t("{level} pieces to list", { level: levelName(t, chosen.name) })}
          pieces={chosen.pieces}
          selected={selected}
          disabled={progress.busy}
          onChange={(next) => {
            setSelected(next);
            const n = chosenPieces(chosen.ids, next).length;
            setCount(n === max ? "" : String(n));
          }}
        />
      ) : null}

      {/* Said before the first prompt, not discovered during it: a run of 626 is
          thirteen wallet confirmations and there is no way around that. */}
      <p className="bulk-note">
        {ready ? (
          withSlots(
            t(
              wanted === 1
                ? "{count} {level} piece in {batches} — you confirm each one. You keep {proceeds} if every piece sells."
                : "{count} {level} pieces in {batches} — you confirm each one. You keep {proceeds} if every piece sells.",
              { count: formatCount(BigInt(wanted)) },
            ),
            {
              level: <b>{levelName(t, chosen.name)}</b>,
              batches: (
                <b>
                  {batches === 1 ? t("1 transaction") : t("{count} transactions", { count: batches })}
                </b>
              ),
              proceeds: (
                <b>
                  <Soso size={14}>{formatSoso(proceeds ?? 0n)}</Soso>
                </b>
              ),
            },
          )
        ) : (
          t("Only your {level} pieces go up, at one price. Up to {max} per transaction.", {
            level: levelName(t, chosen.name),
            max: perTransaction,
          })
        )}
      </p>

      {progress.total > 0 ? (
        <p className={error === undefined ? "bulk-progress" : "bulk-progress is-stopped"}>
          {progress.busy
            ? t("Listing… {done} of {total} transactions confirmed, {listed} pieces live.", {
                done: progress.done,
                total: progress.total,
                listed: formatCount(BigInt(progress.listed)),
              })
            : error === undefined
              ? progress.listed === 1
                ? t("Done. {count} piece is listed.", { count: formatCount(BigInt(progress.listed)) })
                : t("Done. {count} pieces are listed.", { count: formatCount(BigInt(progress.listed)) })
              : t("Stopped after {listed} of {requested}. Those are listed and stay listed — run it again for the rest.", {
                  listed: formatCount(BigInt(progress.listed)),
                  requested: formatCount(BigInt(progress.requested)),
                })}
        </p>
      ) : null}

      {error !== undefined ? <p className="bulk-error">{t(error.message)}</p> : null}

      <div className="wrap-row">
        {trade.needsApproval ? (
          /* Once per collection, and it has to come first — Seaport cannot move
             anything until it does, however many orders are validated. */
          <button className="btn btn-primary" disabled={trade.busy} onClick={trade.approve}>
            {trade.busy ? t("Check your wallet…") : t("Approve once, then list")}
          </button>
        ) : (
          <button
            className="btn btn-primary"
            disabled={!ready}
            onClick={() => {
              reset();
              void listMany(ids, price);
            }}
          >
            {progress.busy
              ? t("Check your wallet…")
              : t("List {count} {level}", { count: formatCount(BigInt(wanted)), level: levelName(t, chosen.name) })}
          </button>
        )}
        <button className="btn" disabled={progress.busy} onClick={() => setOpen(false)}>
          {t("Cancel")}
        </button>
      </div>

      <p className="bulk-fine">
        {t(
          "Only {level} pieces are listed, all at the same price. Other levels, and {collection} pieces you have already listed, are not touched.",
          { level: levelName(t, chosen.name), collection: collectionName },
        )}
      </p>
    </div>
  );
}

/**
 * A translated sentence with markup in it: every `{name}` that `nodes` has an
 * entry for is replaced by that node, so the sentence stays one key in the
 * dictionary and the markup survives in either language.
 */
function withSlots(text: string, nodes: Record<string, ReactNode>): ReactNode {
  const parts = text.split(/(\{\w+\})/);
  return (
    <>
      {parts.map((part, i) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        return name !== undefined && name in nodes ? <Fragment key={i}>{nodes[name]}</Fragment> : part;
      })}
    </>
  );
}
