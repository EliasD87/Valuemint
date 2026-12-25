"use client";

import { useEffect, useRef, useState } from "react";
import { useAccount, useBalance, useConnect, useDisconnect } from "wagmi";
import { SWITCH_STALLED, useSwitchToChain } from "@/hooks/useChainWrite";
import { valuechain } from "@/config/chain";
import { formatBalance, formatSoso, tinyAddress } from "@/lib/format";
import { useT } from "@/lib/i18n";

import { WalletPicker } from "./WalletPicker";
import { isRefusedConnector } from "@/lib/refusedWallets";
import { WrappedBalance } from "@/components/WrappedBalance";
import { usePendingUnwrap } from "@/hooks/usePendingUnwrap";
import { SosoCallout, WhereIsMySoso } from "@/components/SosoHelp";
import "./TxResult.css";
import "./Wallet.css";
import { Soso } from "@/components/Soso";
import { WalletAvatar } from "@/components/WalletAvatar";

/**
 * Wallet control.
 *
 * Three states matter and each needs a different call to action: no wallet
 * installed at all, connected to the wrong chain, and connected properly. Lumping
 * them into one "Connect" button is how people end up staring at a dead app,
 * so the wrong-network case gets its own loud treatment.
 */
export function Wallet() {
  const t = useT();
  const { address, isConnected } = useAccount();
  // The wallet's real network, from the connection. `useChainId()` only reports
  // chains in the config, so a wallet on Ethereum read as ValueChain (2026-09-25).
  const { chainId, connector } = useAccount();
  // `connect` and the connector list moved into WalletPicker; only the pending
  // flag is still read here, to disable the button while a connection is open.
  const { isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchTo, switching: isSwitching } = useSwitchToChain();
  const [switchStalled, setSwitchStalled] = useState(false);
  const { data: balance } = useBalance({ address, query: { refetchInterval: 15_000 } });
  /** SOSO on its way back from an unwrap: a spinner beside the balance, on any page. */
  const unwrapping = usePendingUnwrap(address)?.state === "working";
  const [open, setOpen] = useState(false);

  /**
   * A press anywhere else closes the menu, and so does Escape.
   *
   * It was a full-screen button behind the menu, except it never covered the
   * screen: the header's `backdrop-filter` makes it the containing block for
   * anything `fixed` inside it, so the button was the size of the header and a
   * press on the page did nothing.
   *
   * "Inside" is asked of React rather than the DOM. The unwrap dialog opens
   * from this menu but is portalled to the body, and React events reach here
   * from it all the same; closing under it would take the dialog down too.
   */
  const pressedInside = useRef(false);
  useEffect(() => {
    if (!open) return;
    const close = () => {
      setCopied(false);
      setOpen(false);
    };
    const onPress = () => {
      if (!pressedInside.current) close();
      pressedInside.current = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && document.querySelector('[role="dialog"]') === null) close();
    };
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  /** Reset on close, so the menu never opens already saying "Copied". */
  const [copied, setCopied] = useState(false);

  /**
   * Nothing here may depend on `window` until after hydration.
   *
   * Whether a provider is injected is only knowable in the browser, and the
   * server has to render something. Deciding on the server and again on the
   * client produced two different buttons for the same markup — React patches
   * it, but the flash is real and the warning was deserved.
   */
  const [mounted, setMounted] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => setMounted(true), []);

  /**
   * A connection through Phantom is dropped the moment it appears, and the
   * picker opens saying why. Phantom cannot reach ValueChain (see
   * lib/refusedWallets), and wagmi restores the last connection on every load,
   * so without this someone who once connected through it was stuck on a
   * "switch in Phantom" that could never work.
   */
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!isConnected || connector === undefined || !isRefusedConnector(connector)) return;
    disconnect();
    setRefused(true);
    setPicking(true);
  }, [isConnected, connector, disconnect]);

  /**
   * The placeholder gates EVERY branch, not just the disconnected one.
   *
   * It used to sit inside `if (!isConnected)`, which left the connected path
   * unguarded — and that is the path that breaks. wagmi restores a previous
   * connection from storage during the first client render, so the server
   * emitted this button while the browser immediately rendered `<div
   * className="wallet">` in its place. React cannot patch a mismatch that
   * changes the element, so it threw away the server's HTML and re-rendered the
   * whole tree on the client.
   *
   * That re-render is what made the root layout's inline `<script>` warn, and
   * why the warning appeared at odd moments — an offer arriving would render,
   * then the recovery would blow it away a frame later. The script was never
   * the problem; this was.
   */
  if (!mounted) {
    return (
      <button className="btn btn-solid" disabled>
        {t("Connect")}<span className="wide-only">{t("\u00a0wallet")}</span>
      </button>
    );
  }

  if (!isConnected) {
    /**
     * One button, and it always asks.
     *
     * This used to branch: an injected provider was connected to immediately,
     * and only its absence produced anything to choose from. So whoever had an
     * extension installed got that extension and no say — not a second
     * extension, not their phone. And the connector it reached for was the
     * generic `injected` one, which is whichever wallet won the race to claim
     * `window.ethereum` rather than one anybody picked.
     */
    return (
      <>
        <button className="btn btn-solid" disabled={isPending} onClick={() => setPicking(true)}>
          {isPending ? (
            <>
              {t("Connecting")}<span className="wide-only">{t("\u00a0your wallet")}</span>…
            </>
          ) : (
            <>
              {t("Connect")}<span className="wide-only">{t("\u00a0wallet")}</span>
            </>
          )}
        </button>
        {picking ? (
          <WalletPicker
            refused={refused}
            onClose={() => {
              setPicking(false);
              setRefused(false);
            }}
          />
        ) : null}
      </>
    );
  }

  if (chainId !== valuechain.id) {
    /**
     * Switch, and a way out. The switch goes to the wallet this account is
     * connected through and gives up after 20s (see `useSwitchToChain`); and
     * Disconnect stays on screen, because a person whose site connection
     * belongs to the wrong wallet needs to reconnect with the right one — this
     * state used to replace the account menu entirely, leaving no way to.
     */
    return (
      <span className="wallet-wrong-group">
        <button
          className="btn wallet-wrong"
          disabled={isSwitching}
          title={switchStalled ? t(SWITCH_STALLED) : undefined}
          onClick={() => {
            setSwitchStalled(false);
            switchTo(valuechain.id).catch(() => setSwitchStalled(true));
          }}
        >
          {isSwitching ? (
            t("Check your wallet…")
          ) : switchStalled ? (
            <>
              {t("Switch in your wallet")}<span className="wide-only">{t("\u00a0— retry")}</span>
            </>
          ) : (
            <>
              {t("Wrong network")}
              <span className="wide-only">
                {connector?.name ? t("\u00a0— switch in {wallet}", { wallet: connector.name }) : t("\u00a0— switch")}
              </span>
            </>
          )}
        </button>
        <button
          type="button"
          className="btn btn-sm wallet-wrong-out"
          /* Which wallet this is, because it is not always the one people think:
             an earlier connection can come back as the active one. */
          title={connector?.name ? t("Connected with {wallet}", { wallet: connector.name }) : undefined}
          onClick={() => disconnect()}
        >
          {t("Disconnect")}
        </button>
      </span>
    );
  }

  return (
    <div
      className="wallet"
      onPointerDown={() => {
        pressedInside.current = open;
      }}
    >
      <button
        className="wallet-trigger"
        onClick={() => {
          setCopied(false);
          setOpen((v) => !v);
        }}
        aria-expanded={open}
      >
        {/*
          One row: who you are, then what you hold.

          The mark carries the live dot as a badge rather than standing beside
          it as a third loose item — the dot qualifies the account, so it
          belongs on the account's own glyph.

          `unit=""` on the balance. The SOSO mark is right there saying it, and
          the word again inside a header pill costs 34px to repeat a symbol.
          Safe here specifically because this is `useBalance` — the chain's own
          native balance — and not an order's currency, which is the case
          `currencyLabel` exists for and must never be hardcoded.
        */}
        {address === undefined ? null : <WalletAvatar address={address} size={26} dot />}

        <span className="mono wallet-addr">{tinyAddress(address)}</span>

        <span className="wallet-rule" aria-hidden="true" />

        <span className="mono wallet-bal">
          <Soso size={13} unit="">
            {formatBalance(balance?.value)}
          </Soso>
        </span>
        {unwrapping ? <span className="txr-spin" title={t("Unwrapping…")} /> : null}
      </button>

      {/* Drops from this button by itself while the wallet is empty. Not while
          the menu is open: the menu carries the same question in its own
          balance row, and two of it stacked would be one too many. */}
      {open ? null : <SosoCallout balance={balance?.value} />}

      {open ? (
        <>
          {/*
            One row per thing, and nothing the pill above already says.

            It opened with "Connected", then the pill's own picture and address
            again at a larger size, then the balance over two lines: most of the
            menu's height went on repeating the button it dropped from. The dot
            on the pill says connected; the address stays only because it is the
            copy button.
          */}
          <div className="wallet-menu">
            <button
              type="button"
              className="wallet-row"
              title={address}
              aria-label={t("Copy address")}
              onClick={() => {
                if (address === undefined) return;
                void navigator.clipboard.writeText(address);
                setCopied(true);
              }}
            >
              <span className="wallet-row-addr">{tinyAddress(address)}</span>
              <span className="wallet-row-end" role="status">
                {copied ? t("Copied") : null}
                {copied ? <CheckIcon /> : <CopyIcon />}
              </span>
            </button>

            {/* The pill hides its balance on phones, so this row is where a
                phone reads it. The exact figure, and which chain's SOSO it is,
                are on hover. */}
            <div
              className="wallet-row"
              title={`${formatSoso(balance?.value)} SOSO ${t("on {chain}", { chain: valuechain.name })}`}
            >
              <span>{t("Balance")}</span>
              <span className="wallet-row-value">
                <Soso size={13} unit="">
                  {formatBalance(balance?.value)}
                </Soso>
              </span>
            </div>

            {/* Nothing unless the balance is empty; then, the way to fill it.
                Its dialog portals to the body, clear of this menu. */}
            <WhereIsMySoso balance={balance?.value} />

            {/*
              Wrapped SOSO, and the way back out of it — but only for somebody
              who has any. Bidding is the only thing that wraps, so most people
              never see this row at all.

              A child component rather than markup here, because it reads the
              order book to find what is already promised to standing bids, and
              this pill is in the header of every page. Inside the menu it
              mounts when the menu opens and not before.
            */}
            <WrappedBalance />

            <div className="wallet-menu-actions">
              {/*
                Approvals is no longer listed here, by request.

                The page itself stays at /approvals and still works — it is
                reached by typing the address or from a link elsewhere, not from
                this menu. It was three items competing for a two-item menu, and
                revoking an approval is a rare, deliberate act rather than
                something to be offered every time somebody checks their
                balance. Put the link back here if that judgement changes; the
                route never went anywhere.
              */}
              <a
                className="wallet-row"
                href={`${valuechain.blockExplorers.default.url}/address/${address}`}
                target="_blank"
                rel="noreferrer noopener"
              >
                {t("View on explorer")}
                <OutIcon />
              </a>
              <button
                type="button"
                className="wallet-row wallet-disconnect"
                onClick={() => {
                  disconnect();
                  setOpen(false);
                }}
              >
                {t("Disconnect")}
                <LeaveIcon />
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** The menu's glyphs: one 14px box and one stroke, so the right edge is a column. */
const ICON = {
  viewBox: "0 0 24 24",
  width: 14,
  height: 14,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function CopyIcon() {
  return (
    <svg {...ICON}>
      <rect x="9" y="9" width="12" height="12" rx="2.5" />
      <path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg {...ICON}>
      <path d="M4.5 12.5l5 5 10-11" />
    </svg>
  );
}

function OutIcon() {
  return (
    <svg {...ICON}>
      <path d="M7 17L17 7M8.5 7H17v8.5" />
    </svg>
  );
}

function LeaveIcon() {
  return (
    <svg {...ICON}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
    </svg>
  );
}
