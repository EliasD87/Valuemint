"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useBlockNumber } from "wagmi";
import { useActivity, type ActivityRow } from "@/hooks/useActivity";
import { useAllCollections } from "@/hooks/useAllCollections";
import { formatSosoFixed, shortAddress, tinyAddress } from "@/lib/format";
import { Soso } from "@/components/Soso";
import { Pager, usePages } from "@/components/Pager";
import { EventTag, When, type TradeEvent } from "@/components/TradeCells";
import { avatarFor } from "@/config/covers";
import { stillUrl } from "@/lib/media";
import { useT } from "@/lib/i18n";
import "@/styles/activity.css";

/**
 * What this wallet has actually done, from its own side.
 *
 * The generic `Activity` panel is written from the chain's point of view: a
 * sale has a `from` and a `to` and no opinion about which of them is reading
 * it. That is right for a token page, where any visitor might be looking, and
 * wrong here — on your own portfolio the useful word is "Bought" or "Sold",
 * not "0x3680… → 0xF4cc…".
 *
 * Only the *voice* differs, and that is why this now borrows `activity.css`
 * for the panel, the list and the row. The two had drifted into different
 * tables — different badges, different columns, different rules for the
 * hairlines — and on the portfolio they sit a scroll apart from the collection
 * panels they are meant to match. The totals below are the only thing here
 * that `Activity` has no equivalent of.
 *
 * It costs nothing extra to render. `useActivity` runs one global scan shared
 * by every caller on the page, so this is the same rows the market already
 * fetched, filtered to one address.
 *
 * It used to carry Spent / Earned / Net above the list. Those are gone. Three
 * currency figures never fit the 21rem column this now lives in beside the
 * holdings — measured there, the values ran straight over each other and over
 * the cell dividers — and they were the wrong thing to lead with anyway: they
 * counted only what moved through this marketplace, so they were silent about
 * every piece bought elsewhere or still held, and "Net" was read as profit
 * while saying nothing about what anything is worth now. The header keeps the
 * honest part, which is how many trades settled.
 */

/** Same event, different word depending on which side you were. */
function eventOf(row: ActivityRow, me: string): TradeEvent {
  if (row.kind === "sale") return row.from?.toLowerCase() === me ? "sold" : "bought";
  return row.kind;
}

