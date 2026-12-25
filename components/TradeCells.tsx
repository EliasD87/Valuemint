"use client";

import Link from "next/link";
import { WalletMark } from "@/components/WalletMark";
import { deployment } from "@/config/contracts";
import { agoLong, agoShort } from "@/lib/ago";
import { timeAgoShort, tinyAddress } from "@/lib/format";
import { useT } from "@/lib/i18n";

/** The cells every history table shares: what happened, who, and when. */

/** ValueChain's block time, measured. Only used to date a row, never to price one. */
const SECONDS_PER_BLOCK = 2.065;

/** `sale` is a sale seen from outside; `bought` and `sold` are the same one from either side. */
export type TradeEvent = "sale" | "bought" | "sold" | "listed" | "offer" | "cancelled";

const LABEL: Record<TradeEvent, string> = {
  sale: "Sold",
  bought: "Bought",
  sold: "Sold",
  listed: "Listed",
  offer: "Offer made",
  cancelled: "Cancelled",
};

/** In, out, a tick, a price tag, a coin, a cross: one 24px box and one stroke. */
const ICON: Record<TradeEvent, string> = {
  sale: "M5 12.5l4.5 4.5L19 7.5",
  bought: "M17 7L7 17M7 8.5V17h8.5",
  sold: "M7 17L17 7M8.5 7H17v8.5",
  listed: "M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.6 6.6a1.5 1.5 0 0 1-2.1 0zM8 8h.01",
  offer: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 8v8M8.5 12h7",
  cancelled: "M7 7l10 10M17 7L7 17",
};

export function EventTag({ event }: { event: TradeEvent }) {
  const t = useT();
  return (
    <span className={`tr-tag tr-tag-${event}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={ICON[event]} />
      </svg>
      {t(LABEL[event])}
    </span>
  );
}

/** How long ago a block was, linked to it. The block number itself is in the tooltip. */
export function When({ block, head }: { block: bigint; head: bigint | undefined }) {
  const t = useT();
  const at = head === undefined ? undefined : Math.floor(Date.now() / 1000) - Number(head - block) * SECONDS_PER_BLOCK;
  const ago = at === undefined ? undefined : agoShort(t, at);
  return (
    <a
      className="tr-when"
      href={`${deployment.explorer}/block/${block.toString()}`}
      target="_blank"
      rel="noreferrer noopener"
      title={`${at === undefined ? "" : `${agoLong(t, at)} · `}${t("block #{block}", { block: block.toString() })}`}
    >
      {ago === undefined ? `#${block.toString()}` : timeAgoShort(at!) === "now" ? t("just now") : t("{ago} ago", { ago })}
    </a>
  );
}

/** A wallet, as its mark and a short address, or "You". Costs no request. */
export function Wallet({
  address,
  viewer,
  mark = true,
}: {
  address: `0x${string}` | undefined;
  viewer: string | undefined;
  mark?: boolean;
}) {
  const t = useT();
  if (address === undefined) return <span className="dim">&mdash;</span>;
  const mine = viewer !== undefined && viewer.toLowerCase() === address.toLowerCase();
  return (
    <Link className={mine ? "tr-addr tr-wallet tr-you" : "tr-addr tr-wallet"} href={`/address/${address}`} title={address} prefetch={false}>
      {mark ? <WalletMark address={address} size={18} /> : null}
      {mine ? t("You") : tinyAddress(address)}
    </Link>
  );
}
