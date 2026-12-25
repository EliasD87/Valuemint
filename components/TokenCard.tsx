"use client";

import { WarmLink } from "@/components/WarmLink";
import { memo, useState, type ReactNode } from "react";
import { useAccount } from "wagmi";
import { useTokenOffers } from "@/hooks/useTokenOffers";
import { OfferDialog } from "@/components/OfferDialog";
import type { LoadedToken } from "@/hooks/useTokens";
import type { Listing } from "@/lib/seaport";
import { formatSoso } from "@/lib/format";
import { tierClass } from "@/lib/tokenMetadata";
import { heldBackFor } from "@/config/reveal";
import { isUnrevealed, revealShort } from "@/lib/unrevealed";
import { SealIcon } from "@/components/Unrevealed";
import { Art } from "@/components/Art";
import { Wordmark } from "@/components/Wordmark";
import { wordmarkSaying } from "@/config/wordmarks";
import { bundledArtworkFor, cachedArtwork, soleArtworkFor, thumbnailFor } from "@/config/covers";
import { offersAllowed } from "@/config/kols";
import { useNextDraw } from "@/hooks/useNextDraw";
import { DrawBadge } from "@/components/DrawBadge";
import { currentTag, useT } from "@/lib/i18n";
import { GenesisFrame } from "@/components/GenesisFrame";
import { CybereatorCard } from "@/components/CybereatorCard";
import { CYBEREATOR } from "@/lib/cybereator";
import "./TokenCard.css";
import { Soso } from "@/components/Soso";

interface Props {
  token: LoadedToken;
  /** Which collection this token belongs to; the card links into it. */
  collection: `0x${string}`;
  /**
   * The collection's on-chain `name()`, used as the token's identity when the
   * token has none of its own.
   *
   * `name()` is mandatory ERC-721 Metadata and answers even for a collection
   * that publishes nothing per token, so a piece is never really nameless -
   * "Unnamed" was us discarding the one name that exists. Optional because not
   * every caller has it to hand; the card falls back further when it is absent.
   */
  collectionName?: string;
  listing?: Listing;
  owner?: `0x${string}`;
  viewerAddress?: `0x${string}`;
  /**
   * Picking for a bulk buy (2026-10-09). When given, the whole card becomes
   * one toggle — a press selects or clears it rather than opening the piece —
   * and `on` draws the tick. Left out, the card behaves exactly as before.
   */
  pick?: { on: boolean; toggle: () => void };
  /**
   * Does anything vouch for this collection — the factory, or `known.ts`?
   *
   * `undefined` means the caller does not know and the card says nothing. The
   * distinction matters: the marketplace lists any ERC-721 the explorer has
   * indexed, so "we have heard of this contract" was being shown in a way that
   * reads as "we vouch for this contract". Anyone can deploy a contract named
   * after a real collection, point its tokenURI at copies of the artwork, list
   * it, and appear in the same grid under the same name.
   *
   * Deliberately NOT `fromFactory` alone: The Trenches is a first-party
   * collection deployed by script rather than through the factory, and flagging
   * it identically to a stranger's impersonation would teach people to ignore
   * the badge.
   */
  vouched?: boolean;
  /**
   * Whether to badge this as yours.
   *
   * On in a mixed grid, where "Yours" is the whole point — /market and a
   * collection page put your pieces among everyone else's. Off on /portfolio,
   * which is nothing BUT your pieces, so the badge is on every card and
   * therefore tells you nothing about any of them.
   *
   * Only the badge. `isYours` also decides whether this card offers to bid,
   * and that must keep working from the addresses wherever the card appears —
   * a page that turned the badge off should not start offering you your own
   * token.
   */
  markOwned?: boolean;
  /**
   * Set on the handful of cards above the fold. Everything else stays lazy —
   * marking a whole grid priority just moves the queue rather than shortening
   * it.
   */
  priority?: boolean;
  /**
   * What the cheapest comparable piece is listed at.
   *
   * Only shown when this piece is NOT listed, because that is the one case
   * where the card otherwise answers "what is this worth" with "Not listed".
   * When it IS listed, the seller's own price is the more useful number and a
   * floor beside it would invite reading one as the other.
   *
   * The caller decides what "comparable" means — a collection floor, or that
   * piece's own tier where the collection has several. It is not derived here,
   * because a card has no business running a scan.
   */
  floor?: bigint;
  /**
   * Draw the art in its collection's frame (components/GenesisFrame). Only the
   * collection page sets it: the framed slot is taller than square, and in a
   * mixed grid (/market, portfolio) one tall card would unbalance its row.
   */
  framed?: boolean;
}

