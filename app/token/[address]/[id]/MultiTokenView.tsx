"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { formatEther } from "viem";
import { trait } from "@/hooks/useCollection";
import { useMultiTokenMetadata } from "@/hooks/useMultiMetadata";
import { useSeaportFill, useSeaportTrade } from "@/hooks/useSeaportTrade";
import { useMultiBalance, useMultiListings } from "@/hooks/useMultiToken";
import { TxResult } from "@/components/TxResult";
import { ShareLink } from "@/components/ShareLink";
import { Soso } from "@/components/Soso";
import { formatSoso, resolveMediaUrl } from "@/lib/format";
import { AddressLink } from "@/components/AddressLink";
import { isDisplayable } from "@/lib/traitRoles";
import "@/styles/token.css";
import { Activity } from "@/components/Activity";
import { MovingArt } from "@/components/MovingArt";
import { useT } from "@/lib/i18n";

/**
 * The ERC-1155 token page.
 *
 * A separate view rather than a branch inside TokenView, because almost nothing
 * carries over. ERC-721 has one owner, one listing and one price; a 1155 id has
 * a set of holders, a set of listings at different prices, and a quantity on
 * every action. The page is answering a different question - "who is selling
 * this, and how many do I want" rather than "is this for sale".
 *
 * What it deliberately does not offer is an offer button. `makeOffer` is
 * ERC-721 only on the contract, and showing a control that always reverts is
 * worse than not showing one.
 */
