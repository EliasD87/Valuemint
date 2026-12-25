"use client";

import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import type { Hex } from "viem";
import { boundsOf, fetchTokenCriteria, rootKey, tokenCriteriaKey, traitLabel } from "@/hooks/useCriteria";
import Link from "next/link";
import { Art } from "@/components/Art";
import { bundledArtworkFor, cachedArtwork, thumbnailFor } from "@/config/covers";
import { Soso } from "@/components/Soso";
import { TxResult } from "@/components/TxResult";
import { whenExpires } from "@/components/Offers";
import { useAccount } from "wagmi";
import { useOwnOfferExposure, useSeaportOrders, type SeaportOrder } from "@/hooks/useSeaportOrders";
import { useSeaportFill, useSeaportTrade } from "@/hooks/useSeaportTrade";
import { FillBlocked } from "@/components/FillBlocked";
import { Select } from "@/components/Select";
import { SellIntoOffer } from "@/components/SellIntoOffer";
import { useCanPayFeeInWsoso } from "@/hooks/useWsoso";
import { formatSoso } from "@/lib/format";
import { AddressLink } from "@/components/AddressLink";
import { currencyLabel, fulfillerOutlay, remainingPieces, sellerReceives } from "@/lib/seaport";
import { deployment } from "@/config/contracts";
import { useT } from "@/lib/i18n";
import { useAnyPieceApplies } from "@/hooks/useCybereatorOpened";
import { CYBEREATOR } from "@/lib/cybereator";
import "./OfferInbox.css";

/**
 * Every offer standing on something the connected wallet owns, in one place.
 *
 * The question this answers is the one an owner actually has - "has anyone bid
 * on anything of mine?" - rather than "what has been bid on this token?". A
 * collection of one design in five editions is five identical pictures, and a
 * bid sits on exactly one of them; the holder of that one was never told, and
 * the other four found an Accept button that was not theirs to press.
 *
 * Collection-wide offers now land here too. Under the old contract they could
 * not: an offer named one token id and only that token's holder could take it,
 * which is exactly the complaint that started this rebuild. A Seaport criteria
 * offer names none, so it appears against whichever piece the owner actually
 * holds - and each offer gets one row, not one per matching piece.
 *
 * It costs nothing extra to ask. `useSeaportOrders` is one marketplace-wide scan
 * with a constant key, already made by every card in the grid below, so React
 * Query hands this the same cached result.
 */

/** The part of a holding this needs; deliberately not the whole token type. */
export interface Held {
  collection: `0x${string}`;
  collectionName: string;
  id: bigint;
  design?: string;
  image?: string;
}

interface Row {
  token: Held;
  offer: SeaportOrder;
  /** A trait offer's name, and this piece's proof into its set. */
  trait?: string;
  proof?: Hex[];
  /**
   * Every held piece this offer can take, `token` first (2026-10-09). An offer
   * on any piece, or on a trait, can be settled with whichever of them the
   * holder would rather part with; one naming a token has just that one.
   */
  choices: Array<{ token: Held; proof?: Hex[] }>;
}

/** A sale made from this inbox, kept after its row is gone. */
interface Sold {
  hash: `0x${string}`;
  piece: string;
  /** The bid, and what was left of it for the seller once the fee came out. */
  price: bigint;
  net: bigint;
  currency: `0x${string}`;
}

/** An accept that could not happen — the offer was taken or withdrawn first. */
interface Gone {
  key: string;
  piece: string;
  say: string;
}

/** What the inbox has found, for a page that shows the count somewhere else too. */
export interface InboxSummary {
  /** Still checking: no count can be said yet. */
  checking: boolean;
  count: number;
  /** The best offer standing, per piece. */
  best?: { price: bigint; currency: `0x${string}` };
}

