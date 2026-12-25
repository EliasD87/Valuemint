"use client";

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { erc20Abi, type Hex } from "viem";
import { useAccount, useReadContracts } from "wagmi";
import { SEAPORT } from "@/config/seaport";
import { deployment } from "@/config/contracts";
import { fetchTokenCriteria, rootKey } from "@/hooks/useCriteria";
import { useGenericTokens } from "@/hooks/useGenericTokens";
import { useOwnOfferExposure, type SeaportOrder } from "@/hooks/useSeaportOrders";
import { useSeaportFill, useSeaportTrade } from "@/hooks/useSeaportTrade";
import { useCanPayFeeInWsoso } from "@/hooks/useWsoso";
import { FillBlocked } from "@/components/FillBlocked";
import { Soso } from "@/components/Soso";
import { TxResult } from "@/components/TxResult";
import { AddressLink } from "@/components/AddressLink";
import { formatSoso } from "@/lib/format";
import { currencyLabel, fulfillerOutlay, remainingPieces } from "@/lib/seaport";
import { PiecePicker } from "@/components/PiecePicker";
import { chosenPieces, pieceKey } from "@/lib/piecePick";
import { pieceArt } from "@/lib/pieceArt";
import { useT } from "@/lib/i18n";
import "./OfferDialog.css";
import "./SellIntoOffer.css";

/**
 * Sell several pieces into one batch offer, in one transaction (2026-10-03).
 *
 * A batch offer asks for N pieces at a price each. One fill per piece would be
 * N confirmations; `acceptOfferMany` sends them as one — the order repeated
 * once per piece, settled in contracts/test/SeaportBatchOrders.test.ts.
 *
 * **How many is the smallest of four things**, and every one of them is a way
 * the transaction would otherwise fail or overreach:
 *   - what the offer still wants
 *   - what the viewer holds that qualifies
 *   - what the bidder can actually pay for right now, from their balance AND
 *     their allowance — a batch offer is only as good as the money behind it,
 *     and a sale the bidder cannot cover reverts the whole transaction
 *   - 50, the ceiling one transaction carries comfortably
 *
 * The count picks the pieces, lowest ids first, and the tiles show exactly
 * which, so any can be swapped for another the holder would rather part with.
 *
 * **An offer for one piece** opens here too since 2026-12-25, from a
 * collection's Offers tab. It is settled as before, with `acceptOffer`; only
 * the choosing is new. With several pieces that fit, none is picked to begin
 * with: which one goes is the holder's call, and the button waits for it.
 */
const PER_TRANSACTION = 50;

