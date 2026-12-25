"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useBlockNumber } from "wagmi";
import { useActivity, type ActivityRow } from "@/hooks/useActivity";
import { useAllCollections } from "@/hooks/useAllCollections";
import { useMinters } from "@/hooks/useMinters";
import { PulseVolume } from "@/components/PulseVolume";
import { Select } from "@/components/Select";
import { Soso } from "@/components/Soso";
import { isHidden } from "@/config/hidden";
import { agoLong } from "@/lib/ago";
import { formatSoso, formatSosoFixed, shortAddress } from "@/lib/format";
import { useT } from "@/lib/i18n";
/* `.page`, `.section` and `.dim` live in `home.css`, the same way /market,
   /mint and /portfolio reach them. */
import "@/styles/home.css";
/* `.act-kind` — the coloured dot and word on every event — and `.act-note`.
   Imported here, not borrowed: without it the dots appeared only after
   visiting a page that happened to load this sheet first, and a direct visit
   or a refresh showed the words with no colour at all. */
import "@/styles/activity.css";
import "@/styles/pulse.css";

/**
 * The market, all of it, on one screen.
 *
 * `/activity` answers "what happened to this piece" and answers it well. It
 * cannot answer "what is this market doing", because a list is read a row at a
 * time and a market is a shape — where the asks cluster, which ones nobody
 * took, whether today looks like yesterday. This page is that shape, and the
 * list is one click away for anyone who wants the record instead.
 *
 * It costs nothing. Every figure below is a fold over `useActivity(undefined)`
 * — the same react-query entry `/activity` and every history panel on the site
 * already share, keyed without a collection precisely so that they do. No
 * artwork is loaded, no metadata resolved, no token read. The only other hook
 * here is `useAllCollections`, the cached multicall the home page, /collections
 * and /market all mount anyway, used for one thing: turning an address into a
 * name. If the registry has not answered, the page renders complete with short
 * addresses instead.
 *
 * Deliberately no timer. There are already twenty-odd `refetchInterval`s in
 * this app and this page does not need the twenty-first: react-query refetches
 * on window focus, so coming back to the tab is the refresh, and the button in
 * the controls is there for anyone who wants it sooner.
 *
 *
 * WHY THE WINDOW IS SHORT, AND IT IS NOT A LIMIT
 * ----------------------------------------------
 * The feed reads Seaport's own logs, and Seaport went live on ValueChain at
 * block 14,407,869 — 16 September 2026. "Everything" really is everything: the
 * full life of this marketplace's trading engine, currently under a week.
 *
 * Nothing here truncates it. `orderBookFloor` caps a scan at ~108 days and does
 * not bite for another three months; the index holds the same range. Trades
 * older than that date exist, but they settled through ValueChainMarketplace v3
 * (paused the same day) and its `Sale`/`Listed`/`OfferMade` events, which this
 * feed does not decode. Showing them means reading three retired contracts with
 * a different ABI and merging two event vocabularies into one row type — real
 * work, not a constant to raise.
 */

/** ValueChain's block time, measured. Shared with `Activity` and `PulseVolume`. */
const SECONDS_PER_BLOCK = 2.065;

const LABEL: Record<ActivityRow["kind"], string> = {
  sale: "Sold",
  listed: "Listed",
  cancelled: "Delisted",
  offer: "Offer",
};

/** How many of the newest events the readable stream carries. */
const STREAM = 18;

/** How many collections the movers table names before it stops. */
const MOVERS = 6;

/**
 * How far back to look.
 *
 * Trading here is bursty — quiet days and then forty events in an evening — so
 * a single fixed window is wrong twice over: wide enough to hold the history
 * and the busy evening is a smear at one edge, narrow enough to spread that
 * evening out and the history is gone. This is a filter over rows already in
 * memory, so switching costs nothing and fetches nothing.
 *
 * `value` is the dropdown's key; "all" stands for no limit.
 */
