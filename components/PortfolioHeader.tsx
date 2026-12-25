"use client";

import { useEffect, useState, type ReactNode } from "react";
import { erc20Abi } from "viem";
import { useReadContract } from "wagmi";
import { WalletAvatar } from "@/components/WalletAvatar";
import { Soso } from "@/components/Soso";
import { WhereIsMySoso } from "@/components/SosoHelp";
import { UnwrapDialog } from "@/components/UnwrapDialog";
import { UnwrapProgress } from "@/components/UnwrapProgress";
import { usePendingUnwrap } from "@/hooks/usePendingUnwrap";
import { useSosoPrice } from "@/hooks/useSosoPrice";
import { deployment } from "@/config/contracts";
import { formatBalance, formatSoso, formatSosoFixed, shortAddress } from "@/lib/format";
import { formatUsd, sosoToUsd } from "@/lib/usd";
import { useT } from "@/lib/i18n";

/**
 * The top of a portfolio, in one line: whose it is, and what they can spend.
 *
 * It was a band of boxed figures, three rows deep in each: a label, a number
 * and small print (owner, 2026-12-25: "keep it simple"). Nearly all of it was
 * said again right underneath — how many pieces and collections, how many
 * listed, how many offers — and between them they pushed the first piece most
 * of the way down a laptop screen. What stays is what is nowhere else on the
 * page. No figure here says what the pieces are worth: a floor is often one
 * listing on a marketplace this new, and that cell came out the same day.
 *
 * The money reads left to right as a sum: what it comes to in dollars, then
 * the SOSO and the WSOSO that make it up, the same size and a hairline apart.
 * Dollars used to sit beside the SOSO alone while covering both. They vanish
 * rather than read "$0.00" while the price is unknown. A button counting the
 * offers was here for a day; the Offers tab wears that number right below.
 *
 * **Anybody's wallet, not only yours.** `/address/…` draws the same header for
 * a wallet somebody searched for. Everything shown is read for `address`, never
 * for whoever is connected — the WSOSO line used to come from `useWsoso`, which
 * reads the CONNECTED account, and would have printed the visitor's own wrapped
 * balance under a stranger's name. `own` only turns off what makes sense solely
 * for the wallet's holder: unwrapping, and the "where is my SOSO" prompt.
 */
export function PortfolioHeader({
  address,
  balance,
  own = true,
  heading = "Portfolio",
  extra,
}: {
  address: `0x${string}`;
  /** Native SOSO held. `undefined` until the read lands. */
  balance?: bigint;
  /** The viewer holds this wallet. False on somebody else's /address page. */
  own?: boolean;
  /** The page's heading, for the outline — the address is what shows. */
  heading?: string;
  /** Beside the address: a "this is you" badge, a share control. */
  extra?: ReactNode;
}) {
  const t = useT();
  const price = useSosoPrice();
  /* Offers are made in WSOSO, so a bidder's spending money is partly wrapped.
     Read for THIS address — see the note above. */
  const { data: wsosoRaw } = useReadContract({
    address: deployment.wsoso,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [address],
    query: { refetchInterval: 15_000 },
  });
  /* While an unwrap is on its way, what was held when it was sent: the figure
     goes when the SOSO has arrived, not before. */
  const pending = usePendingUnwrap(address);
  const wsoso = pending?.held ?? wsosoRaw ?? 0n;
  const [unwrapping, setUnwrapping] = useState(false);

  /**
   * Dollars for everything spendable: SOSO and WSOSO together (2026-10-09).
   * WSOSO is SOSO one for one, so leaving it out understated the wallet by
   * exactly what its owner had put behind offers. Held back until both reads
   * are in, so the figure does not land once and then jump.
   */
  const usd =
    balance === undefined || wsosoRaw === undefined || price === undefined
      ? undefined
      : sosoToUsd(balance + wsoso, price);

  return (
    <section className="ph" aria-label={heading}>
      <div className="ph-id">
        <WalletAvatar address={address} size={40} />
        <div className="ph-who">
          <h2 className="ph-title">{heading}</h2>
          <div className="ph-addr">
            <span className="ph-addr-text" title={address}>
              {shortAddress(address)}
            </span>
            <CopyButton text={address} />
            <a
              className="ph-icon"
              href={`${deployment.explorer}/address/${address}`}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={t("View this wallet on the block explorer")}
              title={t("View on the explorer")}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path
                  d="M6 3.5H4.5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V10M9 3.5h3.5V7M12.5 3.5 7.5 8.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
          </div>
        </div>
        {extra === undefined ? null : <div className="ph-extra">{extra}</div>}
      </div>

      <div className="ph-money">
        {usd === undefined ? null : (
          <span
            className="ph-usd"
            title={
              wsoso > 0n
                ? t("{soso} SOSO + {wsoso} WSOSO, at CoinGecko's current SOSO price", {
                    soso: formatSosoFixed(balance ?? 0n),
                    wsoso: formatSosoFixed(wsoso),
                  })
                : t("At CoinGecko's current SOSO price")
            }
          >
            {formatUsd(usd)}
          </span>
        )}

        {balance === undefined ? (
          <span className="skeleton ph-fig-wait" aria-label={t("Loading balance")} role="status" />
        ) : (
          <span className="ph-fig" title={`${formatSoso(balance, 18)} SOSO`}>
            <span className="ph-hidden">{t("Balance")} </span>
            <Soso size={14}>{formatBalance(balance)}</Soso>
          </span>
        )}

        {/* Wrapped SOSO is spending money too, named apart because it is a
            different token. The dialog says what it is: a seller who accepts
            an offer is PAID in it, and the SOSO they expected never arrives
            as SOSO. */}
        {wsoso > 0n ? (
          <span className="ph-fig" title={`${formatSoso(wsoso, 18)} WSOSO`}>
            <Soso size={14} unit="WSOSO">
              {formatBalance(wsoso)}
            </Soso>
            {pending !== undefined ? (
              <UnwrapProgress pending={pending} />
            ) : own ? (
              <button type="button" className="ph-unwrap" title={t("Unwrap to SOSO")} onClick={() => setUnwrapping(true)}>
                {t("Unwrap")}
              </button>
            ) : null}
          </span>
        ) : null}
        {unwrapping ? <UnwrapDialog onClose={() => setUnwrapping(false)} /> : null}

        {/* Only while the balance is empty: the question an empty wallet
            raises, answered where it is raised — and only to its holder. */}
        {own ? <WhereIsMySoso balance={balance} /> : null}
      </div>
    </section>
  );
}

/** Copies the address, and says so for a moment. */
function CopyButton({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(id);
  }, [copied]);

  return (
    <button
      type="button"
      className={`ph-icon${copied ? " is-done" : ""}`}
      aria-label={copied ? t("Address copied") : t("Copy address")}
      title={copied ? t("Copied") : t("Copy address")}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => setCopied(true));
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        {copied ? (
          <path
            d="M3.5 8.5 6.5 11.5 12.5 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <>
            <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path
              d="M10.5 3.5V3.4A1.4 1.4 0 0 0 9.1 2H4.4A1.4 1.4 0 0 0 3 3.4v4.7a1.4 1.4 0 0 0 1.4 1.4h.1"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
    </button>
  );
}
