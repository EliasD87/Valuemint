"use client";

import { parseEther } from "viem";

import { use, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useAccount, useReadContract } from "wagmi";
import { ValueChainCollectionAbi, deployment } from "@/config/contracts";
import { SEAPORT } from "@/config/seaport";
import { useTokenMetadata, trait } from "@/hooks/useCollection";
import { tierClass, tierOf } from "@/lib/tokenMetadata";
import { displayName } from "@/lib/collectionName";
import { useTokenStandard } from "@/hooks/useTokenStandard";
import { MultiTokenView } from "./MultiTokenView";
import { useSeaportFill, useSeaportTrade } from "@/hooks/useSeaportTrade";
import { useListingFor } from "@/hooks/useSeaportOrders";
import { splitFee } from "@/lib/seaport";
import { priceMoved } from "@/lib/fillCheck";
import { Offers } from "@/components/Offers";
import { offersAllowed } from "@/config/kols";
import { useNextDraw } from "@/hooks/useNextDraw";
import { DrawBadge } from "@/components/DrawBadge";
import { TxResult } from "@/components/TxResult";
import { FillBlocked } from "@/components/FillBlocked";
import { ShareLink } from "@/components/ShareLink";
import { formatSoso, resolveMediaUrl, shortAddress } from "@/lib/format";
import { AddressLink } from "@/components/AddressLink";
import { MovingArt } from "@/components/MovingArt";
import { bundledArtworkFor, cachedArtwork, soleArtworkFor } from "@/config/covers";
import { Wordmark } from "@/components/Wordmark";
import { TokenStats } from "@/components/TokenStats";
import { TokenTraits } from "@/components/TokenTraits";
import { Unrevealed } from "@/components/Unrevealed";
import { heldBackFor } from "@/config/reveal";
import { isUnrevealed } from "@/lib/unrevealed";
import { wordmarkSaying } from "@/config/wordmarks";
import "@/styles/token.css";
import { Activity } from "@/components/Activity";
import { Steps } from "@/components/Steps";
import { ConnectButton } from "@/components/ConnectButton";
import { OfferDialog } from "@/components/OfferDialog";
import { VerifiedMark } from "@/components/VerifiedMark";
import { Soso } from "@/components/Soso";
import { avatarFor } from "@/config/covers";
import { useSosoPrice } from "@/hooks/useSosoPrice";
import { useTokenOffers } from "@/hooks/useTokenOffers";
import { useActivity } from "@/hooks/useActivity";
import { formatUsd, sosoToUsd } from "@/lib/usd";
import { useT } from "@/lib/i18n";


/**
 * The typed price as wei, or 0n if it is not a number yet.
 *
 * The preview used `BigInt(Math.round(Number(price) * 1e18))` while the order
 * itself is built with `parseEther`. The two agree for ordinary input and
 * diverge past ~15 significant digits, so the split shown to a seller was not
 * always the split they got. It also threw on a half-typed value — `parseEther`
 * rejects "0." and "1.2.3" — which is exactly what a controlled input contains
 * between keystrokes.
 */
function safeParseEther(value: string): bigint {
  if (value.trim() === "") return 0n;
  try {
    return parseEther(value);
  } catch {
    return 0n;
  }
}