const WINDOWS: { value: string; label: string; hours?: number }[] = [
  { value: "24", label: "Last 24 hours", hours: 24 },
  { value: "168", label: "Last 7 days", hours: 24 * 7 },
  { value: "all", label: "All time" },
];

/**
 * What the server already knows when it renders this page (app/stats/page.tsx).
 *
 * The rows themselves arrive through the query cache, under the same keys the
 * browser would have fetched them with. These are the two things that are not
 * rows: the chain head, which dates every event and bounds every window, and
 * the collection names, which the registry otherwise supplies a moment later.
 */
export interface StatsSeed {
  /** Decimal block number. */
  head?: string;
  /** Lower-case address to name. */
  names?: Record<string, string>;
}

export function StatsView({ seed }: { seed?: StatsSeed }) {
  const t = useT();
  const { rows: feed, isLoading, logsUnavailable, logsPartial, refetch } = useActivity(undefined);
  /**
   * Every sale, on its own.
   *
   * The feed above is capped at the newest 2,000 events of every kind, and
   * listings and offers are most of them: on 2026-10-06 the cap reached back
   * only to 22 September, so the first week of trading fell off the end and
   * "SOSO settled" read about 16k when every sale summed to more (327 of 376
   * sales). Sales alone are a few hundred rows, so their whole history is
   * fetched separately and stands in for the capped copy of them.
   */
  const { rows: everySale, isLoading: salesLoading } = useActivity(undefined, undefined, { salesOnly: true });
  const all = useMemo(() => {
    if (everySale.length === 0) return feed;
    const merged = [...feed.filter((r) => r.kind !== "sale"), ...everySale];
    merged.sort((x, y) =>
      x.blockNumber === y.blockNumber ? y.logIndex - x.logIndex : x.blockNumber > y.blockNumber ? -1 : 1,
    );
    return merged;
  }, [feed, everySale]);
  const { collections } = useAllCollections();
  /** Wallets that minted here, which the marketplace events alone never showed. */
  const { minters, loading: mintersLoading } = useMinters();

  /** Twelve seconds of staleness cannot change what "3 hours ago" says. */
  const { data: liveHead } = useBlockNumber({ query: { staleTime: 12_000 } });
  const head = liveHead ?? (seed?.head === undefined ? undefined : BigInt(seed.head));

  const [hours, setHours] = useState<number | undefined>(undefined);

  /** Whether the event list shows every row in the window, in place. */
  const [showAll, setShowAll] = useState(false);

  /**
   * Hidden collections are hidden here too.
   *
   * Not a detail: SoDEX's two retired test contracts carry 9,623 test boxes
   * between them, which is most of the events this chain has ever produced. On
   * a page whose whole claim is "this is what the market is doing", leaving
   * them in would make the picture almost entirely a picture of a test.
   */
  const visible = useMemo(() => all.filter((r) => !isHidden(r.collection)), [all]);

  /**
   * Nothing to show yet, as opposed to nothing to show.
   *
   * `visible.length` and not `rows.length`: a refetch with the window narrowed
   * to an empty stretch is not a loading page, and treating it as one would
   * replace a true answer with a shimmer.
   */
  const loading = (isLoading || salesLoading) && visible.length === 0;

  /**
   * The chosen window, or everything.
   *
   * Every figure on the page reads from this rather than from `visible`, so the
   * counts, the movers and the chart always describe the same span. A stat row
   * that quietly stayed all-time under a 24-hour chart would be the worst of
   * both.
   */
  /** The first block of the chosen window; undefined for all time. */
  const floor = useMemo(() => {
    if (hours === undefined || head === undefined) return undefined;
    const back = BigInt(Math.round((hours * 3600) / SECONDS_PER_BLOCK));
    return head < back ? undefined : head - back;
  }, [hours, head]);

  const rows = useMemo(
    () => (floor === undefined ? visible : visible.filter((r) => r.blockNumber >= floor)),
    [visible, floor],
  );

  const nameFor = useMemo(() => {
    const names = new Map<string, string>();
    for (const c of collections) names.set(c.address.toLowerCase(), c.name);
    /**
     * The server's names last, so they win: each is the contract's own
     * `name()`, and the registry starts from `config/known.ts` labels before
     * the explorer answers. Letting the registry win made a name change
     * spelling a second after the page appeared.
     */
    for (const [address, name] of Object.entries(seed?.names ?? {})) names.set(address, name);
    return (address: string) => names.get(address.toLowerCase());
  }, [collections, seed?.names]);

  const stats = useMemo(() => {
    const traders = new Set<string>();
    const seen = new Set<string>();
    let volume = 0n;
    let sales = 0;
    let listings = 0;
    let offers = 0;

    for (const row of rows) {
      seen.add(row.collection.toLowerCase());
      if (row.from !== undefined) traders.add(row.from.toLowerCase());
      if (row.to !== undefined) traders.add(row.to.toLowerCase());

      if (row.kind === "sale") {
        sales += 1;
        volume += (row.price ?? 0n) * row.amount;
      }
      if (row.kind === "listed") listings += 1;
      if (row.kind === "offer") offers += 1;
    }

    const oldest = rows[rows.length - 1]?.blockNumber;
    const newest = rows[0]?.blockNumber;
    const span =
      oldest === undefined || newest === undefined
        ? undefined
        : (Number(newest - oldest) * SECONDS_PER_BLOCK) / 3600;

    /**
     * Wallets that minted in the window join the count. "Wallets involved"
     * counted only listings, offers and sales, so everyone who minted or
     * claimed and never traded — most Trenches claimers — was missing.
     * Treasure Box and Cybereator mints are not in this list (lib/minters.ts).
     */
    for (const [wallet, block] of minters ?? []) {
      if (floor === undefined || BigInt(block) >= floor) traders.add(wallet);
    }

    return { traders: traders.size, collections: seen.size, volume, sales, listings, offers, span };
  }, [rows, minters, floor]);

  /** Who is actually moving, by what settled rather than by what was asked. */
  const movers = useMemo(() => {
    const byCollection = new Map<
      string,
      { address: `0x${string}`; events: number; sales: number; volume: bigint }
    >();

    for (const row of rows) {
      const key = row.collection.toLowerCase();
      const entry = byCollection.get(key) ?? {
        address: row.collection,
        events: 0,
        sales: 0,
        volume: 0n,
      };
      entry.events += 1;
      if (row.kind === "sale") {
        entry.sales += 1;
        entry.volume += (row.price ?? 0n) * row.amount;
      }
      byCollection.set(key, entry);
    }

    return [...byCollection.values()]
      .sort((a, b) => (b.volume === a.volume ? b.events - a.events : b.volume > a.volume ? 1 : -1))
      .slice(0, MOVERS);
  }, [rows]);

  const busiest = movers[0]?.volume ?? 0n;

  /** A block, dated. The same conversion `Activity` uses, and just as approximate. */
  const when = (block: bigint) =>
    head === undefined
      ? `#${block.toString()}`
      : agoLong(t, Math.floor(Date.now() / 1000) - Number(head - block) * SECONDS_PER_BLOCK);

  /**
   * The widest values each column will hold, as a few invisible rows.
   *
   * The list's columns size to their widest cell, and the older events carry
   * longer numbers and bigger prices than the newest eighteen — so opening the
   * list used to widen those columns and squeeze the names. The first fix
   * rendered every row in the window and hid all but eighteen: correct, and
   * 3,800 extra elements, which is what made switching theme on this page
   * freeze for a second. Only the widest entry per column matters, so these
   * rows carry just that: the three longest strings in each, three rows in
   * all, whatever the size of the window. Digits are tabular, so the longest
   * string is the widest; three candidates cover the words that are not.
   */
  const sizers = useMemo(() => {
    const longest = (values: string[]) =>
      [...new Set(values)].sort((a, b) => b.length - a.length).slice(0, 3);
    const kinds = longest(rows.map((r) => t(LABEL[r.kind])));
    const ids = longest(rows.map((r) => `#${r.tokenId.toString()}`));
    const prices = longest(rows.map((r) => (r.price === undefined ? "" : formatSosoFixed(r.price))));
    const whens = longest(rows.map((r) => when(r.blockNumber)));
    return [0, 1, 2].map((i) => ({
      kind: kinds[i] ?? "",
      id: ids[i] ?? "",
      price: prices[i] ?? "",
      when: whens[i] ?? "",
    }));
    // `when` reads `head`, which is in the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, head, t]);

  return (
    <section className="page section pulse">
      <div className="head">
        <h2 className="pulse-title">{t("ValueMint Stats")}</h2>
      </div>

      {logsUnavailable ? null : (
        <div className="pulse-controls">
          {/* The site's own dropdown, the one /market sorts with, rather than a
              row of three pills: the window is a setting you change now and
              then, not the thing the page is about, and three chips at full
              size were the loudest element above the data. */}
          <Select
            className="pulse-window"
            label={t("Time range")}
            value={WINDOWS.find((w) => w.hours === hours)?.value ?? "all"}
            onChange={(v) => setHours(WINDOWS.find((w) => w.value === v)?.hours)}
            options={WINDOWS.map(({ value, label }) => ({ value, label: t(label) }))}
          />

          {/* The controls are up before the data, so the page has its shape
              from the first paint and nothing jumps when the rows land. The
              count is the one part that cannot be honest yet — "0 events" is a
              claim about the market, not a loading state. */}
          {loading ? (
            <span className="skeleton pulse-bar" style={{ width: "9rem", height: "11px" }} />
          ) : (
            <span className="pulse-span dim">
              {stats.span === undefined
                ? t(rows.length === 1 ? "{count} event" : "{count} events", { count: rows.length })
                : stats.span < 48
                  ? t(rows.length === 1 ? "{count} event across {n} hours" : "{count} events across {n} hours", {
                      count: rows.length,
                      n: Math.round(stats.span),
                    })
                  : t(rows.length === 1 ? "{count} event across {n} days" : "{count} events across {n} days", {
                      count: rows.length,
                      n: Math.round(stats.span / 24),
                    })}
            </span>
          )}

          <button className="pulse-refresh" type="button" onClick={() => void refetch()}>
            {t("Refresh")}
          </button>
        </div>
      )}

      {loading ? (
        <Waiting />
      ) : logsUnavailable ? (
        /* "Nothing traded" and "we could not read what traded" are different
           statements, and only the second is ever true after a refused scan. */
        <p className="act-note">
          {t("Event logs could not be read just now. This is not an empty market — try again in a moment.")}
        </p>
      ) : visible.length === 0 ? (
        <p className="act-note">{t("Nothing has traded here yet.")}</p>
      ) : rows.length === 0 ? (
        /* An empty window is a fact about the window, not about the market.
           Saying "nothing has traded" here would be false, and the rows are
           still in memory one click away. */
        <p className="act-note">
          {t("Nothing traded in this window. The full record has {count} events.", { count: visible.length })}
        </p>
      ) : (
        <>
          <Ticker rows={rows} nameFor={nameFor} />

          <ul className="pulse-figures">
            <li>
              {/* Held until every sale has landed: the feed alone stops at
                  2,000 events and undercounts, and a figure that settled low
                  then jumped read as wrong. */}
              <Figure pending={salesLoading}>{stats.sales}</Figure>
              <span className="pulse-cap">{t("pieces sold")}</span>
            </li>
            <li>
              {/* The bare figure, with the unit in the caption. `Soso` sets
                  `white-space: nowrap`, and mark plus figure plus "SOSO" does
                  not fit a half-width tile on a phone — it was clipped to
                  "2996.03 SOS". A stat tile's caption is where a unit belongs
                  anyway, and it makes all six figures read alike. */}
              <Figure pending={salesLoading}>{formatSoso(stats.volume, 2)}</Figure>
              {/* "through Seaport" was plumbing showing through the paint. */}
              <span className="pulse-cap">{t("SOSO settled")}</span>
            </li>
            <li>
              <Figure>{stats.listings}</Figure>
              <span className="pulse-cap">{t("listings written")}</span>
            </li>
            <li>
              <Figure>{stats.offers}</Figure>
              <span className="pulse-cap">{t("offers made")}</span>
            </li>
            <li>
              {/* Held until the minters land (lib/minters.ts). Traders alone
                  are most of the figure and none of the claimers, so showing
                  them first meant a number that visibly climbed. */}
              <Figure pending={mintersLoading}>{stats.traders}</Figure>
              <span className="pulse-cap">{t("wallets involved")}</span>
            </li>
            <li>
              <Figure>{stats.collections}</Figure>
              <span className="pulse-cap">{t("collections moving")}</span>
            </li>
          </ul>

          {/* Series come from `visible`, not `rows`: a collection keeps its
              colour when the window changes, rather than being repainted
              because a quieter one ranked higher this week. */}
          <PulseVolume rows={rows} all={visible} head={head} hours={hours} nameFor={nameFor} />

          <div className="pulse-split">
            <div className="pulse-panel">
              <p className="pulse-panel-title">{t("What is moving")}</p>
              <ul className="pulse-movers">
                {movers.map((m) => (
                  <li key={m.address}>
                    <Link className="pm-name" href={`/collection/${m.address}`}>
                      {nameFor(m.address) ?? shortAddress(m.address)}
                    </Link>
                    <span className="pm-bar" aria-hidden="true">
                      {/* Width against the busiest, so the column is a
                          comparison rather than six full bars. */}
                      <i
                        style={{
                          width:
                            busiest === 0n ? "0%" : `${Number((m.volume * 100n) / busiest)}%`,
                        }}
                      />
                    </span>
                    <span className="pm-figure">
                      {/* Two fixed places, so the column has one decimal point
                          to read down. Dust says "<0.01" rather than "0.00",
                          which would read as "nothing sold here". */}
                      <Soso size={14}>{formatSosoFixed(m.volume)}</Soso>
                    </span>
                    {/* The footnote that explained this column is gone; the
                        column explains itself on hover instead. */}
                    <span className="pm-events dim" title={t("Sales / total events")}>
                      {m.sales}/{m.events}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pulse-panel">
              <p className="pulse-panel-title">{t("As it happened")}</p>
              {/* The newest few, or — one click — every event in the window,
                  here in the same columns, scrolling inside the panel rather
                  than sending anyone off to another page to read the rest.
                  Focusable when it scrolls, so a keyboard can scroll it too. */}
              <div
                id="ps-list"
                className={`ps-scroll${showAll ? " is-open" : ""}`}
                tabIndex={showAll ? 0 : undefined}
                role={showAll ? "region" : undefined}
                aria-label={showAll ? t("Every event in this window") : undefined}
              >
                <ul className="pulse-stream">
                  {/* First, so the last real row keeps `:last-child`. See
                      `sizers` for why these exist. */}
                  {sizers.map((s, i) => (
                    <li key={`sizer-${i}`} className="is-sizer" aria-hidden="true">
                      <span className="act-kind act-kind-listed">{s.kind}</span>
                      <span className="ps-what" />
                      <span className="ps-id">{s.id}</span>
                      <span className="ps-price">
                        {s.price === "" ? (
                          <span className="dim">&mdash;</span>
                        ) : (
                          <Soso size={14}>{s.price}</Soso>
                        )}
                      </span>
                      <span className="ps-when dim">{s.when}</span>
                    </li>
                  ))}
                  {(showAll ? rows : rows.slice(0, STREAM)).map((row) => (
                    <li key={`${row.blockNumber}-${row.logIndex}-${row.kind}-${row.tokenId}`}>
                      <span className={`act-kind act-kind-${row.kind}`}>{t(LABEL[row.kind])}</span>
                      {/* Collection and token in columns of their own, so the
                          numbers line up down the list instead of trailing
                          names of every length. The name goes to the
                          collection, the number to the piece. */}
                      <Link className="ps-what" href={`/collection/${row.collection}`}>
                        {nameFor(row.collection) ?? shortAddress(row.collection)}
                      </Link>
                      {row.collectionOffer === true ? (
                        /* An offer on any piece or a trait names no token: say how
                           many it is for instead of a "#0" that does not exist. */
                        <span className="ps-id">{row.amount > 1n ? `×${row.amount.toString()}` : t("any")}</span>
                      ) : (
                        <Link className="ps-id" href={`/token/${row.collection}/${row.tokenId}`} prefetch={false}>
                          #{row.tokenId.toString()}
                        </Link>
                      )}
                      <span className="ps-price">
                        {row.price === undefined ? (
                          <span className="dim">&mdash;</span>
                        ) : (
                          <Soso size={14}>{formatSosoFixed(row.price)}</Soso>
                        )}
                      </span>
                      <span className="ps-when dim">{when(row.blockNumber)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {rows.length > STREAM ? (
                <button
                  type="button"
                  className="ps-more"
                  aria-expanded={showAll}
                  aria-controls="ps-list"
                  onClick={() => {
                    /* Collapsing from deep in the list would otherwise leave
                       the box scrolled past the rows it keeps. */
                    if (showAll) document.getElementById("ps-list")?.scrollTo({ top: 0 });
                    setShowAll((open) => !open);
                  }}
                >
                  {showAll ? t("Show less") : t("Show all {count} events", { count: rows.length })}
                  <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                    <path
                      d="M2.5 4.5 6 8l3.5-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              ) : null}
            </div>
          </div>

          {logsPartial ? (
            <p className="act-note">
              {t("Some event types could not be read, so this picture is incomplete.")}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * The page before it has anything to say.
 *
 * Built from the real classes, so the shimmer occupies the geometry the data
 * will occupy: the same six-tile grid, the same two panels, the same frame for
 * the chart. A skeleton that is merely a grey rectangle buys nothing — the
 * page still jumps when the rows land, which is the cost this exists to avoid.
 *
 * The wait is real and worth naming. `useActivity` holds itself back 900ms so
 * the reads a page actually paints with go first, then the index answers, then
 * a few hundred logs are decoded. That is a second or more of nothing, and a
 * bare shimmer says only "something".
 *
 * The phrases cycle rather than advance. Nothing here ticks off a completed
 * step, because the page cannot see those boundaries and a progress bar that
 * invents them is a lie told with an animation — these name the parts of one
 * job that is genuinely in flight.
 */
/**
 * One of the six figures: the number, or a placeholder of its shape while a
 * part of it is still arriving.
 *
 * No counting up (removed 2026-10-30). The page renders on the server with
 * its numbers already known, so animating to them only made a finished page
 * look like it was still working; and a figure that is not final yet is
 * better left out than shown climbing to where it will land.
 */
function Figure({ children, pending = false }: { children: ReactNode; pending?: boolean }) {
  const t = useT();
  return (
    <span className="pulse-fig">
      {pending ? <span className="skeleton pulse-fig-wait" aria-label={t("Loading")} /> : children}
    </span>
  );
}

function Waiting() {
  const t = useT();
  const stages = [
    "Reading Seaport's logs",
    "Decoding orders",
    "Counting wallets and collections",
    "Adding up the volume",
  ];

  /*
   * Cycled in JavaScript, and the text is text.
   *
   * The first version stacked all four and cross-faded them in CSS, with the
   * first given `opacity: 1` as the at-rest fallback. That fallback does not
   * work: an infinite animation's 0% keyframe wins over the base rule, so any
   * document that is not running animations — a backgrounded tab, a frozen
   * compositor, print — showed an empty line where the status should be.
   * Measured in that state: computed opacity 0 on all four.
   *
   * This is the same shape as the bug that once rendered the hero deck blank,
   * and the rule it broke is the one this project already wrote down: content
   * must never be reachable only through an animation. So the phrase is plain
   * visible text and the timer only swaps which one. If the timer is throttled
   * to nothing, the first phrase simply stays — still true, still legible.
   */
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setStage((s) => s + 1), 2000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="pulse-waiting">
      <p className="pulse-stage" role="status">
        <i className="pulse-stage-dot" aria-hidden="true" />
        <span className="pulse-stage-line">{t(stages[stage % stages.length]!)}</span>
      </p>

      <div className="pulse-ticker pulse-ticker-wait" aria-hidden="true">
        <div className="pt-run">
          {[132, 88, 164, 104, 148, 92, 176, 116].map((w, i) => (
            <span key={i} className="skeleton pulse-bar" style={{ width: `${w}px`, height: "11px" }} />
          ))}
        </div>
      </div>

      <ul className="pulse-figures" aria-hidden="true">
        {["3.5rem", "6rem", "4rem", "2.5rem", "3rem", "2.5rem"].map((w, i) => (
          <li key={i}>
            <span className="skeleton pulse-bar" style={{ width: w, height: "22px" }} />
            <span className="skeleton pulse-bar" style={{ width: "5.5rem", height: "10px" }} />
          </li>
        ))}
      </ul>

      <div className="pv pv-wait skeleton" aria-hidden="true" />

      <div className="pulse-split" aria-hidden="true">
        {[0, 1].map((panel) => (
          <div className="pulse-panel" key={panel}>
            <span className="skeleton pulse-bar" style={{ width: "7rem", height: "10px" }} />
            <div className="pulse-wait-rows">
              {Array.from({ length: panel === 0 ? MOVERS : 8 }, (_, i) => (
                <span
                  key={i}
                  className="skeleton pulse-bar"
                  style={{ width: `${96 - i * 4}%`, height: "14px" }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The newest events, moving.
 *
 * Content first, motion second: the track renders in place and is legible at
 * `translateX(0)`, so a reader who never sees the animation — reduced motion,
 * a frozen compositor, an animation that simply fails to start — still gets
 * every word. That failure has shipped here before, in the hero deck.
 */
function Ticker({
  rows,
  nameFor,
}: {
  rows: ActivityRow[];
  nameFor: (address: string) => string | undefined;
}) {
  const t = useT();
  const feed = rows.slice(0, 24);

  const item = (row: ActivityRow, index: number) => (
    <span className="pt-item" key={`${row.blockNumber}-${row.logIndex}-${index}`}>
      <i className={`pt-dot pt-${row.kind}`} />
      <b>{nameFor(row.collection) ?? shortAddress(row.collection)}</b>
      <span className="dim">
        {row.collectionOffer === true
          ? row.amount > 1n
            ? `×${row.amount.toString()}`
            : t("any piece")
          : `#${row.tokenId.toString()}`}
      </span>
      {t(LABEL[row.kind]).toLowerCase()}
      {row.price === undefined ? null : <b>{formatSoso(row.price)} SOSO</b>}
    </span>
  );

  return (
    /* Out of the accessibility tree entirely. Every event in here is also in
       the stream panel below, in order and without the motion, so a reader
       using this page as text loses nothing and is spared the same feed
       twice. */
    <div className="pulse-ticker" aria-hidden="true">
      <div className="pt-track">
        {/* Twice, so the loop has somewhere to go. */}
        <div className="pt-run">{feed.map(item)}</div>
        <div className="pt-run">{feed.map(item)}</div>
      </div>
    </div>
  );
}