/**
 * A card re-renders only when what it draws changes (2026-11-10).
 *
 * Grids rebuild every token and listing object on each render, so React's
 * shallow check never matched, and each token document that arrived re-rendered
 * every card on the page. On Cybereator, 350 cards times 350 documents after a
 * deploy emptied the cache, measured at half the main thread blocked for over a
 * minute. This compares the fields the card actually uses. Its own hooks
 * (offers, wallet, language) still update it as before.
 */
function sameCard(a: Props, b: Props): boolean {
  /* Bulk picking hands a fresh toggle each render; always redraw while picking. */
  if (a.pick !== undefined || b.pick !== undefined) return false;
  const x = a.token;
  const y = b.token;
  return (
    x.id === y.id &&
    x.uri === y.uri &&
    x.metadata === y.metadata &&
    x.design === y.design &&
    x.tier === y.tier &&
    x.edition === y.edition &&
    x.image === y.image &&
    a.collection === b.collection &&
    a.collectionName === b.collectionName &&
    a.owner === b.owner &&
    a.viewerAddress === b.viewerAddress &&
    a.vouched === b.vouched &&
    a.priority === b.priority &&
    a.floor === b.floor &&
    a.markOwned === b.markOwned &&
    a.framed === b.framed &&
    a.listing?.order.hash === b.listing?.order.hash &&
    a.listing?.price === b.listing?.price &&
    a.listing?.order.fillable === b.listing?.order.fillable &&
    a.listing?.seller === b.listing?.seller
  );
}

export const TokenCard = memo(TokenCardView, sameCard);

/**
 * Cybereator has a card of its own (components/CybereatorCard.tsx, owner
 * 2026-11-12); every other collection gets the one below. Two components
 * rather than a branch inside one, so neither carries the other's hooks.
 */
function TokenCardView(props: Props) {
  return props.collection.toLowerCase() === CYBEREATOR ? <CybereatorCard {...props} /> : <GenericCard {...props} />;
}

