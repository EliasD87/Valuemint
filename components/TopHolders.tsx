"use client";

import Link from "next/link";
import { useAccount } from "wagmi";
import { Pager, PAGE_SIZE, usePages } from "@/components/Pager";
import { WalletMark } from "@/components/WalletMark";
import { useTopHolders } from "@/hooks/useTopHolders";
import { formatCount, shortAddress } from "@/lib/format";
import { useT } from "@/lib/i18n";
import "@/styles/activity.css";
import "./TopHolders.css";

/**
 * Who holds the most of a collection, ten to a page.
 *
 * The same table as the activity tab beside it. The bar is against the biggest
 * holder, not the supply: against 4,000 pieces every bar is a sliver. The
 * percentage beside it is the share of the whole.
 */
export function TopHolders({
  collection,
  /** Total minted, for a share of the collection. Omitted where unknown. */
  supply,
}: {
  collection: `0x${string}` | undefined;
  supply?: bigint;
}) {
  const { address: viewer } = useAccount();
  const t = useT();
  const { holders, isLoading, unavailable } = useTopHolders(collection);
  const { shown, top, pager } = usePages(holders, collection ?? "");

  const most = holders[0]?.count ?? 0;
  const share = (count: number) =>
    supply === undefined || supply === 0n ? undefined : `${((count / Number(supply)) * 100).toFixed(1)}%`;

  /** How spread out it is, in one figure. Said only where there are more than ten to compare. */
  const leaders = share(holders.slice(0, 10).reduce((n, h) => n + h.count, 0));

  return (
    <div className="act-panel tr-panel" ref={top}>
      <div className="act-head">
        <p className="act-title">{t("Top holders")}</p>
        {leaders !== undefined && holders.length > 10 ? (
          <span className="act-count">{t("The top 10 hold {share}", { share: leaders })}</span>
        ) : null}
      </div>

      {isLoading && holders.length === 0 ? (
        <div className="act-list">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="skeleton act-skeleton" />
          ))}
        </div>
      ) : unavailable ? (
        /*
         * Not "nobody holds this" — we could not find out who does. The same
         * distinction the activity panel makes, and for the same reason: the
         * first is a claim about the collection and only the second is known.
         */
        <p className="act-note">
          {t("The explorer would not answer just now, so this could not be read. It is not empty — try again in a moment.")}
        </p>
      ) : holders.length === 0 ? (
        <p className="act-note">{t("Nothing has been minted here yet, so nobody holds any.")}</p>
      ) : (
        <div className="tr-scroll">
          <table className="tr-table tr-trades th-table">
            <thead>
              <tr>
                <th scope="col" className="th-rank">
                  #
                </th>
                <th scope="col">{t("Holder")}</th>
                <th scope="col" className="tr-wide">
                  {t("Share of supply")}
                </th>
                <th scope="col" className="tr-num">
                  {t("Owned")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((h, i) => {
                const mine = viewer !== undefined && h.address.toLowerCase() === viewer.toLowerCase();
                const held = share(h.count);
                return (
                  <tr key={h.address} className={mine ? "is-mine" : undefined}>
                    <td className="th-rank">{pager.page * PAGE_SIZE + i + 1}</td>
                    <td className="tr-item">
                      {/* To the holder's own page here, what they collect, rather
                          than the explorer, which lists transactions. */}
                      <Link className="th-who" href={`/address/${h.address}`} title={h.address} prefetch={false}>
                        <WalletMark address={h.address} size={28} />
                        <span>{mine ? t("You") : (h.name ?? shortAddress(h.address, 4))}</span>
                        {/* A bridge or a vault can top this without anybody having bought anything. */}
                        {h.isContract ? <span className="th-tag">{t("contract")}</span> : null}
                      </Link>
                    </td>
                    <td className="tr-wide">
                      <span className="th-share">
                        <span className="th-bar" aria-hidden="true">
                          <span style={{ width: `${most === 0 ? 0 : (h.count / most) * 100}%` }} />
                        </span>
                        {held}
                      </span>
                    </td>
                    <td className="tr-num">
                      <b className="th-count">{formatCount(BigInt(h.count))}</b>
                      {held === undefined ? null : <span className="tr-l2 tr-narrow">{held}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pager {...pager} />
    </div>
  );
}