export function OfferInbox({
  holdings,
  onChange,
  holdingsLoading = false,
  artLoading = false,
  onSummary,
}: {
  holdings: Held[];
  onChange: () => void;
  /** The wallet's pieces are still being found: "no offers" cannot be said yet. */
  holdingsLoading?: boolean;
  /** The pieces' documents — names and artwork — are still arriving. */
  artLoading?: boolean;
  /**
   * Told whenever the answer changes. The portfolio keeps this panel behind a
   * tab and puts the count in its header, so the money waiting is still the
   * first thing on the page — this is how the header knows it.
   */
  onSummary?: (summary: InboxSummary) => void;
}) {
  const tr = useT();
  const { orders, traitOffers, isLoading: bookLoading } = useSeaportOrders();

  /**
   * Accepting sells the piece, the piece leaves the wallet, and its row — and
   * the "Sold" beside the button — went with it on the next refresh. The
   * seller saw nothing at all. The note lives here instead, above the rows.
   */
  const [sold, setSold] = useState<Sold[]>([]);
  const onSold = useCallback(
    (s: Sold) => setSold((all) => (all.some((x) => x.hash === s.hash) ? all : [s, ...all])),
    [],
  );

  /**
   * The same for an accept that found the offer gone. The check refuses, the
   * book is re-read, the offer is no longer live — and the row carrying the
   * explanation disappeared with it, so the holder saw their button vanish and
   * nothing else.
   */
  const [gone, setGone] = useState<Gone[]>([]);
  const onGone = useCallback(
    (g: Gone) => setGone((all) => (all.some((x) => x.key === g.key) ? all : [g, ...all].slice(0, 3))),
    [],
  );
  const { address } = useAccount();

  /**
   * Your own bids are not offers you can take. A collection or trait offer
   * matches any piece you hold in that collection — including when you made
   * it — and listed here it read as money waiting for you.
   */
  const isMine = (o: SeaportOrder) => address !== undefined && o.maker.toLowerCase() === address.toLowerCase();

  /**
   * Trait offers need the server to say which held pieces are in each set, and
   * the proof for each. Asked only for pieces in collections that have a trait
   * offer standing, one cached request per piece.
   */
  const traitCollections = useMemo(
    () => new Set(traitOffers.filter((o) => o.fillable).map((o) => o.collection.toLowerCase())),
    [traitOffers],
  );
  const candidates = useMemo(
    () => holdings.filter((h) => traitCollections.has(h.collection.toLowerCase())),
    [holdings, traitCollections],
  );
  /** Per collection, the snapshots its standing trait offers were made at. */
  const boundsByCollection = useMemo(() => {
    const by = new Map<string, bigint[]>();
    for (const c of traitCollections) {
      by.set(c, boundsOf(traitOffers.filter((o) => o.fillable && o.collection.toLowerCase() === c)));
    }
    return by;
  }, [traitOffers, traitCollections]);
  const memberships = useQueries({
    queries: candidates.map((h) => {
      const bounds = boundsByCollection.get(h.collection.toLowerCase());
      return {
        queryKey: tokenCriteriaKey(h.collection, h.id, bounds),
        staleTime: 5 * 60_000,
        queryFn: () => fetchTokenCriteria(h.collection, h.id, bounds),
      };
    }),
  });

  /* Cybereator: an "any piece" bid is not offered against an opened piece (useAnyPieceApplies). */
  const anyApplies = useAnyPieceApplies(
    holdings.some((h) => h.collection.toLowerCase() === CYBEREATOR) ? CYBEREATOR : "",
  );

  const rows = useMemo<Row[]>(() => {
    const found = new Map<string, Row>();

    for (const offer of orders) {
      if (offer.kind !== "offer" || isMine(offer)) continue;

      /**
       * The piece this offer would be settled with. A bid naming a token needs
       * that exact one; a collection bid takes any, so the first held piece in
       * that collection stands for it.
       *
       * Keyed by order hash so one offer is one row. Listing a collection-wide
       * bid against every matching piece would report one offer as five.
       */
      const matches = holdings.filter(
        (h) =>
          h.collection.toLowerCase() === offer.collection.toLowerCase() &&
          (offer.tokenId === undefined ? anyApplies(h.id, h.collection, offer.openedOnly === true) : offer.tokenId === h.id),
      );
      const match = matches[0];
      if (match === undefined) continue;

      found.set(offer.hash, { token: match, offer, choices: matches.map((token) => ({ token })) });
    }

    /**
     * A trait offer takes only a held piece the server places in its set,
     * sent with that piece's proof. A piece outside the set is never offered
     * here — and Seaport would refuse it if it were.
     */
    for (const offer of traitOffers) {
      if (!offer.fillable || offer.criteria === undefined || isMine(offer)) continue;
      const key = rootKey(offer.criteria);
      let row: Row | undefined;
      for (let i = 0; i < candidates.length; i++) {
        const h = candidates[i]!;
        if (h.collection.toLowerCase() !== offer.collection.toLowerCase()) continue;
        const m = memberships[i]?.data?.find((x) => rootKey(x.root) === key);
        if (m === undefined) continue;
        if (row === undefined) row = { token: h, offer, trait: traitLabel(m), proof: m.proof, choices: [] };
        row.choices.push({ token: h, proof: m.proof });
      }
      if (row !== undefined) found.set(offer.hash, row);
    }

    // Best money first - the reason anyone opens this.
    return [...found.values()].sort((a, b) =>
      b.offer.priceWei > a.offer.priceWei ? 1 : b.offer.priceWei < a.offer.priceWei ? -1 : 0,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isMine reads only `address`
  }, [holdings, orders, traitOffers, candidates, memberships, address, anyApplies]);

  /**
   * Whether "no offers" is a finding yet. It used to render nothing until an
   * offer turned up, so the panel appeared out of nowhere seconds after the
   * page — and a wallet with none could not tell "none" from "not checked".
   * Now it is there from the start, checking, and only says "none" once the
   * pieces, the order book and every trait lookup have answered.
   */
  const found = !holdingsLoading && !bookLoading && !memberships.some((q) => q.isLoading);

  /**
   * And the artwork, a little longer. Every piece being known is not the same
   * as the list being ready: a Cybereator's document comes from SoDEX's own
   * host, and its row arrived as a bare box. Up to four seconds more for the
   * documents, then the list shows regardless — a slow host must not hold it.
   */
  const [artDeadline, setArtDeadline] = useState(false);
  useEffect(() => {
    if (!found || !artLoading) return;
    const t = window.setTimeout(() => setArtDeadline(true), 4_000);
    return () => window.clearTimeout(t);
  }, [found, artLoading]);
  const loading = !found || (artLoading && !artDeadline);

  /**
   * Nothing is listed until the whole answer is in. It used to show the first
   * offer found — the Trenches piece, enumerable, known at once — and then,
   * with no sign anything was still coming, three Cybereator offers landed on
   * top of it once their slower lookup finished. Now it says it is checking
   * until every piece, offer and trait lookup has answered, then shows them
   * all together.
   *
   * Once answered, it stays answered: a background refresh of the book is not
   * a reason to go back to "checking" and flicker the panel.
   */
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    if (!loading) setAnswered(true);
  }, [loading]);
  const checking = loading && !answered;
  const shown = checking ? [] : rows;
  const quiet = shown.length === 0 && sold.length === 0 && gone.length === 0;

  /* Rows are sorted best first, so the top one is the best offer. Keyed on
     the figures rather than the array, which is rebuilt on every book read. */
  const top = shown[0]?.offer;
  const topPrice = top?.priceWei;
  const topCurrency = top?.currency;
  useEffect(() => {
    onSummary?.({
      checking,
      count: shown.length,
      ...(topPrice === undefined || topCurrency === undefined
        ? {}
        : { best: { price: topPrice, currency: topCurrency } }),
    });
  }, [onSummary, checking, shown.length, topPrice, topCurrency]);

  return (
    <div className="inbox card">
      <div className="inbox-head">
        <p className="eyebrow">{tr("Offers you can take")}</p>
        <span className="inbox-count">
          {shown.length === 0
            ? null
            : shown.length === 1
                ? tr("1 live offer")
                : tr("{count} live offers", { count: shown.length })}
        </span>
      </div>

      {quiet ? (
        <p className="inbox-status" role="status">
          {checking ? (
            <>
              <span className="inbox-spin" aria-hidden="true" />
              {tr("Checking for offers on your pieces…")}
            </>
          ) : (
            tr("No offers on your pieces right now.")
          )}
        </p>
      ) : null}

      {sold.map((s) => (
        <p key={s.hash} className="txr txr-good">
          {withSlots(
            tr(
              "Sold {piece} for {price}. After the fee, {net} is in your balance above as WSOSO, which unwraps to SOSO one for one.",
              { piece: s.piece },
            ),
            {
              price: (
                <Soso size={13} unit={currencyLabel(s.currency)}>
                  {formatSoso(s.price)}
                </Soso>
              ),
              net: (
                <Soso size={13} unit={currencyLabel(s.currency)}>
                  {formatSoso(s.net)}
                </Soso>
              ),
            },
          )}{" "}
          <a href={`${deployment.explorer}/tx/${s.hash}`} target="_blank" rel="noreferrer noopener">
            {tr("View transaction")}
          </a>
        </p>
      ))}

      {gone.map((g) => (
        <div key={g.key} className="fill-blocked" role="status" aria-live="polite">
          <p>
            <b>{g.piece}:</b> {tr(g.say)}
          </p>
        </div>
      ))}

      {shown.length === 0 ? null : (
        <ul className="inbox-list">
          {shown.map((r) => (
            <InboxRow
              key={r.offer.hash}
              row={r}
              bounds={boundsByCollection.get(r.offer.collection.toLowerCase()) ?? []}
              onChange={onChange}
              onSold={onSold}
              onGone={onGone}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/** "CybeReator #4042" already carries its number; saying it twice left room for neither. */
function namesItself(token: { id: bigint; design?: string | undefined }): boolean {
  return token.design?.endsWith(`#${token.id.toString()}`) === true;
}

function pieceName(token: { id: bigint; design?: string | undefined; collectionName: string }): string {
  return namesItself(token) ? token.design! : `${token.design ?? token.collectionName} #${token.id.toString()}`;
}

/** The small picture of a held piece, from the fastest place that has it. */
function artOf(image: string | undefined): string {
  if (image === undefined) return "";
  return bundledArtworkFor(image) ?? cachedArtwork(thumbnailFor(image) ?? image) ?? "";
}

/**
 * One offer, with the button that takes it.
 *
 * A row rather than a loop body because accepting needs hooks scoped to a single
 * collection, and holdings can span several.
 */
function InboxRow({
  row,
  bounds,
  onChange,
  onSold,
  onGone,
}: {
  row: Row;
  /** The snapshots this collection's trait offers were made at, for the proofs. */
  bounds: readonly bigint[];
  onChange: () => void;
  onSold: (s: Sold) => void;
  onGone: (g: Gone) => void;
}) {
  const { offer } = row;
  const tr = useT();

  /**
   * The piece this sale would use. The first that qualifies until the holder
   * picks another: with five Commons held, an offer on any Common says #4567
   * and they may well mean a different one.
   */
  const [pick, setPick] = useState<string | undefined>(undefined);
  const choice = row.choices.find((c) => c.token.id.toString() === pick) ?? row.choices[0] ?? { token: row.token, proof: row.proof };
  const token = choice.token;
  const trade = useSeaportTrade(token.collection);
  const fill = useSeaportFill();
  const { address } = useAccount();
  /** Exact allowances: cover the fee without revoking cover for our own bids. */
  const ownBids = useOwnOfferExposure(address, deployment.wsoso as `0x${string}`);

  /**
   * Two permissions, and the second is easy to miss.
   *
   * Seaport cannot move the piece without the collection approval. It also pays
   * the bid to the holder and pulls the marketplace fee straight back out in
   * WSOSO, so the holder needs an allowance for a token they never have to hold.
   * The previous marketplace took its cut from the money in flight and never
   * asked, so this one fails as a bare wallet revert when it is skipped.
   */
  // Read from the order, not from FEE_BPS: what it charges is what must be allowed.
  const feeAllowance = useCanPayFeeInWsoso(fulfillerOutlay(offer.params), ownBids);

  useEffect(() => {
    if (fill.isSuccess && fill.hash !== undefined) {
      onSold({
        hash: fill.hash,
        piece: pieceName(token),
        price: offer.priceWei,
        net: sellerReceives(offer),
        currency: offer.currency,
      });
    }
    if (trade.isSuccess || fill.isSuccess || feeAllowance.isSuccess) {
      onChange();
      void trade.refetchApproval();
      feeAllowance.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trade.isSuccess, trade.hash, fill.isSuccess, fill.hash, feeAllowance.isSuccess]);

  /* Refused before sending, or beaten to it on chain: tell the inbox, which outlives this row. */
  useEffect(() => {
    const piece = pieceName(token);
    if (fill.blocked !== undefined) onGone({ key: `${offer.hash}:blocked`, piece, say: fill.blocked.say });
    else if (fill.reverted && fill.error !== null) onGone({ key: `${offer.hash}:reverted`, piece, say: fill.error.message });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill.blocked, fill.reverted]);

  const mustApprove = trade.needsApproval;
  const mustAllowFee = !mustApprove && feeAllowance.needsAllowance;
  const busy = trade.busy || fill.busy || feeAllowance.busy;

  /**
   * Several at once (2026-10-12). A batch offer that still wants more than one,
   * and a holder with more than one piece it takes: an offer for ten Commons
   * and five Commons held was five separate accepts, five confirmations. The
   * collection page's offers board already sold them as one transaction; the
   * inbox, where a holder actually looks, did not. Same dialog, same checks
   * (the bidder's funds, the proofs, the 50-per-transaction ceiling).
   */
  const [sellingMany, setSellingMany] = useState(false);
  const canSellMany = offer.amount > 1n && remainingPieces(offer) > 1n && row.choices.length > 1;
  const most = Math.min(row.choices.length, Number(remainingPieces(offer)));

  return (
    <li className="inbox-row">
      <Link className="inbox-piece" href={`/token/${token.collection}/${token.id}`} prefetch={false}>
        <span className="inbox-thumb">
          {token.image !== undefined ? (
            <Art src={artOf(token.image)} alt="" sizes="56px" />
          ) : (
            <span className="inbox-thumb-empty" aria-hidden="true" />
          )}
        </span>
        <span className="inbox-names">
          <b>
            {token.design ?? token.collectionName}{" "}
            {namesItself(token) ? null : <span className="dim">#{token.id.toString()}</span>}
          </b>
          <span className="inbox-coll">{token.collectionName}</span>
        </span>
      </Link>

      <span className="inbox-offer">
        <Soso size={16} unit={currencyLabel(offer.currency)}>
          {formatSoso(offer.priceWei)}
        </Soso>
        {/* The bid is not the payout: the fee comes out of it, and this is the figure being agreed to. */}
        <span className="inbox-net">
          {withSlots(tr(offer.amount > 1n ? "You receive {net} each" : "You receive {net}"), {
            net: (
              <Soso size={12} unit={currencyLabel(offer.currency)}>
                {formatSoso(sellerReceives(offer))}
              </Soso>
            ),
          })}
        </span>
        <span className="inbox-meta">
          {row.trait !== undefined
            ? tr("for {trait} · ", { trait: row.trait })
            : offer.tokenId === undefined
              ? tr(offer.sealedOnly === true ? "for an unopened piece · " : offer.openedOnly === true ? "for an opened piece · " : "for any piece · ")
              : ""}
          {offer.amount > 1n ? tr("wants {count} · ", { count: remainingPieces(offer).toString() }) : ""}
          {withSlots(tr("from {maker}"), { maker: <AddressLink address={offer.maker} chars={4} /> })} ·{" "}
          {whenExpires(offer.endTime, tr)}
        </span>
      </span>

      <span className="inbox-act">
        {row.choices.length > 1 ? (
          <span className="inbox-pick">
            <span className="inbox-fine">{tr("Sell with")}</span>
            <Select
              label={tr("Which of your pieces to sell into this offer")}
              value={token.id.toString()}
              onChange={setPick}
              options={row.choices.map((c) => ({
                value: c.token.id.toString(),
                label: `#${c.token.id.toString()}`,
                note: namesItself(c.token) ? undefined : c.token.design,
                image: artOf(c.token.image),
              }))}
            />
          </span>
        ) : null}
        <span className="inbox-buttons">
          {canSellMany ? (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setSellingMany(true)}>
              {tr("Sell up to {count}", { count: most })}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            /**
             * No price floor is passed. A Seaport order is immutable — a bidder
             * cannot lower an offer in place, only cancel it and make a different
             * one with a different hash. The previous marketplace needed a
             * `minPrice` guard precisely because its offers could be overwritten
             * downward in the block before an accept landed.
             */
            onClick={() => {
              if (mustApprove) trade.approve();
              else if (mustAllowFee) feeAllowance.allow();
              else fill.acceptOffer(offer, token.id, choice.proof);
            }}
          >
            {tr(
              busy
                ? "Working…"
                : mustApprove
                  ? "Approve, then accept"
                  : mustAllowFee
                    ? "Allow fee, then accept"
                    : canSellMany
                      ? "Accept 1"
                      : "Accept offer",
            )}
          </button>
        </span>
        {mustApprove ? (
          <span className="inbox-fine">{tr("One approval per collection, then accept.")}</span>
        ) : mustAllowFee ? (
          <span className="inbox-fine">{tr("The fee is taken in WSOSO from what you are paid.")}</span>
        ) : null}
      </span>

      {/*
        An offer withdrawn while this row sat on screen is the likeliest way an
        Accept here fails, and this inbox is where somebody sits looking at a
        list of them. Refusing in silence left a button that appeared to do
        nothing at all.
      */}
      <FillBlocked blocked={fill.blocked} />

      <TxResult
        hash={fill.hash ?? trade.hash}
        confirming={fill.confirming || trade.confirming}
        success={fill.isSuccess || trade.isSuccess}
        error={fill.error ?? trade.error ?? feeAllowance.error}
        /*
          Which step finished, not "Sold" for all of them (2026-11-01). The
          collection approval is a transaction too, and this said "Sold" when
          it confirmed: the owner read a sale, found the piece still theirs and
          nothing paid, and the real sale took two more steps.
        */
        successLabel={fill.isSuccess ? "Sold" : "Approved. Now accept the offer."}
      />

      {sellingMany ? (
        <SellIntoOffer
          collection={token.collection}
          offer={offer}
          eligible={row.choices.map((c) => c.token.id)}
          bounds={bounds}
          label={row.trait ?? (offer.sealedOnly === true ? "Unopened" : offer.openedOnly === true ? "Any opened" : "Any piece")}
          onClose={() => {
            setSellingMany(false);
            // Whatever was sold has left the wallet: re-read the pieces and the book.
            onChange();
          }}
        />
      ) : null}
    </li>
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