export function TokenView({
  params,
}: {
  params: Promise<{ address: string; id: string }>;
}) {
  const { address: collectionParam, id } = use(params);
  const collection = /^0x[0-9a-fA-F]{40}$/.test(collectionParam)
    ? (collectionParam as `0x${string}`)
    : undefined;
  const tokenId = (() => {
    try {
      return BigInt(id);
    } catch {
      return undefined;
    }
  })();

  const { address } = useAccount();
  const t = useT();
  /**
   * Which page to render at all.
   *
   * Read before anything else, because the two standards disagree about the
   * basics: everything below this point calls `ownerOf` and assumes a single
   * listing, neither of which exists for an edition token. Hooks still run in a
   * fixed order - this one is unconditional and the delegation happens after
   * the rest are declared.
   */
  const { standard, isLoading: loadingStandard } = useTokenStandard(collection);
  const { data: metadata, isLoading, uri: tokenUri } = useTokenMetadata(collection, tokenId);

  /** The collection's drawn name, if this piece's name is the word it draws. */
  const titleMark = wordmarkSaying(collection, metadata?.name);

  /**
   * The collection's own `name()`, which is a different question from the
   * token's.
   *
   * A collection can publish no per-token metadata and still be perfectly
   * well named on chain - `name()` is mandatory ERC-721 Metadata and
   * TestSoDEXTreasureBox answers it fine. So "Token #4456" was throwing away
   * the one piece of identity that IS available. `TestSoDEXTreasureBox #4456`
   * is what the explorer and every other marketplace shows for the same piece.
   *
   * Above the early returns, like every hook in this component.
   */
  const { data: collectionName } = useReadContract({
    address: collection,
    abi: ValueChainCollectionAbi,
    functionName: "name",
    query: { enabled: collection !== undefined, staleTime: Infinity, gcTime: Infinity },
  });
  const trade = useSeaportTrade(collection);
  const fill = useSeaportFill();
  const [price, setPrice] = useState("");

  /**
   * Which button was last pressed.
   *
   * The result banner used to take its wording from the panel's *state* rather
   * than from what happened: `successLabel={listed ? "Done" : "Listed"}`. So
   * approving — which is step one of two and lists nothing — reported "Listed."
   * while the piece was still unlisted and the real work had not begun. The
   * only thing that knows what a receipt means is the button that caused it.
   */
  const [lastAction, setLastAction] = useState<
    "approve" | "list" | "cancel" | "buy" | undefined
  >(undefined);

  const { data: owner, error: ownerError, refetch: refetchOwner } = useReadContract({
    address: collection,
    abi: ValueChainCollectionAbi,
    functionName: "ownerOf",
    args: tokenId === undefined ? undefined : [tokenId],
    /**
     * Polled, because this read decides more than a label.
     *
     * `owner` drives the Owner field, `active` (whether Buy is offered), and
     * `isOwner`, which is handed to `Offers` and gates every Accept button. It
     * had no `refetchInterval`, so on a page left open it was only ever as
     * fresh as the last mount or the last write — while the order book beside
     * it refreshed every 25-30s. A holder who sold elsewhere kept being offered
     * Accept, and a buyer kept being offered Buy against a token that had moved.
     */
    query: {
      enabled: tokenId !== undefined && collection !== undefined,
      refetchInterval: 25_000,
    },
  });

  const { listing, isLoading: loadingListing, logsUnavailable } = useListingFor(collection, tokenId);

  /**
   * Whether the listing can actually be filled.
   *
   * Seaport holds no listing state of its own, so "stale" is not something the
   * order can tell us - the order stays perfectly valid while the seller walks
   * the token out of their wallet or revokes approval. Both are read from the
   * collection, and only a listing whose seller still holds the token and still
   * lets Seaport move it is offered as buyable.
   */
  const { data: sellerApproved, refetch: refetchApprovalState } = useReadContract({
    address: collection,
    abi: ValueChainCollectionAbi,
    functionName: "isApprovedForAll",
    args: listing === undefined ? undefined : [listing.maker, SEAPORT],
    query: { enabled: listing !== undefined && collection !== undefined, refetchInterval: 15_000 },
  });

  /** What listing at the typed price would pay out. No contract call: it is arithmetic. */
  const preview = (() => {
    let asked = 0n;
    try {
      asked = price === "" ? 0n : safeParseEther(price);
    } catch {
      asked = 0n;
    }
    const { fee, net } = splitFee(asked);
    return { price: asked, proceeds: net, fee };
  })();

  /**
   * Lifted above the early returns below. It used to sit after them, so an
   * invalid token id rendered one fewer hook than every other path - React's
   * one hard rule. `afterAction` is declared further down; the effect body only
   * runs after the whole component function has, so the reference is live by
   * then.
   */
  useEffect(() => {
    if (trade.isSuccess || fill.isSuccess) afterAction();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trade.isSuccess, trade.hash, fill.isSuccess, fill.hash]);

  /**
   * The listing is on chain but the order book has not seen it yet.
   *
   * A listing reaches the chain through `validate()`, and the book is rebuilt
   * from logs — which the scanner deliberately reads six confirmations behind
   * the head, then polls every thirty seconds. So for up to about forty
   * seconds after a successful list, the transaction has succeeded and
   * `listing` is still undefined.
   *
   * What the page did with that gap was contradict itself: STATUS said "Not
   * listed", the sell form reopened with the price still typed in it, and the
   * green "Listed." banner sat underneath. The obvious reading is that it did
   * not work, and the obvious response is to list again — which produces two
   * live orders at two prices, and a buyer takes the cheaper one.
   *
   * Cancelling has the same gap in the other direction.
   */
  const justListed = lastAction === "list" && trade.isSuccess && listing === undefined;
  const justCancelled = lastAction === "cancel" && trade.isSuccess && listing !== undefined;
  /**
   * You bought it, and the book has not noticed.
   *
   * The same gap as the two above, in a third direction, and the one that read
   * worst: the purchase succeeded, `ownerOf` came back as you, and the panel
   * then showed the seller's order as "stale" with a Cancel button under it —
   * over a green "Bought." Three true statements arranged into nonsense.
   */
  const justBought = lastAction === "buy" && fill.isSuccess && listing !== undefined;
  const settling = justListed || justCancelled || justBought;

  /**
   * Also lifted above the early returns, and for the same hard reason.
   *
   * These two used to sit below the `loadingStandard` and `erc1155` branches.
   * The first render of any token whose standard was not already cached takes
   * the loading branch and stops before them; the render after it runs the
   * whole body and reaches them. That is two extra hooks appearing on the
   * second render of the same component — React #310, "rendered more hooks
   * than during the previous render" — and it took the whole page down with
   * the error boundary rather than degrading. It only showed on collections
   * the app had not read a standard for yet, which is why it survived: every
   * first-party collection was warm.
   *
   * The lifted effect above this one carries the same note. A hook added to
   * this component goes ABOVE this line, always.
   */
  const queryClient = useQueryClient();

  /** Which of the two lists under the trade card is showing. */
  const [tab, setTab] = useState<"offers" | "activity">("offers");
  /** The offer dialog, the same one a card opens. */
  const [offering, setOffering] = useState(false);
  const sosoUsd = useSosoPrice();
  /** This week's Treasure Box cut-off (config/treasureDraw.ts). */
  const nextDraw = useNextDraw();
  /**
   * Counts for the two tab labels. Both are the queries the panels themselves
   * mount, so React Query hands back the same data rather than reading twice.
   */
  const { offers: tokenOffers } = useTokenOffers(collection, tokenId);
  const { rows: historyRows } = useActivity(collection, tokenId);

  /**
   * The price that was on screen when Buy was pressed.
   *
   * Kept so that "somebody bought this" can become "somebody bought this, and
   * it is listed again at 14 SOSO" — which is the version with something to do
   * about it.
   */
  const [tried, setTried] = useState<{ hash: string; priceWei: bigint } | undefined>(undefined);

  /** What the listing is now, against what was tried. */
  const moved =
    fill.blocked !== undefined && tried !== undefined
      ? priceMoved(tried.priceWei, listing?.priceWei)
      : undefined;

  /**
   * Is the order that was refused still the one on screen?
   *
   * The refusal is about one order, not about the piece. A seller who cancels
   * and immediately re-lists has produced a different order with a different
   * hash, and that one may be perfectly fillable — so the block has to lift
   * when the book moves on, or the page would refuse a live listing on the
   * strength of a dead one.
   */
  const blockedNow =
    fill.blocked !== undefined && tried !== undefined && listing?.hash === tried.hash;

  /**
   * While a write is settling, chase it instead of waiting for the poll.
   *
   * The order book refetches every thirty seconds and reads six confirmations
   * behind the head, so a listing could take the better part of a minute to
   * appear — during which the page had already said "Listed." An immediate
   * refetch cannot help: the block is not readable yet. Asking every six
   * seconds until the book agrees turns roughly forty seconds into roughly
   * fifteen, and stops by itself the moment `settling` goes false.
   */
  useEffect(() => {
    if (!settling) return;
    const tick = () => {
      /**
       * Both keys, because there are two sources now.
       *
       * The book is read from the index when there is one and scanned when
       * there is not, and this chase was written when scanning was the only
       * way. Invalidating only the scan meant a page that had just listed sat
       * on a cached indexed copy for the full thirty seconds and told its owner
       * "Not listed" the whole time — the exact contradiction the comment above
       * exists to prevent.
       */
      void queryClient.invalidateQueries({ queryKey: ["indexed-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["seaport-validated"] });
    };
    const interval = setInterval(tick, 6_000);
    // Give up after a minute rather than polling a page somebody left open.
    const stop = setTimeout(() => clearInterval(interval), 60_000);
    return () => {
      clearInterval(interval);
      clearTimeout(stop);
    };
  }, [settling, queryClient]);

  if (tokenId === undefined || collection === undefined) {
    return (
      <section className="page section">
        <h1 className="token-title">{t("That isn’t a valid token.")}</h1>
        <Link className="btn" href="/">
          {t("Back to the marketplace")}
        </Link>
      </section>
    );
  }

  /**
   * Edition tokens get their own page. Everything below assumes `ownerOf` and a
   * single listing, and an ERC-1155 id has neither - it has a set of holders and
   * a listing per seller.
   *
   * Waiting on `loadingStandard` rather than guessing: rendering the ERC-721
   * page first and swapping would show "Owner —" and a dead Buy button for a
   * beat on every edition token.
   */
  if (loadingStandard) {
    return (
      <section className="page section">
        <div className="token-placeholder skeleton" />
      </section>
    );
  }
  if (standard === "erc1155") {
    return <MultiTokenView collection={collection} tokenId={tokenId} />;
  }

  const isOwner =
    owner !== undefined && address !== undefined && (owner as string).toLowerCase() === address.toLowerCase();

  /**
   * Whether the standing order is *yours*, which is not the same as holding the
   * piece — and the panel used to treat them as the same question.
   *
   * Seaport lets the offerer cancel and nobody else, so Cancel belongs to the
   * maker. Keying it off ownership offered the button to anyone who acquired a
   * listed token: buy one here and, for the half-minute before the book catches
   * up, the page handed you a Cancel button for the seller's order. Pressing it
   * reverts — Seaport checks — so it cost a wasted transaction rather than
   * anything worse, but it is nonsense on its face.
   */
  const isMaker =
    listing !== undefined &&
    address !== undefined &&
    listing.maker.toLowerCase() === address.toLowerCase();

  const listed = listing !== undefined;

  const listPrice = listing?.priceWei ?? 0n;
  /** Fillable now: the seller still holds it, and Seaport is still allowed to move it. */
  const active =
    listing !== undefined &&
    sellerApproved === true &&
    owner !== undefined &&
    (owner as string).toLowerCase() === listing.maker.toLowerCase();
  /** One flag for both sides of the panel — making an order, and taking one. */
  const busy = trade.busy || fill.busy;
  /**
   * Our own copy where we ship one, the token's own metadata otherwise.
   * See `soleArtworkFor` — for these collections they are the same picture and
   * ours is a third of the frames.
   */
  /* And any design we bundle ourselves, as the cards already do (Wickborn, 2026-10-09). */
  const image =
    soleArtworkFor(collection) ?? bundledArtworkFor(metadata?.image) ?? cachedArtwork(resolveMediaUrl(metadata?.image));

  /**
   * The contract answered, and its answer was nothing.
   *
   * An empty `tokenURI` is not a slow gateway: there is no document to fetch,
   * anywhere. Rendering the shimmer for it promises something that never
   * arrives. `undefined` still means the read has not landed.
   */
  const noMetadata = tokenUri !== undefined && tokenUri.trim() === "";

  /**
   * Re-read the chain when a receipt lands — never when a button is clicked.
   *
   * This used to be called synchronously in each click handler, immediately
   * after `writeContract`. That call is fire-and-forget, so the refetch ran in
   * the same tick: before the wallet prompt had even been answered, let alone
   * before a block was mined. `isApprovedForAll` therefore still read false,
   * the button still said "Approve marketplace", and the obvious response was
   * to press it again — which is exactly the double approval that showed up in
   * real use. The approval had worked the first time; the page never noticed.
   *
   * Every read that a write can change belongs in here, and two were missing.
   *
   * `ownerOf` was the quieter one: it has no poll at all, so after a purchase
   * the page kept naming the previous owner until a manual reload.
   *
   * The listing itself is not refetched here. It comes from a log scan cached
   * across the whole app, and clearing that to pick up one order would throw
   * away the entire market's history; its own 30s poll finds the new order.
   * Staleness is checked separately — `sellerApproved` and `ownerOf` are what
   * decide whether a listing is buyable, and both are refreshed here.
   */
  const afterAction = () => {
    void refetchOwner();
    void refetchApprovalState();
    void trade.refetchApproval();
    void trade.refetchCounter();
  };

  /**
   * The piece no longer exists.
   *
   * `ownerOf` reverts for a burned token — an opened Treasure Box, most often.
   * The page used to carry on as if it were merely unlisted: "Owned by —",
   * "Not listed", and an invitation to make an offer on something nobody can
   * ever sell. Only a revert counts; a node that failed to answer is not a
   * burn, and says nothing about the piece.
   */
  const gone = ownerError != null && /revert/i.test(ownerError.message);

  const collectionLabel =
    typeof collectionName === "string" && collectionName !== "" ? displayName(collectionName) : "Collection";
  /** The fallback label is ours to translate; a collection's own name never is. */
  const collectionShown = collectionLabel === "Collection" ? t("Collection") : collectionLabel;
  const avatar = avatarFor(collection);
  /**
   * The number beside the name, unless the name already carries it.
   * "Cybereator" is every Cybereator; "SoDEXTreasureBox #1227" is one already.
   */
  const showNumber = metadata?.name === undefined || !metadata.name.includes(`#${id}`);
  const usd =
    listed && sosoUsd !== undefined && listPrice > 0n ? sosoToUsd(listPrice, sosoUsd) : undefined;
  const canOffer = offersAllowed(collection) && !isOwner && !gone;
  /** A burned piece takes no offers, so its page opens on the history. */
  const offersTab = offersAllowed(collection) && !gone;
  const offerCount = tokenOffers.length;
  const historyCount = historyRows.length;
  const pieceName = metadata?.name ?? `${collectionLabel} #${id}`;

  /**
   * The order book has not answered yet, so whether this is for sale is not
   * known. The card used to say "Not for sale" and offer "Make offer" for the
   * first seconds of every visit to a listed piece, then flip to its price
   * (2026-10-24). An owner shown the sell form in that window could list a
   * piece that is already listed, and end up with two prices.
   */
  const checkingListing = loadingListing && listing === undefined && !settling && !gone;

  /** What the badge over the trade card says. Colour only for the live state. */
  const status = checkingListing
    ? { text: t("Checking…"), tone: "quiet" }
    : gone
    ? { text: t("Burned"), tone: "gone" }
    : settling
      ? { text: t(justListed ? "Listing…" : justBought ? "Settling…" : "Cancelling…"), tone: "busy" }
      : listed
        ? active
          ? { text: t("For sale"), tone: "live" }
          : { text: t("Listing stale"), tone: "warn" }
        : logsUnavailable
          ? { text: t("Listing unknown"), tone: "quiet" }
          : { text: t("Not for sale"), tone: "quiet" };

  const explorerHref = `${deployment.explorer}/token/${collectionParam}/instance/${id}`;

  return (
    <section className="page section page-compact tk">
      <div className="tk-layout">
        {/* ------------------------------------------------ left: the piece */}
        <div className="tk-col tk-col-art">
          <figure className="tk-art">
            {image !== undefined ? (
              /*
                Animated, and far lighter than the original.

                This rendered the source directly, which for Cybereator is a
                6.58 MB GIF served with `max-age=60`. Through the route it is a
                2.3 MB animated WebP, immutable for a year — the animation kept,
                because this is the one place a visitor is looking at a single
                piece on purpose. The cards take the 22 KB still instead.

                `MovingArt` rather than an `<img>` at that URL, because the first
                request for it takes ten seconds and the figure was empty for all
                of them. See the component.
              */
              <MovingArt src={image} alt={metadata?.name ?? t("Token {id}", { id })} />
            ) : noMetadata ? (
              /* Nothing is loading here and nothing ever will. See `noMetadata`. */
              <div className="token-placeholder token-bare">
                <span>{t("No artwork published")}</span>
                <small>
                  {collectionLabel !== "Collection"
                    ? t(
                        "{collection} does not publish per-token metadata, so there is no picture or traits to show — only its creator can add them. The piece itself is real and trades normally.",
                        { collection: collectionLabel },
                      )
                    : t(
                        "This collection does not publish per-token metadata, so there is no picture or traits to show — only its creator can add them. The piece itself is real and trades normally.",
                      )}
                </small>
              </div>
            ) : (
              <div className="token-placeholder skeleton" />
            )}
            {gone ? <figcaption className="tk-art-gone">{t("Burned")}</figcaption> : null}
          </figure>

          <div className="tk-side">
            {/*
              A held-back piece gets the explanation instead of the trait grid.

              Both conditions are needed and neither is enough. `isUnrevealed`
              only says the document names no design — which is also true of
              any third-party contract that publishes other traits — and
              `heldBackFor` only says this collection has a tail, which says
              nothing about the piece being looked at. Together they mean "this
              collection holds pieces back, and this is one of them".
            */}
            {isUnrevealed(metadata) && heldBackFor(collection) !== undefined ? (
              <Unrevealed collection={collection} />
            ) : (
              <TokenTraits collection={collection} metadata={metadata} />
            )}

            {/* The plain facts of the piece, which used to be a lone link. */}
            <section className="tk-details" aria-label={t("Details")}>
              <p className="eyebrow">{t("Details")}</p>
              <dl>
                <div>
                  <dt>{t("Contract")}</dt>
                  <dd>
                    <a
                      href={`${deployment.explorer}/address/${collectionParam}`}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {shortAddress(collection)}
                    </a>
                  </dd>
                </div>
                <div>
                  <dt>{t("Token ID")}</dt>
                  <dd>{id}</dd>
                </div>
                <div>
                  <dt>{t("Standard")}</dt>
                  <dd>ERC-721</dd>
                </div>
                <div>
                  <dt>{t("Chain")}</dt>
                  <dd>ValueChain</dd>
                </div>
              </dl>
              <a className="tk-explorer" href={explorerHref} target="_blank" rel="noreferrer noopener">
                {t("View on the block explorer →")}
              </a>
            </section>
          </div>
        </div>

        {/* ------------------------------------------- right: what to do with it */}
        <div className="tk-col tk-col-main">
          <header className="tk-head">
            <div className="tk-coll-row">
              <Link href={`/collection/${collectionParam}`} className="tk-coll">
                <span className="tk-coll-avatar" aria-hidden="true">
                  {avatar === undefined ? (
                    <span>{collectionShown.slice(0, 1)}</span>
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element -- a 24px thumbnail */
                    <img src={avatar} alt="" width={48} height={48} decoding="async" />
                  )}
                </span>
                <span className="tk-coll-name">{collectionShown}</span>
                <VerifiedMark collection={collection} size={15} />
              </Link>
              <div className="tk-tools">
                <ShareLink title={metadata?.name} />
              </div>
            </div>

            <h1 className="tk-title">
              {/*
                `wordmarkSaying`, because this is the PIECE's name rather than
                the collection's — Cybereator ships one design, so all thousand
                read "Cybereator", but a collection with two would not. The
                fallback below composes "<collection> #<id>", which no mark
                spells, so it is refused there without needing to be excluded.

                Inside the heading rather than replacing it: the mark carries
                `role="img"` and its own label, so the h1's accessible name is
                still the piece's name, and the drawing takes the heading's
                font-size for its `em` sizing.
              */}
              {titleMark !== undefined && metadata?.name !== undefined ? (
                <Wordmark mark={titleMark} name={metadata.name} />
              ) : (
                <span className="tk-title-text">
                  {metadata?.name ?? (isLoading ? t("Loading…") : collectionShown)}
                </span>
              )}
              {showNumber ? <span className="tk-num">#{id}</span> : null}
            </h1>

            <div className="tk-meta">
              <span className="tk-owner">
                {gone ? (
                  t("No owner")
                ) : (
                  <>
                    {t("Owned by")}{" "}
                    <b>
                      {owner === undefined ? (
                        "…"
                      ) : isOwner ? (
                        t("you")
                      ) : (
                        <AddressLink address={owner as string} chars={4} />
                      )}
                    </b>
                  </>
                )}
              </span>
              {tierOf(metadata) !== undefined ? (
                <span className={`chip chip-${tierClass(tierOf(metadata))}`}>{t(tierOf(metadata)!)}</span>
              ) : null}
              {trait(metadata, "Edition") !== undefined ? (
                <span className="chip">{trait(metadata, "Edition")}</span>
              ) : null}
              {isOwner ? <span className="chip chip-up">{t("You own this")}</span> : null}
              {!gone && nextDraw.counts(collection, tokenId) ? <DrawBadge variant="chip" /> : null}
            </div>
          </header>

          {/* --- the trading card --------------------------------------- */}
          <div className="tk-trade">
            <div className="tk-trade-top">
              <span className={`tk-status is-${status.tone}`}>{status.text}</span>
              {listed && !gone ? <span className="tk-trade-label">{t("Price")}</span> : null}
            </div>

            {/*
              Outside the `listed` branch on purpose.

              It used to sit inside, so the moment the order book caught up and
              the listing went away, the explanation for why nothing was bought
              went with it — the panel simply became "Not listed for sale" and
              the person was left with no account of what had just happened.
              The news outlives the thing it is about.
            */}
            <FillBlocked blocked={fill.blocked}>
              {moved !== undefined ? (
                <p>
                  {withSlot(
                    t(
                      moved.direction === "cheaper"
                        ? "It is listed again at {price} — less than the price you clicked. Check it before buying."
                        : "It is listed again at {price} — more than the price you clicked. Check it before buying.",
                    ),
                    "{price}",
                    <strong>{formatSoso(moved.nowWei)} SOSO</strong>,
                  )}
                </p>
              ) : listing === undefined ? (
                <p>{t("Nothing is listed for this piece at the moment.")}</p>
              ) : null}
            </FillBlocked>

            {gone ? (
              <p className="tk-gone">
                {t("This piece was burned, so it no longer exists. It can’t be bought, sold or offered on. Its history is below.")}
              </p>
            ) : listed ? (
              <>
                <div className="tk-price">
                  <Soso size={20} unit="">{formatSoso(listPrice)}</Soso>
                  {usd === undefined ? null : <span className="tk-usd">&asymp; {formatUsd(usd)}</span>}
                </div>

                {justBought ? (
                  <p className="token-note">
                    {t(
                      "This piece is yours. The listing above is the one you just bought and disappears within a minute, once the order book has read the block it settled in.",
                    )}
                  </p>
                ) : !active ? (
                  <p className="token-warn">
                    {t(isOwner
                      ? "You hold this piece, and the listing showing here was made by whoever held it before you. It can no longer be filled, and it stops showing once it expires or its maker cancels it."
                      : "This listing is stale — the owner moved the token or withdrew the marketplace’s approval. Buying it would fail, so the button is disabled.")}
                  </p>
                ) : null}

                <div className="tk-actions">
                  {isMaker ? (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => {
                        setLastAction("cancel");
                        if (listing !== undefined) trade.cancelOrder(listing);
                      }}
                    >
                      {trade.busy ? t("Cancelling…") : t("Cancel listing")}
                    </button>
                  ) : isOwner ? null : address === undefined ? (
                    <ConnectButton className="btn btn-primary">{t("Connect wallet to buy")}</ConnectButton>
                  ) : (
                    <button
                      className="btn btn-primary"
                      disabled={busy || !active || blockedNow}
                      onClick={() => {
                        setLastAction("buy");
                        if (listing !== undefined) {
                          setTried({ hash: listing.hash, priceWei: listing.priceWei });
                          fill.buy(listing);
                        }
                      }}
                    >
                      {t(
                        blockedNow
                          ? "No longer available"
                          : fill.checking
                            ? "Checking it is still for sale…"
                            : fill.signing
                              ? "Confirm in wallet…"
                              : fill.confirming
                                ? "Buying…"
                                : "Buy now",
                      )}
                    </button>
                  )}
                  {canOffer ? (
                    address === undefined ? null : (
                      <button type="button" className="btn" onClick={() => setOffering(true)}>
                        {t("Make offer")}
                      </button>
                    )
                  ) : null}
                </div>
              </>
            ) : checkingListing ? (
              <div className="tk-checking" role="status" aria-label={t("Checking whether this is for sale")}>
                <span className="skeleton tk-checking-price" />
                <span className="skeleton tk-checking-btn" />
              </div>
            ) : settling ? (
              <p className="token-note">
                {t(justListed
                  ? "Your listing is on chain. It takes up to a minute to appear in the market, because the book is rebuilt from confirmed blocks. Do not list it again — you would end up with two live listings at different prices."
                  : "Your cancellation is on chain and the listing will stop showing shortly.")}
              </p>
            ) : isOwner ? (
              <div className="tk-sell">
                <p className="tk-sell-title">{t("Sell this piece")}</p>

                <div className="field">
                  <label htmlFor="price">{t("Price in SOSO")}</label>
                  <input
                    id="price"
                    className="input"
                    inputMode="decimal"
                    placeholder="0.05"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </div>

                {preview.price > 0n ? (
                  <dl className="token-split">
                    <div>
                      <dt>{t("You receive")}</dt>
                      <dd className="mono">{formatSoso(preview.proceeds)}</dd>
                    </div>
                    <div>
                      <dt>{t("Marketplace")}</dt>
                      <dd className="mono">{formatSoso(preview.fee)}</dd>
                    </div>
                  </dl>
                ) : null}

                {/**
                 * Listing is two transactions the first time, and saying so up
                 * front is the whole point. Someone who is told "one
                 * transaction" and then asked for a second one reasonably
                 * assumes the first failed — which is how a double approval
                 * happens.
                 */}
                {trade.needsApproval || lastAction === "approve" ? (
                  <Steps
                    label={t("Listing: step {step} of 2", { step: trade.needsApproval ? 1 : 2 })}
                    steps={[
                      { label: t("Approve once"), state: trade.needsApproval ? "now" : "done" },
                      { label: t("List it"), state: trade.needsApproval ? "next" : "now" },
                    ]}
                  />
                ) : null}

                {trade.needsApproval ? (
                  <>
                    <p className="token-note">
                      {t(
                        "The marketplace needs permission to move this token when it sells. Your token stays in your wallet either way — this is one transaction, once per collection.",
                      )}
                    </p>
                    <button
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => {
                        setLastAction("approve");
                        trade.approve();
                      }}
                    >
                      {trade.busy ? t("Approving…") : t("Approve marketplace")}
                    </button>
                  </>
                ) : (
                  <button
                    className="btn btn-primary"
                    disabled={busy || preview.price <= 0n}
                    onClick={() => {
                      setLastAction("list");
                      trade.list(tokenId, price);
                    }}
                  >
                    {t(trade.signing ? "Confirm in wallet…" : trade.confirming ? "Listing…" : "List for sale")}
                  </button>
                )}
              </div>
            ) : logsUnavailable ? (
              /* A seller told "not listed" over a live listing relists at a
                 different price. Both orders are valid, both fillable, and a
                 buyer takes the cheaper one — so the seller loses the spread on
                 a piece they believed was unlisted. */
              <p className="token-note">
                {t(
                  "Whether this is listed could not be read — the node would not serve event logs. Do not list it again until this loads; you could end up with two live listings at different prices.",
                )}
              </p>
            ) : (
              <>
                <p className="tk-unlisted">
                  {t(
                    canOffer
                      ? "The owner hasn’t set a price. Make an offer and they can accept it."
                      : "The owner hasn’t set a price.",
                  )}
                </p>
                {canOffer ? (
                  <div className="tk-actions">
                    {address === undefined ? (
                      <ConnectButton className="btn btn-primary">{t("Connect wallet to offer")}</ConnectButton>
                    ) : (
                      <button type="button" className="btn btn-primary" onClick={() => setOffering(true)}>
                        {t("Make offer")}
                      </button>
                    )}
                  </div>
                ) : null}
              </>
            )}

            <TxResult
              hash={fill.hash ?? trade.hash}
              confirming={busy && (fill.confirming || trade.confirming)}
              success={fill.isSuccess || trade.isSuccess}
              error={fill.error ?? trade.error}
              /* What happened, from the button that caused it — never from the
                 panel's state. See `lastAction`. */
              successLabel={
                lastAction === "approve"
                  ? "Approved — now set a price and list it"
                  : lastAction === "list"
                    ? "Listed"
                    : lastAction === "cancel"
                      ? "Listing cancelled"
                      : lastAction === "buy"
                        ? "Bought"
                        : "Done"
              }
            />

            {/*
              Best offer, last sale, floor and rarity, as the card's footer.

              Every one of them is composed from a hook this page already
              mounts, so the strip is arithmetic rather than a second read. See
              `TokenStats`.
            */}
            {gone ? null : <TokenStats collection={collection} tokenId={tokenId} metadata={metadata} />}
          </div>

          {/* --- offers and history, one at a time ----------------------- */}
          <div className="tk-tabs">
            <div className="tk-tablist" role="tablist" aria-label={t("Offers and activity")}>
              {offersTab ? (
                <button
                  type="button"
                  role="tab"
                  id="tk-tab-offers"
                  aria-selected={tab === "offers"}
                  aria-controls="tk-panel-offers"
                  className="tk-tab"
                  onClick={() => setTab("offers")}
                >
                  {t("Offers")}{offerCount > 0 ? <span className="tk-tab-n">{offerCount}</span> : null}
                </button>
              ) : null}
              <button
                type="button"
                role="tab"
                id="tk-tab-activity"
                aria-selected={tab === "activity" || !offersTab}
                aria-controls="tk-panel-activity"
                className="tk-tab"
                onClick={() => setTab("activity")}
              >
                {t("Activity")}{historyCount > 0 ? <span className="tk-tab-n">{historyCount}</span> : null}
              </button>
            </div>

            {offersTab ? (
              <div
                role="tabpanel"
                id="tk-panel-offers"
                aria-labelledby="tk-tab-offers"
                className="tk-panel"
                hidden={tab !== "offers"}
              >
                <Offers
                  collection={collection}
                  tokenId={tokenId}
                  isOwner={isOwner}
                  onChange={afterAction}
                  showForm={false}
                />
              </div>
            ) : null}

            <div
              role="tabpanel"
              id="tk-panel-activity"
              aria-labelledby="tk-tab-activity"
              className="tk-panel"
              hidden={tab !== "activity" && offersTab}
            >
              {/* What this token has actually done — the only thing on the
                  page that is not somebody's asking price. */}
              <Activity collection={collection} tokenId={tokenId} markBurned />
            </div>
          </div>
        </div>
      </div>

      {offering ? (
        <OfferDialog
          collection={collection}
          tokenId={tokenId}
          name={pieceName}
          onClose={() => setOffering(false)}
        />
      ) : null}
    </section>
  );
}

/**
 * A translated sentence with one piece of markup in it: the text is split at
 * `slot` and `node` goes where the placeholder was, so the sentence stays one
 * key in the dictionary and the emphasis survives in either language.
 */
function withSlot(text: string, slot: string, node: ReactNode): ReactNode {
  const at = text.indexOf(slot);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      {node}
      {text.slice(at + slot.length)}
    </>
  );
}
