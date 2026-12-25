"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount, useBlockNumber } from "wagmi";
import { MAX_ACTIVITY_ROWS, useActivity, type ActivityRow } from "@/hooks/useActivity";
import { useGenericTokens } from "@/hooks/useGenericTokens";
import { useBurnedListedTokens } from "@/hooks/useSeaportOrders";
import { avatarFor } from "@/config/covers";
import { Soso } from "@/components/Soso";
import { ArrowRight } from "@/components/Arrows";
import { Pager, usePages } from "@/components/Pager";
import { EventTag, Wallet, When } from "@/components/TradeCells";
import { formatSoso } from "@/lib/format";
import { pieceArt } from "@/lib/pieceArt";
import { useT } from "@/lib/i18n";
import "@/styles/activity.css";

/**
 * What has happened here, newest first.
 *
 * A token page gets the ten latest and a link to the rest; a collection's own
 * tab and `/activity` get everything, ten to a page, with a filter (owner,
 * 2026-12-25). The same table as the portfolio's trades, so a sale reads the
 * same wherever it is met.
 *
 * Times, not block numbers. Turning a block into a timestamp properly costs a
 * `getBlock` per row, so the distance from the chain head is converted at
 * ValueChain's block time instead; see `When`.
 */

const KINDS = [
  { key: "all", label: "All" },
  { key: "sale", label: "Sales" },
  { key: "listed", label: "Listings" },
  { key: "offer", label: "Offers" },
] as const;

export function Activity({
  collection,
  tokenId,
  /** Rows shown where the panel is a glance rather than the record. */
  limit = 10,
  title = "Activity",
  /** Every row, ten to a page, with a filter, and no link to anywhere fuller. */
  full = false,
  /**
   * Mark listings whose token has since been burned.
   *
   * Only worth asking where the page already reads the order book for its own
   * prices — the collection page and the token page — because there it is free.
   * Off elsewhere so that drawing a word never starts a log scan. See
   * `useBurnedListedTokens`.
   */
  markBurned = false,
}: {
  collection: `0x${string}` | undefined;
  /** Omit for a whole collection's history. */
  tokenId?: bigint;
  limit?: number;
  title?: string;
  full?: boolean;
  markBurned?: boolean;
}) {
  const { rows, isLoading, logsUnavailable, logsPartial } = useActivity(collection, tokenId);
  const t = useT();

  /**
   * Which of these tokens have since been burned.
   *
   * Costs nothing: the order book already reads `ownerOf` for every standing
   * order to decide whether it can be filled, and this is the orders where
   * that read reverted.
   */
  const { burned } = useBurnedListedTokens(markBurned);

  /** One read, shared by every row and by every other panel on the page. */
  const { data: head } = useBlockNumber({ query: { staleTime: 12_000 } });

  const [kind, setKind] = useState<(typeof KINDS)[number]["key"]>("all");
  const matching = useMemo(() => (kind === "all" ? rows : rows.filter((r) => r.kind === kind)), [rows, kind]);

  const paged = usePages(matching, `${collection}-${tokenId}-${kind}`);
  const shown = full ? paged.shown : rows.slice(0, limit);

  /** `?collection=` alone is the whole collection; adding a token narrows it. */
  const allHref = `/activity${collection === undefined ? "" : `?collection=${collection}`}${
    collection !== undefined && tokenId !== undefined ? `&token=${tokenId.toString()}` : ""
  }`;

  return (
    <div className="act-panel tr-panel" ref={paged.top}>
      <div className="act-head">
        {full && rows.length > 0 ? (
          <div className="act-switch" role="group" aria-label={t("Show")}>
            {KINDS.map((k) => (
              <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>
                {t(k.label)}
              </button>
            ))}
          </div>
        ) : (
          <p className="act-title">{t(title)}</p>
        )}
        {!full && rows.length > shown.length ? (
          <span className="act-count">
            {t("{shown} of {total}", { shown: shown.length, total: rows.length.toLocaleString("en-US") })}
          </span>
        ) : matching.length > 0 ? (
          <span className="act-count">
            {/* At the cap it is the newest of more, not all there are. */}
            {matching.length >= MAX_ACTIVITY_ROWS
              ? t("Latest {count} events", { count: matching.length.toLocaleString("en-US") })
              : matching.length === 1 ? t("1 event") : t("{count} events", { count: matching.length.toLocaleString("en-US") })}
          </span>
        ) : null}
      </div>

      {isLoading && rows.length === 0 ? (
        <div className="act-list">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="skeleton act-skeleton" />
          ))}
        </div>
      ) : logsUnavailable ? (
        /* Not "nothing traded" - we could not read what traded. Saying the
           first when only the second is known is how a buyer concludes a piece
           has no history and prices it accordingly. */
        <p className="act-note">
          {t(
            "The node would not serve event logs just now, so this history could not be read. It is not empty — try again in a moment.",
          )}
        </p>
      ) : rows.length === 0 ? (
        <p className="act-note">
          {t(
            "Nothing has traded here yet. Every sale, listing and offer made through this marketplace shows up here permanently.",
          )}
        </p>
      ) : shown.length === 0 ? (
        <p className="act-note">{t("None of these yet.")}</p>
      ) : (
        <Rows
          /* A page of its own: `useGenericTokens` keeps its last answer by
             position, which would put one page's pictures beside another's numbers. */
          key={`${kind}-${full ? paged.pager.page : 0}`}
          rows={shown}
          collection={collection}
          one={tokenId !== undefined}
          head={head}
          burned={burned}
        />
      )}

      {logsPartial && shown.length > 0 ? (
        <p className="act-more dim">
          {t("Some event types could not be read, so this history is incomplete.")}
        </p>
      ) : null}

      {full ? <Pager {...paged.pager} /> : null}

      {!full && rows.length > shown.length ? (
        <Link className="btn btn-sm btn-block act-all" href={allHref}>
          {t("See all {count} events", { count: rows.length })}
          <ArrowRight />
        </Link>
      ) : null}
    </div>
  );
}