export function MyTrades({
  address,
  title = "Your trades",
  own = true,
}: {
  address: `0x${string}` | undefined;
  title?: string;
  /**
   * The viewer holds `address`. False on somebody else's /address page, where
   * "You" on every row would name the wrong person and the empty-state copy
   * would be talking to someone who is not the one it describes.
   */
  own?: boolean;
}) {
  const t = useT();
  const { rows, isLoading, logsUnavailable } = useActivity(undefined, undefined, {
    wallet: address,
  });

  const { data: head } = useBlockNumber({ query: { staleTime: 12_000 } });

  /* The same cached registry every page mounts; only used to name a row's
     collection, and a short address stands in until it answers. */
  const { collections } = useAllCollections();
  const nameFor = useMemo(() => {
    const names = new Map<string, string>();
    for (const c of collections) names.set(c.address.toLowerCase(), c.name);
    return (a: string) => names.get(a.toLowerCase()) ?? shortAddress(a as `0x${string}`, 4);
  }, [collections]);

  const me = address?.toLowerCase() ?? "";

  /**
   * Only settled trades are counted.
   *
   * A listing is an intention and an offer is a question; neither has moved a
   * piece. Counting them would make the figure look like activity rather than
   * results.
   */
  const totals = useMemo(() => {
    let bought = 0;
    let sold = 0;

    for (const r of rows) {
      if (r.kind !== "sale" || r.price === undefined) continue;
      if (r.from?.toLowerCase() === me) sold += 1;
      else if (r.to?.toLowerCase() === me) bought += 1;
    }
    return { bought, sold };
  }, [rows, me]);

  const { shown, top, pager } = usePages(rows, me);

  if (address === undefined) return null;

  const settled = totals.bought + totals.sold;

  const summary =
    settled > 0 ? (
      <>
        {t("{bought} bought · {sold} sold", { bought: totals.bought, sold: totals.sold })}
      </>
    ) : null;

  const body = (
    <>
      {isLoading && rows.length === 0 ? (
        <div className="act-list">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="skeleton act-skeleton" />
          ))}
        </div>
      ) : logsUnavailable ? (
        /* Absence of a read is not an absence of trades. */
        <p className="act-note">
          {own
            ? t("Your history could not be read — the node would not serve event logs. It is not empty; try again in a moment.")
            : t("This wallet's history could not be read — the node would not serve event logs. It is not empty; try again in a moment.")}
        </p>
      ) : rows.length === 0 ? (
        <p className="act-note">
          {own
            ? t("Nothing yet. Every piece you buy, sell, list or bid on through ValueMint shows up here, read straight from the chain.")
            : t("No trades on ValueMint yet. Anything this wallet buys, sells, lists or bids on shows up here.")}
        </p>
      ) : (
        /*
         * One fact to a column, one line of them to a row:
         *
         *   Event     Item                  Price   From / To          When
         *   ↙ Bought  ▣ #2485               53.00   from 0xb6…23bA   1m ago
         *               Cybereator
         *
         * It was three columns of two stacked facts, built for a 21rem sidebar
         * this no longer lives in: across a full page that left the price a
         * screen away from the piece, and "You" down every row. The event is a
         * tag with its own icon, so a sale and a purchase differ at a glance
         * and not only by a word.
         *
         * Narrow, the event moves in beside the number and the time goes under
         * the price; the other party is left out, a tap away on the piece.
         */
        <div className="tr-scroll">
          <table className="tr-table tr-trades">
            <thead>
              <tr>
                <th scope="col" className="tr-wide">
                  {t("Event")}
                </th>
                <th scope="col">{t("Item")}</th>
                <th scope="col" className="tr-num">
                  {t("Price")}
                </th>
                <th scope="col" className="tr-wide">
                  {t("From / To")}
                </th>
                <th scope="col" className="tr-num tr-wide">
                  {t("When")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const event = eventOf(r, me);
                const name = nameFor(r.collection);
                const art = avatarFor(r.collection);
                const when = <When block={r.blockNumber} head={head} />;

                return (
                  <tr key={`${r.blockNumber}-${r.logIndex}-${r.kind}-${r.tokenId}`}>
                    <td className="tr-wide">
                      <EventTag event={event} />
                    </td>

                    <td className="tr-item">
                      <span className="tr-what">
                        {/* The collection's picture, one of our own files: a
                            piece's own art would be a read per row. */}
                        <span className="tr-thumb" aria-hidden="true">
                          {art === undefined ? null : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={stillUrl(art, 96)} alt="" loading="lazy" decoding="async" />
                          )}
                        </span>
                        <span className="tr-names">
                          <span className="tr-l1">
                            {r.collectionOffer === true ? (
                              /* Any piece or a trait: no single token, so no "#0" and no link. */
                              <span className="tr-piece">{t("Collection offer")}</span>
                            ) : (
                              <Link
                                className="tr-piece"
                                href={`/token/${r.collection}/${r.tokenId}`}
                                prefetch={false}
                              >
                                #{r.tokenId.toString()}
                              </Link>
                            )}
                            {r.amount > 1n ? (
                              <span className="act-amount">&times;{r.amount.toString()}</span>
                            ) : null}
                            <span className="tr-narrow">
                              <EventTag event={event} />
                            </span>
                          </span>
                          <span className="tr-l2 tr-coll" title={name}>
                            {name}
                          </span>
                        </span>
                      </span>
                    </td>

                    <td className="tr-num">
                      {r.price === undefined ? (
                        <span className="dim">&mdash;</span>
                      ) : (
                        <span className="tr-price">
                          <Soso size={13}>{formatSosoFixed(r.price)}</Soso>
                        </span>
                      )}
                      <span className="tr-l2 tr-narrow">{when}</span>
                    </td>

                    <td className="tr-parties tr-wide">
                      <Party event={event} from={r.from} to={r.to} />
                    </td>

                    <td className="tr-num tr-wide">{when}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pager {...pager} />
    </>
  );

  return (
    <div className="act-panel tr-panel" ref={top}>
      <div className="act-head">
        <p className="act-title">{t(title)}</p>
        {summary === null ? null : <span className="act-count">{summary}</span>}
      </div>
      {body}
    </div>
  );
}

/**
 * Who was on the other side, and which way it went.
 *
 * Only the other side: this is one wallet's history, and its own name on every
 * row hid the address that changes. Nobody is a dash: a listing has a maker
 * and no taker until it sells.
 */
function Party({
  event,
  from,
  to,
}: {
  event: TradeEvent;
  from: `0x${string}` | undefined;
  to: `0x${string}` | undefined;
}) {
  const t = useT();
  const other = event === "bought" ? from : event === "sold" ? to : undefined;
  if (other === undefined) return <span className="dim">&mdash;</span>;
  return (
    <>
      <span className="tr-way">{event === "bought" ? t("from") : t("to")}</span>{" "}
      <Link className="tr-addr" href={`/address/${other}`} title={other}>
        {tinyAddress(other)}
      </Link>
    </>
  );
}
