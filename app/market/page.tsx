"use client";

import { CYBEREATOR } from "@/lib/cybereator";
import { useT } from "@/lib/i18n";
import { useCybereatorOpened } from "@/hooks/useCybereatorOpened";
import { useCybereatorRarity } from "@/hooks/useCybereatorRarity";
import { useDeferredValue, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { useListingFeed } from "@/hooks/useListingFeed";
import { HEADLINE_COLLECTIONS, PINNED_COLLECTIONS } from "@/config/featured";
import { useActivity } from "@/hooks/useActivity";
import { TokenCard, TokenCardSkeleton } from "@/components/TokenCard";
import "@/styles/home.css";
import "@/styles/market.css";
import { MarketFilters } from "@/components/MarketFilters";
import { ShowMore } from "@/components/ShowMore";
import { collectionsOnSale, EVERYTHING, fromSearch, mainTrait, matcher, mixTop, otherTraits, toSearch, type MarketQuery } from "@/lib/marketView";
import { BulkBuyBar } from "@/components/BulkBuyBar";
import { MAX_BULK_BUY } from "@/lib/seaport";
import { useNextDraw } from "@/hooks/useNextDraw";
import type { SeaportOrder } from "@/hooks/useSeaportOrders";

/**
 * Where each pinned collection sits, by lower-cased address.
 *
 * Built once at module scope: it is two entries derived from a constant, and
 * rebuilding it inside the sort would hash an address per comparison.
 */
const PIN_RANK = new Map(PINNED_COLLECTIONS.map((a, i) => [a.toLowerCase(), i]));

/**
 * A finite rank for everything, so the comparator never does `Infinity -
 * Infinity` and hands `sort` a NaN — which is not a "leave these alone", it is
 * an undefined ordering.
 */
const pinRank = (address: string) => PIN_RANK.get(address.toLowerCase()) ?? PIN_RANK.size;

/**
 * Cards drawn at first, and per press of "Show more". The same sixty as a
 * collection page.
 *
 * The grid used to draw every listing on the chain at once. Measured cold on
 * 2026-09-30: 431 cards, 896 images and 10,247 elements, and the page's main
 * thread was blocked for 11 of its first 20 seconds, then for most of the next
 * ten as the book refreshed and every card re-rendered. Clicks waited behind
 * that and scrolling stuttered.
 */
const PAGE = 60;

/** Three rows of a wide screen: the shuffled mix that opens "All" (owner, 2026-12-25). */
const MIXED = 15;

/**
 * One shuffle per page load. Out here rather than in the component, so opening
 * a piece and coming back finds the same cards in the same places.
 */
const SHUFFLE = Math.random().toString(36);

export default function Market() {
  /* `tr`, not `t`: this page already calls each row `t`. */
  const tr = useT();
  const { address } = useAccount();
  const { tokens: listed, collections, isLoading, logsUnavailable } = useListingFeed();

  /**
   * Which listed collections anything actually vouches for.
   *
   * Built once here rather than looked up per card. A collection the feed knows
   * about only because Blockscout indexed it is vouched for by nothing.
   */
  const vouchedFor = useMemo(
    () => new Map(collections.map((c) => [c.address.toLowerCase(), c.vouched])),
    [collections],
  );
  /**
   * How many sales each collection has ever had.
   *
   * From the shared activity scan, which every page already runs and caches, so
   * this is a count over rows that are in memory rather than a request. It is
   * also deferred by 900 ms, which is deliberate: the grid draws in whatever
   * order it can immediately and settles into this one when the history lands,
   * rather than holding the page for it.
   */
  const { sales } = useActivity(undefined, undefined, { salesOnly: true });

  const tradesPerCollection = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sale of sales) {
      const key = sale.collection.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [sales]);

  /** What is being looked at: collection, filters, order. See `lib/marketView.ts`. */
  const [query, setQuery] = useState<MarketQuery>(EVERYTHING);
  /** This week's Treasure Box cut-off: boxes that count for the next draw lead the house order. */
  const { counts: inNextDraw } = useNextDraw();

  /**
   * How many cards are drawn. Tied to the view it was grown under, so changing
   * the sort or a filter starts again from the first page instead of drawing
   * three hundred cards of a new order.
   */
  const view = JSON.stringify(query);

  /**
   * Bulk buy (2026-10-09): "Bulk buy" turns the grid into a picker — a press on
   * a card picks it instead of opening it — and the bar at the bottom buys
   * every pick in one signature. Your own listings cannot be picked. Picks are
   * kept by order hash, so they survive a change of sort or filter.
   */
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Map<string, SeaportOrder>>(() => new Map());

  /**
   * Picks still for sale. The book re-checks every listing on chain every 25
   * seconds, so a pick somebody else buys drops out of `listed` well before
   * the index catches up; it then stops counting toward the total and the
   * bar says so. Kept in `picked` rather than deleted, so the bar can count
   * it, and so a pick that only blinked out during a refresh comes back.
   */
  const forSale = useMemo(
    () => new Set(listed.flatMap((t) => (t.listing === undefined ? [] : [t.listing.order.hash.toLowerCase()]))),
    [listed],
  );
  const stillPicked = [...picked.values()].filter(
    (o) => listed.length === 0 || forSale.has(o.hash.toLowerCase()),
  );
  const togglePick = (order: SeaportOrder) =>
    setPicked((m) => {
      const next = new Map(m);
      if (next.has(order.hash)) next.delete(order.hash);
      else if (stillPicked.length < MAX_BULK_BUY) next.set(order.hash, order);
      return next;
    });
  const stopPicking = () => {
    setPicking(false);
    setPicked(new Map());
  };
  const [paging, setPaging] = useState({ view, limit: PAGE });
  const limit = paging.view === view ? paging.limit : PAGE;
  /** Sixty more cards are drawn in the background, so the page still answers while they arrive. */
  const [growing, startGrowing] = useTransition();

  /**
   * The view is kept in the page's address: open a piece and come back, reload,
   * or send the link, and it is the same view. Read after the first paint
   * because the server draws this page without knowing the address's query.
   */
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    const at = fromSearch(window.location.search, PAGE);
    setQuery(at.query);
    setPaging({ view: JSON.stringify(at.query), limit: at.shown });
    setRestored(true);
  }, []);
  useEffect(() => {
    if (!restored) return;
    const search = toSearch(query, limit, PAGE);
    if (search !== window.location.search) {
      window.history.replaceState(null, "", `${window.location.pathname}${search}`);
    }
  }, [restored, query, limit]);

  const onSale = useMemo(() => collectionsOnSale(listed, pinRank), [listed]);

  /** Everything for sale in the chosen collection, which is what its filters are built from. */
  const pieces = useMemo(
    () => (query.collection === "" ? [] : listed.filter((t) => t.collection.toLowerCase() === query.collection)),
    [listed, query.collection],
  );
  const main = useMemo(() => mainTrait(pieces), [pieces]);
  const others = useMemo(() => otherTraits(pieces, main), [pieces, main]);

  /**
   * Opened / Sealed, for Cybereator (2026-11-10). Opened is read from the
   * opener contract's events, so it is right for every listing whether or not
   * its card has loaded.
   */
  const opened = useCybereatorOpened(query.collection === CYBEREATOR);
  const isOpened = useMemo(() => (opened === undefined ? undefined : (id: bigint) => opened.has(id.toString())), [opened]);

  /**
   * The grid follows the controls a beat behind. A button shows pressed at once
   * and typing a price never waits for sixty cards to redraw.
   */
  const settled = useDeferredValue(query);

  /**
   * "All", in the house order, opens on a mix of the two headline collections.
   * Cybereator's rarities come as one small list rather than from each piece's
   * own document, or the mix would reshuffle for as long as those trickle in.
   */
  const mixing = query.collection === "" && query.sort === "traded";
  const rarities = useCybereatorRarity(mixing);

  const visible = useMemo(() => {
    const matches = matcher(settled, main, isOpened);
    const rows = listed.filter((t) => matches(t));
    const { sort } = settled;

    const cheapestFirst = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
      const diff = a.listing!.price - b.listing!.price;
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    };

    const ordered = [...rows].sort((a, b) => {
      /**
       * The pinned collections first, then the busiest, then the cheapest
       * piece within each.
       *
       * ## Why anything jumps the queue at all
       *
       * Ranking by trades alone buries a collection on the day it ships, which
       * is the one day it most needs to be seen: the real SoDEX Treasure Box
       * went live with two listings and no sale history, and sat below every
       * collection that had been trading for weeks. No arithmetic fixes that —
       * a new collection has no history by definition — so it is a decision,
       * and it is written down in `PINNED_COLLECTIONS` alongside the same
       * decision for /collections rather than spelled out again here.
       *
       * Only in this sort. Picking "Price low" or "Newest" is somebody asking
       * a question, and quietly holding two collections above the answer would
       * make those controls lie. This one is the house's own order, which is
       * why it is labelled "Featured" and not "Most traded" — it was called
       * that, and with pinning in it the name would have been describing
       * something the list no longer is.
       *
       * ## Why the rest is still sales
       *
       * Counting SALES rather than listings on purpose — anyone can list
       * anything at any price, so listings measure intent and are free to
       * manufacture. A sale had a buyer.
       */
      if (sort === "traded") {
        /* Boxes that count for SoDEX's next draw lead the house order while
           the draws run (config/treasureDraw.ts). */
        const da = inNextDraw(a.collection, a.id) ? 0 : 1;
        const db = inNextDraw(b.collection, b.id) ? 0 : 1;
        if (da !== db) return da - db;

        const pa = pinRank(a.collection);
        const pb = pinRank(b.collection);
        if (pa !== pb) return pa - pb;

        const ta = tradesPerCollection.get(a.collection.toLowerCase()) ?? 0;
        const tb = tradesPerCollection.get(b.collection.toLowerCase()) ?? 0;
        if (ta !== tb) return tb - ta;
        return cheapestFirst(a, b);
      }

      /* By when it was listed. It compared token numbers, which says nothing
         about time and less than nothing between two collections. */
      if (sort === "recent") return Number(b.listing!.order.blockNumber - a.listing!.order.blockNumber);
      const n = cheapestFirst(a, b);
      return sort === "price-asc" ? n : -n;
    });

    if (sort !== "traded" || settled.collection !== "") return ordered;
    return mixTop(ordered, {
      collections: HEADLINE_COLLECTIONS,
      rarityOf: (t) => (t.collection.toLowerCase() === CYBEREATOR ? rarities?.get(t.id.toString()) : undefined) ?? t.tier,
      seed: SHUFFLE,
      size: MIXED,
    });
  }, [listed, settled, main, isOpened, tradesPerCollection, inNextDraw, rarities]);

  /**
   * There is no market-wide floor here, deliberately.
   *
   * A floor is the cheapest way to own a particular thing, so it does not
   * exist until you say which thing. This strip used to carry the minimum
   * across every listing on the chain: it read 2 SOSO on a page where The
   * Trenches started at 500, and calling that "the floor" described nothing
   * on screen. Relabelling it "lowest ask" made it honest and still left a
   * number nobody has a use for, so it is gone.
   *
   * The floor lives where it means something instead: beside the count, once a
   * collection is chosen, and it follows the filters. Press Epic and it is the
   * cheapest Epic. The buttons themselves carry a count and no price.
   */
  const from =
    settled.collection === ""
      ? undefined
      : visible.reduce<bigint | undefined>((low, t) => {
          const price = t.listing!.price;
          return low === undefined || price < low ? price : low;
        }, undefined);

  return (
    <section className="page section page-compact mk-page">
      {/*
        No heading, and nothing replacing it.

        It read "MARKET / Everything for sale on ValueChain" — an eyebrow
        repeating the nav item that is highlighted directly above it, over a
        sentence describing the grid the visitor is looking at. Neither told
        anybody anything they did not already know from having clicked Market,
        and together they were the first 61px of the page.

        The collections are the heading now: they say what is here, in counts,
        and they are a control rather than a caption.
      */}
      <MarketFilters
        query={query}
        onChange={setQuery}
        total={listed.length}
        collections={onSale}
        pieces={pieces}
        main={main}
        others={others}
        isOpened={isOpened}
        shown={visible.length}
        from={from}
        picking={picking}
        loading={isLoading && listed.length === 0}
        onPicking={() => (picking ? stopPicking() : setPicking(true))}
      />

      {logsUnavailable ? (
        <p className="portfolio-note">
          {listed.length === 0
            ? tr("Listings are taking longer than usual to load. Still trying.")
            : tr("The node would not serve event logs just now, so listings may be incomplete. Open a collection directly to see what is on offer in it.")}
        </p>
      ) : null}

      {(isLoading || logsUnavailable) && listed.length === 0 ? (
        <div className="grid-tokens">
          {Array.from({ length: 8 }, (_, i) => (
            <TokenCardSkeleton key={i} />
          ))}
        </div>
      ) : visible.length === 0 && listed.length > 0 ? (
        <div className="mk-none">
          <p>{tr("Nothing for sale matches these filters.")}</p>
          <button type="button" className="btn btn-sm" onClick={() => setQuery({ ...EVERYTHING, sort: query.sort })}>
            {tr("Clear filters")}
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="market-empty">
          <h3>{tr("Nothing is listed right now.")}</h3>
          <p className="muted">
            {tr(
              collections.length === 1
                ? "Nothing across {n} collection is on offer. Listings are non-custodial, so a piece only appears here once its owner puts it up."
                : "Nothing across {n} collections is on offer. Listings are non-custodial, so a piece only appears here once its owner puts it up.",
              { n: collections.length },
            )}
          </p>
          <div className="wrap-row mt-md">
            <Link className="btn btn-primary" href="/portfolio">
              {tr("List something you own")}
            </Link>
            <Link className="btn" href="/mint">
              {tr("Mint something first")}
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className={`grid-tokens mk-grid${settled === query ? "" : " is-changing"}`}>
            {visible.slice(0, limit).map((t) => (
              <TokenCard
                key={`${t.collection}-${t.id}`}
                token={t}
                collection={t.collection}
                collectionName={t.collectionName}
                listing={t.listing}
                owner={t.owner}
                viewerAddress={address}
                vouched={vouchedFor.get(t.collection.toLowerCase())}
                pick={
                  picking && t.listing !== undefined && (address === undefined || t.listing.seller.toLowerCase() !== address.toLowerCase())
                    ? { on: picked.has(t.listing.order.hash), toggle: () => togglePick(t.listing!.order) }
                    : undefined
                }
              />
            ))}
          </div>
          <ShowMore
            shown={Math.min(limit, visible.length)}
            total={visible.length}
            step={PAGE}
            busy={growing}
            onMore={() => startGrowing(() => setPaging({ view, limit: limit + PAGE }))}
          />
        </>
      )}

      {picking ? (
        <>
          {/* Room under the last row, so the bar never sits on top of it. */}
          <div className="mk-bulk-spacer" aria-hidden="true" />
          <BulkBuyBar
            picked={stillPicked}
            gone={picked.size - stillPicked.length}
            onClear={() => setPicked(new Map())}
            onDone={() => setPicked(new Map())}
          />
        </>
      ) : null}
    </section>
  );
}