/** The rows on screen, and only their pictures. */
function Rows({
  rows,
  collection,
  one,
  head,
  burned,
}: {
  rows: readonly ActivityRow[];
  collection: `0x${string}` | undefined;
  /** One token's own history: its number on every row would say nothing. */
  one: boolean;
  head: bigint | undefined;
  burned: ReadonlySet<string>;
}) {
  const t = useT();
  const { address: viewer } = useAccount();

  /* Each piece's own picture, for the ten on screen: one read between them. A
     history across collections shows the collection's instead. */
  const ids = useMemo(
    () =>
      collection === undefined || one
        ? []
        : [...new Set(rows.filter((r) => r.collectionOffer !== true).map((r) => r.tokenId.toString()))].map(BigInt),
    [rows, collection, one],
  );
  const { tokens } = useGenericTokens(collection, ids);
  const art = new Map(tokens.map((token) => [token.id.toString(), pieceArt(token.image)]));

  return (
    <div className="tr-scroll">
      <table className={one ? "tr-table tr-trades tr-one" : "tr-table tr-trades"}>
        <thead>
          <tr>
            <th scope="col" className={one ? undefined : "tr-wide"}>
              {t("Event")}
            </th>
            {one ? null : <th scope="col">{t("Item")}</th>}
            <th scope="col" className="tr-num">
              {t("Price")}
            </th>
            <th scope="col" className="tr-wide">
              {t("From")}
            </th>
            <th scope="col" className="tr-wide">
              {t("To")}
            </th>
            <th scope="col" className="tr-num tr-wide">
              {t("When")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const picture = collection === undefined ? avatarFor(r.collection) : art.get(r.tokenId.toString());
            const when = <When block={r.blockNumber} head={head} />;
            /* Under the row's first line where there is no column for them. */
            const parties =
              r.from === undefined ? null : (
                <span className="tr-l2 tr-narrow tr-coll">
                  <Wallet address={r.from} viewer={viewer} mark={false} />
                  {r.to === undefined ? null : (
                    <>
                      {" → "}
                      <Wallet address={r.to} viewer={viewer} mark={false} />
                    </>
                  )}
                </span>
              );

            return (
              <tr key={`${r.blockNumber}-${r.logIndex}-${r.kind}-${r.tokenId}`}>
                <td className={one ? undefined : "tr-wide"}>
                  <EventTag event={r.kind} />
                  {one ? parties : null}
                </td>

                {one ? null : (
                  <td className="tr-item">
                    <span className="tr-what">
                      <span className="tr-thumb" aria-hidden="true">
                        {picture === undefined || r.collectionOffer === true ? null : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={picture} alt="" loading="lazy" decoding="async" />
                        )}
                      </span>
                      <span className="tr-names">
                        <span className="tr-l1">
                          {r.collectionOffer === true ? (
                            /* Any piece or a trait: no single token, so no "#0" and no link. */
                            <span className="tr-piece">{t("Collection offer")}</span>
                          ) : (
                            <Link className="tr-piece" href={`/token/${r.collection}/${r.tokenId}`} prefetch={false}>
                              #{r.tokenId.toString()}
                            </Link>
                          )}
                          <span className="tr-narrow">
                            <EventTag event={r.kind} />
                          </span>
                        </span>
                        {parties}
                      </span>
                    </span>
                  </td>
                )}

                <td className="tr-num">
                  {r.price === undefined ? (
                    <span className="dim">&mdash;</span>
                  ) : (
                    <span className="tr-price">
                      <Soso size={13}>{formatSoso(r.price)}</Soso>
                      {/* Only worth saying for an edition; every ERC-721 sale is one. */}
                      {r.amount > 1n ? <span className="act-amount">&times;{r.amount.toString()}</span> : null}
                    </span>
                  )}
                  {/*
                    A listing whose token no longer exists. Without it the row
                    reads as live, which is what happened when SoDEX's boxes
                    were opened. Only on a listing: a sale that happened,
                    happened, whatever became of the piece afterwards.
                  */}
                  {r.kind === "listed" && burned.has(`${r.collection.toLowerCase()}-${r.tokenId}`) ? (
                    <span className="tr-l2 act-gone" title={t("This piece has since been burned")}>
                      {t("burned")}
                    </span>
                  ) : null}
                  <span className="tr-l2 tr-narrow">{when}</span>
                </td>

                <td className="tr-wide">
                  <Wallet address={r.from} viewer={viewer} />
                </td>
                <td className="tr-wide">
                  <Wallet address={r.to} viewer={viewer} />
                </td>
                <td className="tr-num tr-wide">{when}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * "Last sold for X" - the single most useful number from all of this.
 *
 * Rendered as nothing at all when a token has never sold. An empty slot is
 * honest; a zero or a dash invites the reader to treat absence as a value.
 */
export function LastSale({
  collection,
  tokenId,
}: {
  collection: `0x${string}` | undefined;
  tokenId: bigint | undefined;
}) {
  const { lastSale } = useActivity(collection, tokenId, { salesOnly: true });
  const t = useT();
  if (lastSale?.price === undefined) return null;

  return (
    <span className="last-sale">
      <span className="dim">{t("Last sold")}</span>
      <Soso size={15}>{formatSoso(lastSale.price)}</Soso>
    </span>
  );
}