export function SellIntoOffer({
  collection,
  offer,
  eligible,
  bounds,
  label,
  onSold,
  onClose,
}: {
  collection: `0x${string}`;
  offer: SeaportOrder;
  /** The viewer's pieces this offer can take. */
  eligible: readonly bigint[];
  /** The snapshots trait sets were offered at, for the proofs. */
  bounds: readonly bigint[];
  /** What the offer is for, in words: "Any piece", "Level: Common". */
  label: string;
  /** Once a sale has landed. */
  onSold?: () => void;
  onClose: () => void;
}) {
  const { address } = useAccount();
  const t = useT();
  const trade = useSeaportTrade(collection);
  const fill = useSeaportFill();
  const ownBids = useOwnOfferExposure(address, deployment.wsoso as `0x${string}`);

  /** The bidder's money, read now: balance and what Seaport may take of it. */
  const { data: bidder } = useReadContracts({
    contracts: [
      { address: offer.currency, abi: erc20Abi, functionName: "balanceOf", args: [offer.maker] },
      { address: offer.currency, abi: erc20Abi, functionName: "allowance", args: [offer.maker, SEAPORT] },
    ],
    query: { refetchInterval: 15_000 },
  });
  const funded = useMemo(() => {
    const balance = bidder?.[0]?.status === "success" ? (bidder[0].result as bigint) : undefined;
    const allowance = bidder?.[1]?.status === "success" ? (bidder[1].result as bigint) : undefined;
    if (balance === undefined || allowance === undefined || offer.priceWei === 0n) return undefined;
    const cover = balance < allowance ? balance : allowance;
    return Number(cover / offer.priceWei);
  }, [bidder, offer.priceWei]);

  const wanted = Number(remainingPieces(offer));
  const single = offer.amount <= 1n;
  /* Keyed on the ids themselves: callers rebuild the array on every render. */
  const eligibleKey = eligible.join(",");
  const sorted = useMemo(
    () => (eligibleKey === "" ? [] : eligibleKey.split(",").map(BigInt)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    [eligibleKey],
  );
  /* Pictures for as many as anyone will look through; the rest show their number. */
  const pictured = useMemo(() => sorted.slice(0, 100), [sorted]);
  const { tokens } = useGenericTokens(collection, pictured);
  const art = new Map(tokens.map((token) => [token.id.toString(), pieceArt(token.image, 192)]));
  const max = Math.max(0, Math.min(wanted, sorted.length, funded ?? 0, PER_TRANSACTION));

  const [count, setCount] = useState("");
  const counted = (() => {
    const typed = Number.parseInt(count, 10);
    if (count.trim() === "" || !Number.isFinite(typed)) return max;
    return Math.max(0, Math.min(typed, max));
  })();

  /** Undefined until chosen by hand: a batch starts from the first `counted`, one piece from none. */
  const [selected, setSelected] = useState<ReadonlySet<string> | undefined>(undefined);
  const pieces =
    selected !== undefined
      ? chosenPieces(sorted, selected, max)
      : single && sorted.length > 1
        ? []
        : sorted.slice(0, counted);
  const n = pieces.length;

  /* One piece's figures stand before it is picked: the money is the same whichever goes. */
  const nb = single ? 1n : BigInt(n);
  const fee = fulfillerOutlay(offer.params, nb);
  const gross = offer.priceWei * nb;
  const feeAllowance = useCanPayFeeInWsoso(fee, ownBids);

  const trait = offer.criteria !== undefined && offer.criteria !== 0n;
  const [proving, setProving] = useState(false);
  /** What the last attempt sent. A sold piece leaves `eligible`, and the message still has to name it. */
  const [sent, setSent] = useState<readonly bigint[]>([]);
  const [proofError, setProofError] = useState<Error | null>(null);

  useEffect(() => {
    if (trade.isSuccess || feeAllowance.isSuccess) {
      void trade.refetchApproval();
      feeAllowance.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trade.isSuccess, trade.hash, feeAllowance.isSuccess]);

  useEffect(() => {
    if (fill.isSuccess) onSold?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill.isSuccess, fill.hash]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  /**
   * Each piece's proof against the offer's set, fetched only when selling.
   * A piece the site cannot prove is in the set is not sent: Seaport would
   * refuse it and take the rest of the transaction down with it.
   */
  const sell = async () => {
    setProofError(null);
    setSent(pieces);
    const only = single ? pieces[0] : undefined;
    if (!trait) {
      if (only !== undefined) fill.acceptOffer(offer, only);
      else fill.acceptOfferMany(offer, pieces.map((tokenId) => ({ tokenId })));
      return;
    }
    setProving(true);
    try {
      const key = rootKey(offer.criteria!);
      const proved = await Promise.all(
        pieces.map(async (tokenId) => {
          const memberships = await fetchTokenCriteria(collection, tokenId, bounds);
          const m = memberships.find((x) => rootKey(x.root) === key);
          if (m === undefined) throw new Error(t("#{id} is not in this offer's set.", { id: tokenId.toString() }));
          return { tokenId, proof: m.proof as readonly Hex[] };
        }),
      );
      if (only !== undefined) fill.acceptOffer(offer, only, proved[0]!.proof);
      else fill.acceptOfferMany(offer, proved);
    } catch (e) {
      setProofError(e instanceof Error ? e : new Error(t("Could not check your pieces just now.")));
    } finally {
      setProving(false);
    }
  };

  if (!mounted) return null;

  const mustApprove = trade.needsApproval;
  const mustAllowFee = !mustApprove && feeAllowance.needsAllowance;
  const busy = trade.busy || fill.busy || feeAllowance.busy || proving;
  const done = fill.isSuccess;

  return createPortal(
    <>
      <div className="od-scrim" onClick={onClose} aria-hidden="true" />
      <div className="od" role="dialog" aria-modal="true" aria-label={t("Sell into this offer")}>
        <div className="od-head">
          <div>
            <p className="od-kicker">{t(single ? "Accept offer" : "Sell into an offer")}</p>
            <h2>{t(label)}</h2>
          </div>
          <button type="button" className="od-close" aria-label={t("Close")} onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="od-body sio">
          <p className="sio-offer">
            {withSlots(
              t(
                single
                  ? "{maker} offers {price} for one piece."
                  : "{maker} wants {wanted} at {price} each. You have {held} that qualify.",
              ),
              {
              maker: <AddressLink address={offer.maker} chars={4} />,
              wanted: <b>{wanted}</b>,
              price: (
                <Soso size={14} unit={currencyLabel(offer.currency)}>
                  {formatSoso(offer.priceWei)}
                </Soso>
              ),
              held: <b>{sorted.length}</b>,
            })}
          </p>

          {funded !== undefined && funded < Math.min(wanted, sorted.length) ? (
            <p className="sio-note">
              {funded === 1
                ? t("The bidder’s WSOSO covers 1 piece right now, so that is the most you can sell into it.")
                : t("The bidder’s WSOSO covers {count} pieces right now, so that is the most you can sell into it.", {
                    count: funded,
                  })}
            </p>
          ) : null}

          {done ? null : max === 0 ? (
            <p className="sio-note">
              {t(funded === undefined ? "Checking the bidder’s funds…" : "Nothing can be sold into this offer right now.")}
            </p>
          ) : (
            <>
              {single ? null : (
                <label className="sio-count">
                  <span className="offers-label">{t("How many")}</span>
                  <input
                    inputMode="numeric"
                    placeholder={String(max)}
                    value={count}
                    disabled={busy}
                    onChange={(e) => {
                      setCount(e.target.value.replace(/[^0-9]/g, "").slice(0, 3));
                      setSelected(undefined);
                    }}
                  />
                  <small>{t("up to {max}", { max })}</small>
                </label>
              )}

              <div className="sio-pick">
                <span className="offers-label">
                  {t(single ? "Which piece do you want to sell?" : "Which pieces do you want to sell?")}
                </span>
                <PiecePicker
                  label="Pieces to sell"
                  /* An empty string still makes a tile, so the box does not change shape when the pictures land. */
                  pieces={sorted.map((id) => ({ id, art: art.get(id.toString()) ?? "" }))}
                  selected={new Set(pieces.map(pieceKey))}
                  max={max}
                  disabled={busy}
                  onChange={(next) => {
                    setSelected(next);
                    const chosen = chosenPieces(sorted, next, max).length;
                    setCount(chosen === max ? "" : String(chosen));
                  }}
                />
              </div>

              <p className="sio-sum">
                {withSlots(
                  single
                    ? t("You receive {net}, after the {fee} fee.")
                    : n === 1
                    ? t("You receive {net} for 1 piece, after the {fee} fee. One transaction.")
                    : t("You receive {net} for {count} pieces, after the {fee} fee. One transaction.", { count: n }),
                  {
                    net: (
                      <b>
                        <Soso size={14} unit={currencyLabel(offer.currency)}>
                          {formatSoso(gross - fee)}
                        </Soso>
                      </b>
                    ),
                    fee: (
                      <Soso size={12} unit={currencyLabel(offer.currency)}>
                        {formatSoso(fee)}
                      </Soso>
                    ),
                  },
                )}
              </p>

              <button
                type="button"
                className="btn btn-primary btn-block"
                disabled={busy || n === 0}
                onClick={() => {
                  if (mustApprove) trade.approve();
                  else if (mustAllowFee) feeAllowance.allow();
                  else void sell();
                }}
              >
                {n === 0
                  ? t(single ? "Pick a piece" : "Pick at least one piece")
                  : busy
                  ? proving
                    ? t("Checking your pieces…")
                    : t("Working…")
                  : mustApprove
                    ? t("Approve, then sell")
                    : mustAllowFee
                      ? t("Allow fee, then sell")
                      : single
                        ? t("Sell #{id}", { id: pieces[0]!.toString() })
                        : t("Sell {count}", { count: n })}
              </button>
              {mustApprove ? (
                <p className="sio-note">{t("One approval per collection, then the sale.")}</p>
              ) : mustAllowFee ? (
                <p className="sio-note">{t("The fee is taken in WSOSO from what you are paid.")}</p>
              ) : null}
            </>
          )}

          {proofError !== null ? <p className="sio-error">{proofError.message}</p> : null}
          <FillBlocked blocked={fill.blocked} />
          <TxResult
            hash={fill.hash ?? trade.hash}
            confirming={fill.confirming || trade.confirming}
            success={fill.isSuccess || trade.isSuccess}
            error={fill.error ?? trade.error ?? feeAllowance.error}
            successLabel={
              fill.isSuccess
                ? single && sent.length === 1
                  ? t("Sold #{id}", { id: sent[0]!.toString() })
                  : t("Sold {count}", { count: sent.length })
                : "Approved"
            }
          />
        </div>
      </div>
    </>,
    document.body,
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
