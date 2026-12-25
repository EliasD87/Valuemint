"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Select } from "@/components/Select";
import { avatarFor } from "@/config/covers";
import { CYBEREATOR } from "@/lib/cybereator";
import { formatSoso } from "@/lib/format";
import { useT } from "@/lib/i18n";
import {
  EVERYTHING,
  hiddenFilters,
  matcher,
  traitValues,
  type CollectionOnSale,
  type MainTrait,
  type MarketQuery,
  type MarketSort,
  type OnSale,
} from "@/lib/marketView";
import { stillUrl } from "@/lib/media";
import { tierClass } from "@/lib/tokenMetadata";
import "./MarketFilters.css";

/** Collections with a button of their own. The rest are one press away, under More. */
const BUTTONS = 5;

/**
 * The controls above the market grid, in the order somebody shops.
 *
 *   1. Which collection, by its picture.
 *   2. Which kind, in that collection's own terms: rarity, depth, design.
 *   3. Everything finer (price, other traits), folded away under Filters.
 *
 * The row used to mix the first two, one button per blind-box rarity beside one
 * per favoured collection, with everything else under "Others". By 2026-12-25
 * the blind box had 10 of the market's 509 listings and three of the buttons,
 * and The Trenches, with 318, had none.
 */
export function MarketFilters({
  query,
  onChange,
  total,
  collections,
  pieces,
  main,
  others,
  isOpened,
  shown,
  from,
  picking,
  onPicking,
  loading,
}: {
  query: MarketQuery;
  onChange: (next: MarketQuery) => void;
  /** Everything for sale, whatever is chosen. */
  total: number;
  collections: readonly CollectionOnSale[];
  /** The chosen collection's listings. Empty when none is chosen. */
  pieces: readonly OnSale[];
  main: MainTrait | undefined;
  others: readonly string[];
  isOpened: ((id: bigint) => boolean) | undefined;
  /** How many pieces the view holds, and the cheapest of them. */
  shown: number;
  from: bigint | undefined;
  picking: boolean;
  onPicking: () => void;
  /** Nothing has arrived yet: the rows hold their place, and claim no figures. */
  loading: boolean;
}) {
  const t = useT();
  const panel = useId();
  const [open, setOpen] = useState(false);

  /**
   * Both rows scroll sideways, and a link or a Back can choose something past
   * the edge. Moves the row only: `scrollIntoView` would move the page as well.
   */
  const root = useRef<HTMLDivElement>(null);
  const kinds = main?.values.length;
  useEffect(() => {
    for (const row of root.current?.querySelectorAll<HTMLElement>(".mk-rail, .mk-filters") ?? []) {
      const on = row.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (on === null) continue;
      const a = row.getBoundingClientRect();
      const b = on.getBoundingClientRect();
      /* To the middle, not just inside: counts still arriving widen the row. */
      if (b.left < a.left || b.right > a.right) row.scrollLeft += (b.left + b.right - a.left - a.right) / 2;
    }
  }, [query.collection, query.group, kinds]);

  /**
   * A new collection starts with none of the last one's traits, which it would
   * not have. The price range and the order stay: those are about the shopper.
   *
   * Cybereator opens on its opened pieces, as it has since its reveal.
   */
  const choose = (collection: string) =>
    onChange({ ...query, collection, group: collection === CYBEREATOR ? "s:opened" : "", traits: {} });

  const buttons = collections.slice(0, BUTTONS);
  const rest = collections.slice(BUTTONS);
  const option = (c: CollectionOnSale) => ({
    value: c.address,
    label: c.name,
    note: c.count.toLocaleString("en-US"),
    image: avatarFor(c.address) ?? "",
  });

  const sealed = query.collection === CYBEREATOR && isOpened !== undefined ? pieces.filter((p) => !isOpened(p.id)).length : 0;
  const groups: Array<{ key: string; label: string; count: number; tone?: string | undefined }> = [
    { key: "", label: t("All"), count: pieces.length },
    ...(sealed > 0 ? [{ key: "s:opened", label: t("Opened"), count: pieces.length - sealed, tone: "opened" }] : []),
    ...(main?.values ?? []).map(({ value, count }) => ({
      key: `v:${value}`,
      label: value === "SuperRare" ? "Super Rare" : value,
      count,
      tone: main?.type === "" ? tierClass(value) : undefined,
    })),
    ...(sealed > 0 ? [{ key: "s:sealed", label: t("Sealed"), count: sealed, tone: "sealed" }] : []),
  ];

  const matches = matcher(query, main, isOpened);
  const hidden = hiddenFilters(query);
  const setTrait = (type: string, value: string) => {
    const traits = { ...query.traits };
    if (value === "") delete traits[type];
    else traits[type] = value;
    onChange({ ...query, traits });
  };

  /** "62 for sale, from 20 SOSO": the answer to whatever is pressed. */
  const answer = (
    <p className="mk-answer" aria-live="polite">
      {loading ? null : <span>{t("{count} for sale", { count: shown.toLocaleString("en-US") })}</span>}
      {from === undefined ? null : <span className="mk-from">{t("from {price} SOSO", { price: formatSoso(from) })}</span>}
      {hidden > 0 ? (
        <button
          type="button"
          className="mk-clear"
          onClick={() => onChange({ ...query, traits: {}, min: EVERYTHING.min, max: EVERYTHING.max })}
        >
          {t("Clear filters")}
        </button>
      ) : null}
    </p>
  );

  return (
    <div className="mk-controls" ref={root}>
      {loading || collections.length > 1 ? (
        <>
          <div className="mk-cols" role="group" aria-label={t("Collection")}>
            <div className="mk-rail">
              <button type="button" className="mk-col mk-col-all" aria-pressed={query.collection === ""} onClick={() => choose("")}>
                {t("All")} {loading ? null : <em>{total.toLocaleString("en-US")}</em>}
              </button>
              {buttons.map((c) => {
                const art = avatarFor(c.address);
                return (
                  <button
                    key={c.address}
                    type="button"
                    className="mk-col"
                    aria-pressed={query.collection === c.address}
                    onClick={() => choose(c.address)}
                  >
                    <span className="mk-col-art" aria-hidden="true">
                      {art === undefined ? null : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={stillUrl(art, 96)} alt="" decoding="async" />
                      )}
                    </span>
                    {c.name} <em>{c.count.toLocaleString("en-US")}</em>
                  </button>
                );
              })}
            </div>
            {rest.length > 0 ? (
              <Select
                className={`mk-rest${rest.some((c) => c.address === query.collection) ? " is-on" : ""}`}
                label={t("More collections")}
                placeholder={t("More")}
                search={t("Search collections")}
                searchIn={collections.map(option)}
                value={query.collection}
                onChange={choose}
                options={rest.map(option)}
              />
            ) : null}
          </div>
          {/* A phone has no room for a rail worth scanning: the same choice as one list. */}
          <Select
            className="mk-cols-phone"
            label={t("Collection")}
            search={t("Search collections")}
            value={query.collection}
            onChange={choose}
            options={[{ value: "", label: t("All collections"), ...(loading ? {} : { note: total.toLocaleString("en-US") }) }, ...collections.map(option)]}
          />
        </>
      ) : null}

      <div className="mk-tools">
        {groups.length > 2 ? (
          <div className="filters mk-filters" role="group" aria-label={t(main === undefined || main.type === "" ? "Rarity" : main.type)}>
            {groups.map((g) => (
              <button
                key={g.key}
                type="button"
                className={`filt${g.tone === undefined ? "" : ` filt-${g.tone}`}`}
                aria-pressed={query.group === g.key}
                onClick={() => onChange({ ...query, group: g.key })}
              >
                {g.label} <em>{g.count.toLocaleString("en-US")}</em>
              </button>
            ))}
          </div>
        ) : (
          answer
        )}

        <div className="mk-sorts">
          <button
            type="button"
            className={`mk-tool${open || hidden > 0 ? " is-on" : ""}`}
            aria-expanded={open}
            aria-controls={panel}
            onClick={() => setOpen(!open)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M2 5h6.5M12.5 5H14M2 11h1.5M7.5 11H14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx="10.5" cy="5" r="1.9" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="5.5" cy="11" r="1.9" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            {t("Filters")}
            {hidden > 0 ? <em>{hidden}</em> : null}
          </button>
          <Select
            label={t("Sort listings")}
            value={query.sort}
            onChange={(v) => onChange({ ...query, sort: v as MarketSort })}
            options={[
              { value: "traded", label: t("Featured") },
              { value: "price-asc", label: t("Price low to high") },
              { value: "price-desc", label: t("Price high to low") },
              { value: "recent", label: t("Recently listed") },
            ]}
          />
          <button type="button" className={`mk-tool${picking ? " is-on" : ""}`} aria-pressed={picking} onClick={onPicking}>
            {picking ? t("Done") : t("Bulk buy")}
          </button>
        </div>
      </div>

      {open ? (
        <div className="mk-panel" id={panel}>
          <div className="mk-field">
            <span>{t("Price")}</span>
            <span className="mk-range">
              <input
                inputMode="decimal"
                autoComplete="off"
                placeholder={t("Lowest")}
                aria-label={t("Lowest price in SOSO")}
                value={query.min}
                maxLength={14}
                onChange={(e) => onChange({ ...query, min: e.target.value })}
              />
              <i aria-hidden="true">–</i>
              <input
                inputMode="decimal"
                autoComplete="off"
                placeholder={t("Highest")}
                aria-label={t("Highest price in SOSO")}
                value={query.max}
                maxLength={14}
                onChange={(e) => onChange({ ...query, max: e.target.value })}
              />
            </span>
          </div>
          {others.map((type) => {
            const chosen = query.traits[type];
            return (
              <div key={type} className="mk-field">
                <span>{type}</span>
                <Select
                  label={type}
                  value={chosen ?? ""}
                  onChange={(v) => setTrait(type, v)}
                  options={[
                    { value: "", label: t("Any") },
                    ...traitValues(pieces, type, matches, chosen).map(({ value, count }) => ({
                      value,
                      label: value,
                      note: count.toLocaleString("en-US"),
                    })),
                  ]}
                />
              </div>
            );
          })}
          {query.collection === "" ? <p className="mk-hint">{t("Choose a collection to filter by its traits.")}</p> : null}
        </div>
      ) : null}

      {groups.length > 2 ? answer : null}
    </div>
  );
}