function GenericCard({
  token,
  collection,
  collectionName,
  listing,
  owner,
  viewerAddress,
  vouched,
  priority = false,
  floor,
  /* On by default: a mixed grid is the common case, and that is where the
     badge earns its place. */
  markOwned = true,
  pick,
  framed = false,
}: Props) {
  const t = useT();
  const { isConnected } = useAccount();
  const isYours =
    owner !== undefined &&
    viewerAddress !== undefined &&
    owner.toLowerCase() === viewerAddress.toLowerCase();
  const tier = tierClass(token.tier) ?? "common";

  /**
   * The held-back tail this piece belongs to, or nothing.
   *
   * Read from `tier` and `edition`, NOT from `design`, and that is not a
   * preference — `design` cannot answer this question. `useGenericTokens`,
   * which is what feeds the collection page, derives it as
   * `traitOf("Design") ?? metadata.name ?? "#id"`, so a held-back piece comes
   * back with the design "ValueChain Genesis #78": never undefined, and the
   * first version of this gate silently never fired. `tier` and `edition` are
   * read from traits alone and are absent exactly when the design is withheld.
   *
   * `heldBackFor` is the other half. Absent traits alone describe half the
   * contracts on the chain, and telling a stranger's holder that their piece
   * is awaiting a reveal would be a claim about somebody else's collection.
   */
  const heldBack = heldBackFor(collection);
  /*
   * And the document has to have ARRIVED. A card still loading has no tier and
   * no edition either, so without this every card on the page flashed the
   * sealed ribbon until its metadata landed — a revealed piece's holder told,
   * for a second, that it was a mystery. `isUnrevealed` is false for a missing
   * document and true only for one with traits and no Design.
   */
  const awaitingReveal =
    heldBack !== undefined &&
    isUnrevealed(token.metadata) &&
    token.tier === undefined &&
    token.edition === undefined
      ? heldBack
      : undefined;

  /**
   * The contract answered, and its answer was nothing.
   *
   * `tokenURI` returning an empty string is not a failure and not a slow
   * gateway — it is a collection that publishes no metadata at all, so there is
   * no name, no image and no traits to find anywhere. TestSoDEXTreasureBox is
   * one: it reports `supportsInterface(ERC721Metadata) = true` and then returns
   * `""` for every token, and its `baseURI()` is empty too.
   *
   * Showing the loading shimmer for that is a lie that never resolves, and the
   * reasonable reading of it is that ValueMint is broken. It is not: only the
   * collection's owner can publish artwork, and this one never did.
   *
   * `undefined` still means the read has not landed — that one keeps shimmering.
   */
  const noMetadata = token.uri !== undefined && token.uri.trim() === "";

  /**
   * Our own copy of the artwork, where this collection has one.
   *
   * Preferred over the token's metadata image rather than used as a fallback:
   * for these collections the two are the same picture, and the local file is
   * the smaller, lighter, faster-serving one. See `soleArtworkFor`.
   */
  const image =
    soleArtworkFor(collection) ??
    bundledArtworkFor(token.image, token.uri) ??
    cachedArtwork(thumbnailFor(token.image) ?? token.image);

  /** The art as drawn, inside the collection's frame where the caller asked for one. */
  const frame = (art: ReactNode) =>
    framed ? (
      <GenesisFrame
        tier={token.tier}
        sealedLabel={awaitingReveal !== undefined ? (awaitingReveal.revealBy === undefined ? t("Reveals at mint-out") : t("Reveals {date}", { date: revealShort(awaitingReveal, currentTag()) })) : undefined}
      >
        {art}
      </GenesisFrame>
    ) : (
      art
    );

  /** The collection's drawn name, if this piece's name is the word it draws. */
  const titleMark = wordmarkSaying(collection, token.design);

  /**
   * One scan for the whole marketplace, shared by every card. React Query
   * collapses the identical key, so a grid of twenty cards costs one log scan
   * rather than twenty.
   *
   * This now includes collection-wide bids, so a card shows a price somebody
   * will actually pay for it even when nobody has named this exact piece -
   * which, for a collection of one design in five editions, is most of them.
   */
  const { offers } = useTokenOffers(collection, token.id);
  const offer =
    offers.length === 0 ? undefined : { count: offers.length, best: offers[0]!.priceWei };
  const [offering, setOffering] = useState(false);
  /* This week's cut-off for SoDEX's draw (config/treasureDraw.ts); one request for the whole grid. */
  const nextDraw = useNextDraw();

  /**
   * The card used to be a single `<Link>` wrapping everything, which left
   * nowhere valid to put a button: a button inside an anchor is invalid HTML
   * and the click handling is ambiguous even where browsers tolerate it.
   *
   * So the card is a container now, with the link stretched invisibly across it
   * and the offer button sitting above that overlay. The whole card is still
   * one target; the button is a smaller one on top of it.
   */
  return (
    <article className={`tcard${pick?.on === true ? " is-picked" : ""}`}>
      <WarmLink
        href={`/token/${collection}/${token.id}`}
        className="tcard-hit"
        aria-label={`${token.design ?? collectionName ?? t("Token")} #${token.id.toString()}`}
      />
      <div className={`tcard-media${framed ? " is-framed" : ""}`}>
        {frame(image !== undefined ? (
          /**
           * Through `Art`, not a bare <img>.
           *
           * IPFS serves exactly what was pinned and nothing smaller, so a raw
           * tag put the full original into a ~240px slot: measured at ~270KB
           * and 2.5-3.3s per image from the gateway, times a dozen cards. The
           * optimiser fetches once, resizes to the slot and caches, which is
           * the whole reason `Art` exists — this card simply never used it.
           */
          <Art
            src={image}
            alt={token.design ?? `${collectionName ?? t("Token")} ${token.id}`}
            sizes="(max-width: 560px) 50vw, (max-width: 1100px) 33vw, 260px"
            priority={priority}
            /*
              Cards move. This is the grid the owner was looking at when they
              said, twice, that the GIF was not playing — the token page had
              been fixed and this had not, because a 2.3 MB animation times
              sixty cards was the wrong sum. It is the wrong sum: `useMoving`
              fetches one file per distinct artwork URL, and these collections
              point every token at the same one, so a full grid of Cybereators
              costs a single 598 KB download.
            */
            motion
          />
        ) : noMetadata ? (
          <div className="tcard-placeholder tcard-bare">
            <span>{t("No artwork published")}</span>
          </div>
        ) : (
          <div className="tcard-placeholder tcard-loading" aria-hidden="true" />
        ))}
        {/*
          The tier, as a band across the top of the art rather than a chip in
          the corner.

          It reuses `chip-<tier>` for the tier's identity and overrides the two
          colour properties, so a tier added to the palette needs nothing here.
          The ink is `--paper` and that is not a guess: measured across all six
          tiers, every colour is DARK in the light theme (luminance .077-.149)
          and LIGHT in the dark one (.336-.456), so the readable ink is always
          the inverse of the page's — which is what `--paper` is. Worst pair is
          5.27:1, best 9.29:1.
        */}
        {/* A framed card names its tier on the nameplate instead. */}
        {framed ? null : token.tier !== undefined ? (
          <span className={`tcard-ribbon chip-${tier}`}>{token.tier}</span>
        ) : awaitingReveal !== undefined ? (
          /*
            A sealed piece has no tier to show, and the slot where every other
            card names one is exactly where a holder looks. Left empty, a grid
            of identical "?" helmets read as broken; the date in the tier's
            place says the blank is deliberate and when it ends.
          */
          <span className="tcard-ribbon tcard-ribbon-sealed">
            <SealIcon size={10} />
            {(awaitingReveal.revealBy === undefined ? t("Reveals at mint-out") : t("Reveals {date}", { date: revealShort(awaitingReveal, currentTag()) }))}
          </span>
        ) : null}

        <div className="tcard-badges">
          {isYours && markOwned ? <span className="chip chip-up">{t("Yours")}</span> : null}
        </div>

        {/* SoDEX's next Treasure Box draw counts only boxes minted after the
            last snapshot (config/treasureDraw.ts). Bottom-left, clear of the
            tier ribbon across the top. */}
        {nextDraw.counts(collection, token.id) ? <DrawBadge variant="card" /> : null}
      </div>

      <div className="tcard-body">
        <div className="tcard-head">
          {/*
            The collection's own drawing of its name, where there is one.

            Same substitution the featured grid and the collection heading
            already make, and it lands on the same `.tcard-title` slot the
            grid uses — which is why `Wordmark.css` beats that class's
            `flex: 1` with a doubled selector rather than a width here.

            `wordmarkSaying` rather than `wordmarkFor`: this text is the
            PIECE's name, and the mark may only stand in for it when it spells
            the same word. See the note on it in `config/wordmarks.ts`.
          */}
          {titleMark !== undefined && token.design !== undefined ? (
            <Wordmark mark={titleMark} name={token.design} className="tcard-title" />
          ) : (
            <span className="tcard-title">
              {token.design ??
                (noMetadata ? (
                  <span className="tcard-fallback-name">{collectionName ?? t("Unnamed")}</span>
                ) : (
                  "—"
                ))}
            </span>
          )}
          <span className="tcard-num">#{token.id.toString()}</span>
        </div>

        {/*
          The price, under the art and in the largest type on the card.

          It used to be plated over the foot of the artwork in small capitals,
          and people reported it hard to find: a figure on a picture reads as
          part of the picture. Marketplaces people already know put it here,
          under the image, as the one number on the card, and the eye goes
          looking for it here first.

          Everything else that is true goes on the bottom line with the offers
          and the Offer button, rather than a line of its own that stood empty
          on every card of a collection with no editions.
        */}
        <div className="tcard-money">
          {listing !== undefined ? (
            <span className="tcard-amount">
              <Soso size={15} unit="">
                {formatSoso(listing.price)}
              </Soso>
            </span>
          ) : (
            <span className="tcard-amount is-none">{t("Not listed")}</span>
          )}
        </div>

        {/*
          Offers matter most on tokens that are *not* listed, where buying is
          not an option - and until now the only route to one was navigating
          into the token page, which nobody discovers. Owners see the standing
          bid rather than a button: they accept on the token page, where the
          slippage guard and the full list of bidders live.

          Beside them, whatever else applies, and only that: a warning, a
          floor for an unlisted piece, the edition or a reveal date. A floor
          is always labelled — it is somebody ELSE'S price, and a bare figure
          would read as this piece's own. "No offers" only when nothing else
          is there to say.
        */}
        <div className="tcard-offer-row">
          <span className="tcard-meta">
            {vouched === false ? (
              <span
                className="tcard-unverified"
                title={t("Not created through ValueMint. Check the contract address before buying — anyone can deploy a collection using someone else's name and artwork.")}
              >
                {t("Unverified")}
              </span>
            ) : null}
            {listing === undefined && floor !== undefined ? (
              <span className="tcard-floor">
                {t("Floor")}{" "}
                <Soso size={12} unit="">
                  {formatSoso(floor)}
                </Soso>
              </span>
            ) : null}
            {/*
              A held-back piece has no edition. The date is on the ribbon over
              the art, so this says the other reassuring fact: the design is
              already decided. Both conditions, as ever: a document naming no
              design is not enough, or a third-party contract that publishes
              none would advertise a reveal it never promised.
            */}
            {awaitingReveal !== undefined ? (
              <span className="tcard-reveal">{t("Design sealed")}</span>
            ) : token.edition !== undefined ? (
              <span>{t("Ed. {edition}", { edition: token.edition })}</span>
            ) : null}
            {!offersAllowed(collection) ? null : offer !== undefined ? (
              <span className="tcard-offer-best">
                {offer.count > 1 ? t("{count} offers · ", { count: offer.count }) : ""}
                {t("best")} <b>{formatSoso(offer.best)}</b>
              </span>
            ) : (listing === undefined && floor !== undefined) ||
              awaitingReveal !== undefined ||
              token.edition !== undefined ? null : (
              <span className="tcard-offer-none">{t("No offers")}</span>
            )}
          </span>

          {/*
            Buy beside Offer on anything listed that is not yours. The whole
            card already opens the piece, but nothing said "you can buy this
            here": a listed card and an unlisted one offered the same single
            button. Buy goes to the piece's page, where the purchase itself
            happens — with the stale-listing check, the price-moved warning and
            the wallet prompt that live there — rather than buying from a card.
            Shown connected or not: that page asks for the wallet.
          */}
          <span className="tcard-acts">
            {listing !== undefined && !isYours ? (
              <WarmLink className="tcard-buy-btn" href={`/token/${collection}/${token.id}`}>
                {t("Buy")}
              </WarmLink>
            ) : null}
            {isConnected && !isYours && offersAllowed(collection) ? (
              <button type="button" className="tcard-offer-btn" onClick={() => setOffering(true)}>
                {t("Offer")}
              </button>
            ) : null}
          </span>
        </div>
      </div>

      {/* Above the link and both buttons, so a press while picking only ever picks. */}
      {pick === undefined ? null : (
        <button
          type="button"
          className="tcard-pick"
          aria-pressed={pick.on}
          aria-label={t(pick.on ? "Remove {name} from the bulk buy" : "Add {name} to the bulk buy", {
            name: `${token.design ?? collectionName ?? t("token")} #${token.id.toString()}`,
          })}
          onClick={pick.toggle}
        >
          <span className="tcard-pick-mark" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="12" height="12">
              <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
      )}

      {offering ? (
        <OfferDialog
          collection={collection}
          tokenId={token.id}
          name={token.design ?? `#${token.id.toString()}`}
          onClose={() => setOffering(false)}
        />
      ) : null}
    </article>
  );
}

export function TokenCardSkeleton() {
  return (
    <div className="tcard" aria-hidden="true" style={{ pointerEvents: "none" }}>
      <div className="tcard-media">
        <div className="tcard-placeholder tcard-loading" />
      </div>
      <div className="tcard-body">
        <div className="skeleton" style={{ height: "1rem", width: "58%" }} />
        <div className="skeleton" style={{ height: "1.3rem", width: "46%" }} />
        <div className="skeleton" style={{ height: "0.8rem", width: "70%" }} />
      </div>
    </div>
  );
}