export function MultiTokenView({
  collection,
  tokenId,
}: {
  collection: `0x${string}`;
  tokenId: bigint;
}) {
  const t = useT();
  const { address } = useAccount();
  const { data: metadata, isLoading } = useMultiTokenMetadata(collection, tokenId);
  const trade = useSeaportTrade(collection);
  const fill = useSeaportFill();
  const busy = trade.busy || fill.busy;
  const {
    listings,
    isLoading: loadingListings,
    logsUnavailable,
    refetch: refetchListings,
  } = useMultiListings(
    collection,
    tokenId,
  );
  const { balance, needsApproval, refetch: refetchBalance } = useMultiBalance(collection, tokenId);

  const [sellAmount, setSellAmount] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [buyAmounts, setBuyAmounts] = useState<Record<string, string>>({});

  // On the receipt, never on the click — see the note in TokenView.
  useEffect(() => {
    if (trade.isSuccess || fill.isSuccess) {
      refetchListings();
      refetchBalance();
      void trade.refetchApproval();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trade.isSuccess, trade.hash, fill.isSuccess, fill.hash]);

  const image = resolveMediaUrl(metadata?.image);
  const mine = listings.find((l) => address !== undefined && l.seller.toLowerCase() === address.toLowerCase());
  const cheapest = listings[0];

  const wantedToSell = (() => {
    try {
      return BigInt(sellAmount || "0");
    } catch {
      return 0n;
    }
  })();

  return (
    <section className="page section">
      <Link className="token-back" href={`/collection/${collection}`}>
        &larr; {t("Back to the collection")}
      </Link>

      <div className="token-layout">
        <div className="token-art card">
          {image === undefined ? (
            <div className="token-art-empty">{isLoading ? t("Loading…") : t("No artwork")}</div>
          ) : (
            /* Through the proxy, same as the 721 page: the original can be a
               6.58 MB GIF, and this rendered it raw. See `MovingArt`. */
            <MovingArt src={image} alt={metadata?.name ?? `#${tokenId}`} />
          )}
        </div>

        <div className="token-side">
          <h1 className="token-title">{metadata?.name ?? `#${tokenId}`}</h1>

          <div className="token-badges">
            <span className="chip">{t("Edition token")}</span>
            {balance > 0n ? <span className="chip chip-up">{t("You hold {count}", { count: balance.toString() })}</span> : null}
            <ShareLink />
          </div>

          <dl className="token-facts">
            <div>
              <dt>{t("Token ID")}</dt>
              <dd>#{tokenId.toString()}</dd>
            </div>
            <div>
              <dt>{t("Sellers")}</dt>
              <dd>{loadingListings ? "…" : listings.length}</dd>
            </div>
            <div>
              <dt>{t("Lowest price")}</dt>
              <dd>
                {cheapest === undefined ? (
                  // Absence of data is not absence of listings.
                  logsUnavailable ? t("Unknown") : t("Not listed")
                ) : (
                  <Soso size={16}>{formatSoso(cheapest.unitPrice)}</Soso>
                )}
              </dd>
            </div>
          </dl>

          {/* ------------------------------------------------------ buying */}
          <div className="token-panel card">
            <p className="token-panel-title">
              {listings.length === 0 ? t("Nobody is selling this yet") : t("For sale")}
            </p>

            {listings.length === 0 ? (
              <p className="token-note">
                {t("This is an edition, so any holder can list some of theirs. When they do, every listing shows here with its own price.")}
              </p>
            ) : (
              <ul className="multi-list">
                {listings.map((l) => {
                  const isMine = address !== undefined && l.seller.toLowerCase() === address.toLowerCase();
                  const raw = buyAmounts[l.seller] ?? "1";
                  let want = 0n;
                  try {
                    want = BigInt(raw || "0");
                  } catch {
                    want = 0n;
                  }
                  const valid = want > 0n && want <= l.amount;

                  return (
                    <li key={l.seller} className="multi-row">
                      <div className="multi-row-head">
                        <Soso size={16}>{formatSoso(l.unitPrice)}</Soso>
                        <span className="multi-unit">{t("each")}</span>
                        <span className="multi-left">{t("{count} left", { count: l.amount.toString() })}</span>
                      </div>
                      <p className="multi-seller">
                        {isMine ? (
                          t("Your listing")
                        ) : (
                          <>
                            {t("Seller")} <AddressLink address={l.seller} />
                          </>
                        )}
                      </p>

                      {isMine ? (
                        <button
                          type="button"
                          className="btn btn-block"
                          disabled={busy}
                          onClick={() => trade.cancelOrder(l.order)}
                        >
                          {trade.busy ? t("Working…") : t("Cancel listing")}
                        </button>
                      ) : (
                        <div className="multi-buy">
                          <input
                            inputMode="numeric"
                            aria-label={t("How many to buy")}
                            value={raw}
                            onChange={(e) =>
                              setBuyAmounts((m) => ({
                                ...m,
                                [l.seller]: e.target.value.replace(/[^0-9]/g, ""),
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy || !valid || address === undefined}
                            /**
                             * A partial fill, expressed as a fraction of the
                             * original order rather than a quantity: Seaport
                             * takes `numerator / denominator` of everything in
                             * the order, which is what keeps the price and the
                             * units in step when only some are taken.
                             */
                            onClick={() => fill.buyPartial(l.order, want)}
                          >
                            {address === undefined
                              ? t("Connect a wallet")
                              : !valid
                                ? t("Up to {count}", { count: l.amount.toString() })
                                : t("Buy {count} for {price} SOSO", { count: want.toString(), price: formatEther(l.unitPrice * want) })}
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* ------------------------------------------------------ selling */}
          {balance > 0n && mine === undefined ? (
            <div className="token-panel card">
              <p className="token-panel-title">{t("Sell some of yours")}</p>

              {needsApproval ? (
                <>
                  <p className="token-note">
                    {t("The marketplace needs permission to move these when they sell. They stay in your wallet either way. It takes one transaction, once per collection.")}
                  </p>
                  <button
                    className="btn btn-primary btn-block"
                    disabled={trade.busy}
                    onClick={() => trade.approve()}
                  >
                    {trade.busy ? t("Approving…") : t("Approve marketplace")}
                  </button>
                </>
              ) : (
                <>
                  <div className="multi-fields">
                    <label>
                      <span className="offers-label">{t("How many")}</span>
                      <input
                        inputMode="numeric"
                        value={sellAmount}
                        onChange={(e) => setSellAmount(e.target.value.replace(/[^0-9]/g, ""))}
                      />
                    </label>
                    <label>
                      <span className="offers-label">{t("Price each")}</span>
                      <div className="field-suffix">
                        <input
                          inputMode="decimal"
                          placeholder="0.00"
                          value={unitPrice}
                          onChange={(e) => setUnitPrice(e.target.value.replace(/[^0-9.]/g, ""))}
                        />
                        <span>SOSO</span>
                      </div>
                    </label>
                  </div>

                  <p className="token-note">
                    {t("You hold {count}. Listings stand for 90 days and you can cancel at any time. A buyer may take some rather than all of them.", { count: balance.toString() })}
                  </p>

                  <button
                    className="btn btn-primary btn-lg btn-block"
                    disabled={
                      busy ||
                      wantedToSell <= 0n ||
                      wantedToSell > balance ||
                      unitPrice === "" ||
                      Number(unitPrice) <= 0
                    }
                    onClick={() => trade.listMulti(tokenId, wantedToSell, unitPrice)}
                  >
                    {trade.signing
                      ? t("Confirm in wallet…")
                      : trade.confirming
                        ? t("Listing…")
                        : wantedToSell > balance
                          ? t("You only hold {count}", { count: balance.toString() })
                          : t("List for sale")}
                  </button>
                </>
              )}
            </div>
          ) : null}

          <TxResult
            hash={fill.hash ?? trade.hash}
            confirming={fill.confirming || trade.confirming}
            success={fill.isSuccess || trade.isSuccess}
            error={fill.error ?? trade.error}
            successLabel={t("Done")}
          />

          <Activity collection={collection} tokenId={tokenId} />

          {metadata?.attributes !== undefined && metadata.attributes.length > 0 ? (
            <div className="token-panel card">
              <p className="token-panel-title">{t("Traits")}</p>
              <dl className="token-traits">
                {/* Same bookkeeping split the single-token panel uses. */}
                {metadata.attributes.filter((a) => isDisplayable(a.trait_type)).map((a) => (
                  <div key={a.trait_type}>
                    <dt>{a.trait_type}</dt>
                    <dd>{trait(metadata, a.trait_type) ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
