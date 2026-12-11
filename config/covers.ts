import { CYBEREATOR_ORIGIN_HOST, CYBEREATOR_UNOPENED_GIF, CYBEREATOR_UNOPENED_GIF_ORIGIN, cybereatorCdn, cybereatorThumb } from "@/lib/cybereator";

/**
 * The pictures a collection is known by, named rather than discovered.
 *
 * ── EDIT THIS FILE TO CHANGE A COLLECTION'S THUMBNAILS ───────────────────
 *
 * Keys are collection addresses, lower-cased. Each value is up to four image
 * paths under `public/covers/`, which is what a cover strip shows.
 *
 * Local, not gateway URLs. These used to point at `gateway.pinata.cloud` and
 * `ipfs.filebase.io`, which put a third party in front of the first paint:
 * measured on the home page, seven gateway fetches through `/api/still` for
 * pictures that never change. `metadata/scripts/localise-covers.mjs` fetches
 * and resizes them to 512px WebP — 31.6MB of gateway sources became 1MB
 * committed. Re-run it after adding an entry that points at a gateway.
 *
 * -------------------------------------------------------------------------
 *
 * These used to be worked out: walk four tokens of every collection, read
 * `tokenByIndex`, `ownerOf` and `tokenURI` for each, fetch a metadata document
 * each, and collect the distinct images. Correct, and far too slow to put a
 * picture on screen — the collections rail rendered grey circles with initials
 * in them (`CY`, `HY`, `OC`) for as long as that took, on the first thing a
 * visitor sees.
 *
 * A collection's cover does not change from minute to minute, so nothing about
 * it needs to be derived at page load. Named here, the rail draws artwork on
 * the first paint with no chain read at all.
 *
 * A collection that is NOT listed here still works exactly as before: its cover
 * is assembled from its minted tokens once those reads land. This is a fast
 * path, not a gate — nothing disappears for want of an entry.
 */

/** Lower-cased address -> up to four image URLs. */
export const COLLECTION_COVERS: Record<string, string[]> = {
  /*
    Cybereator, revealed (10 November 2026): four revealed pieces from the
    team's gallery thumbnails, at 512px under new names (a cover's path is
    cached for 30 days, see The Trenches below). The first is
    the avatar: No. 2757 on Cybereator's own yellow, then No. 2984, No. 2517
    and No. 1054. (Not "Gold" and "Rare": Gold is an art class, and the
    rarity people see is worked out from race and parts, lib/cybereatorRarity.ts.)

    Until the reveal this was `/boxes/cybereator.webp`, the sealed animation
    every token shared. Sealed pieces still show that file on their own cards
    (BUNDLED_ARTWORK, by its CID); the collection is the revealed pieces now.
  */
  "0xcd30d4bcaa99e556b70a2c4bdfc4050d26e48d30": [
    "/covers/cd30d4bc-revealed-2757.webp",
    "/covers/cd30d4bc-revealed-2984.webp",
    "/covers/cd30d4bc-revealed-2517.webp",
    "/covers/cd30d4bc-revealed-1054.webp",
  ],

  // ValueMint KOLs — the first four portraits, from the /kols roster mirror
  // (metadata/scripts/localise-kols.mjs), which is already local and 640px.
  // The collection's avatar is NOT the first of these: see COLLECTION_AVATARS.
  "0x8a22d660611d0dc2051ab515da950dd9fcafbbbd": [
    "/kols/roster/01.webp",
    "/kols/roster/02.webp",
    "/kols/roster/03.webp",
    "/kols/roster/04.webp",
  ],

  // TestCybereator — the same artwork, from the same file.
  "0x412d8af16b7ff3fe75e1cd380bd86ef33dd8ad0f": [
    "/boxes/cybereator.webp",
  ],

  /*
    SoDEX Treasure Box, the real contract.

    Same four pictures as the test one below, because it is the same artwork —
    and it needs them for the same reason, which is that its `baseURI` points
    at a host that answers 501. Checked directly: `tokenURI(1)` resolves to
    .../api/v1/nft/token/sobox/1 and that URL returns 501, so nothing here can
    discover a picture from the chain. Without this entry its cards are blank.
  */
  "0x371c4f7f68be3e558b89cc1f0fb113851c76e750": [
    "/boxes/sobox/common-v3.webp",
    "/boxes/sobox/uncommon-v3.webp",
    "/boxes/sobox/rare-v3.webp",
    "/boxes/sobox/superrare-v3.webp",
  ],

  // SoDEX Treasure Box — four tiers, four pictures, 5,000-odd tokens.
  "0x761c3dd0f7a9282e9c5d108394ec7f3ab524a213": [
    "/boxes/sobox/common-v3.webp",
    "/boxes/sobox/uncommon-v3.webp",
    "/boxes/sobox/rare-v3.webp",
    "/boxes/sobox/superrare-v3.webp",
  ],

  // ValueChain Genesis — the graffiti helmets (2026-10-28), Legendary first so
  // the avatar, which is the first of these, is the gold one.
  "0x5fadc59297e86acea20bff519aea0f9651cdc90b": [
    "/covers/5fadc592-v2-1.webp",
    "/covers/5fadc592-v2-2.webp",
    "/covers/5fadc592-v2-3.webp",
    "/covers/5fadc592-v2-4.webp",
  ],

  // The Trenches — one picture per depth.
  /*
    The Trenches — the first four depths, Halo to Verdant.

    These have to be changed by hand whenever the collection is re-cut, and
    that is exactly what went wrong: the tiers were re-cut in `tiers.ts` and
    this list still held the four retired CIDs, so the collection card carried
    the old artwork while every token page carried the new. A cover is named
    here precisely so it needs no chain read — the cost of that is this file
    not knowing when the collection underneath it changes.

    Named after the depth, and a re-cut must use NEW filenames. The image
    optimiser caches by path for 30 days (`minimumCacheTTL` in
    next.config.ts), so new pictures under the old `aab0dc8f-1..4.webp` names
    kept serving the retired art from every cache that had seen them
    (2026-09-25).
  */
  "0xaab0dc8f2835ed903b35d2f52ff17c4bc92bec19": [
    // Re-cut 2026-10-24: the cards, under new names (see above).
    "/covers/aab0dc8f-v2-halo.webp",
    "/covers/aab0dc8f-v2-hellion.webp",
    "/covers/aab0dc8f-v2-lunaris.webp",
    "/covers/aab0dc8f-v2-verdant.webp",
  ],

  // Hypno Plush
  "0x01c28095bfffc9973da4c4e8a34e9d5b6649c988": [
    "/covers/01c28095-1.webp",
    "/covers/01c28095-2.webp",
    "/covers/01c28095-3.webp",
    "/covers/01c28095-4.webp",
  ],

  // Orange Companions
  "0xfe7b74f5dbaeea6a0ef0385f572d60083fefe0c0": [
    "/covers/fe7b74f5-1.webp",
    "/covers/fe7b74f5-2.webp",
    "/covers/fe7b74f5-3.webp",
    "/covers/fe7b74f5-4.webp",
  ],

  // SoDex Larpers — one design across the edition.
  "0x0273df41b56e3480886fe8f0451349bec0f8edf6": [
    "/covers/0273df41-1.webp",
  ],

  // The Oracle
  "0xc486e7aa1c971a61c2a9c6b8ccf671acb0ffd064": [
    "/covers/c486e7aa-1.webp",
  ],

  /*
    Wickborn (2026-10-09) — small looping GIFs of the five animations (256px,
    0.16-0.57 MB), squared with their own off-white ground so nobody loses a
    head. Local and plain, so the card plays them with no /api/still work, and
    under /art/wickborn, which is cached for a year (next.config.ts).

    Animated WebP since 2026-12-09: the same 72 frames at the same timing,
    quality 80, and 10-32% smaller. Cover 3 stays a GIF because its WebP came
    out larger than the GIF.
  */
  "0x5dbd25366a60bbd07960535760cf6eef36128404": [
    "/art/wickborn/cover-1.webp",
    "/art/wickborn/cover-2.webp",
    "/art/wickborn/cover-3.gif",
    "/art/wickborn/cover-4.webp",
    "/art/wickborn/cover-5.webp",
  ],
};

/**
 * A collection's avatar, where it is not simply its first cover.
 *
 * The avatar is normally `covers[0]`. A collection whose cards should show its
 * pieces but whose profile picture is purpose-made art names that art here.
 */
export const COLLECTION_AVATARS: Record<string, string> = {
  // ValueMint KOLs — the "KOL" group art supplied by the owner, 2026-09-26: the
  // three figures standing in the letters, as on /kols. Cropped to the centre
  // 1000px of the 1254px PNG (wide white margins made the figures tiny at
  // avatar size), 512px WebP. Its cards keep the portraits above.
  "0x8a22d660611d0dc2051ab515da950dd9fcafbbbd": "/covers/valuemint-kols.webp",
};

/** The collection's avatar: its named one, else its first cover. */
export function avatarFor(address: string): string | undefined {
  return COLLECTION_AVATARS[address.toLowerCase()] ?? coverFor(address)?.[0];
}

/** The named cover for a collection, or nothing if it has not been given one. */
export function coverFor(address: string): string[] | undefined {
  const named = COLLECTION_COVERS[address.toLowerCase()];
  return named !== undefined && named.length > 0 ? named : undefined;
}

/**
 * Collections where every token is the same picture, and we ship that picture.
 *
 * ── WHY THIS EXISTS ──────────────────────────────────────────────────────
 *
 * Cybereator's artwork is one animated file shared by all of its tokens, and
 * serving it has been a running fight. The original is a 6.58 MB GIF on a
 * public IPFS gateway, so `/api/still` re-encodes it — 22 KB for a still,
 * 799 KB and 124 frames for the animation. That works, and it still asks a
 * grid to run 124-frame animations fetched through a proxy from a gateway we
 * do not control.
 *
 * The hero deck already solved this for itself: a 331 KB, 33-frame animated
 * WebP in `public/boxes/`, bundled and served from our own origin, which is
 * the version that has never once failed to play. Pointing the two Cybereator
 * collections at that same file makes their cards use it too — 2.4x smaller,
 * a third of the frames to decode, no gateway, no transform, no swap from a
 * still because there is nothing to swap from.
 *
 * It is only correct for a collection whose tokens genuinely all share one
 * image. Listing a collection here whose pieces differ would show every holder
 * the same picture, so the rule is narrow on purpose and the two entries below
 * are the only ones that qualify.
 */
const SOLE_ARTWORK: Record<string, string> = {
  /*
    Cybereator itself was here until its reveal (10 November 2026), when each
    holder's piece gets its own artwork. Listed here, every revealed piece
    would have gone on showing the sealed picture. It moved to BUNDLED_ARTWORK,
    keyed by the sealed picture's CID: sealed pieces keep our fast copy, and a
    revealed piece names a different image and shows its own.
  */

  /** TestCybereator — the same artwork, from the same source file. */
  "0x412d8af16b7ff3fe75e1cd380bd86ef33dd8ad0f": "/boxes/cybereator.webp",
};

/**
 * The one picture every token in this collection uses, if we ship it.
 *
 * `undefined` for everything else, so a caller falls straight through to the
 * token's own metadata exactly as before.
 */
export function soleArtworkFor(address: string | undefined): string | undefined {
  if (address === undefined) return undefined;
  return SOLE_ARTWORK[address.toLowerCase()];
}

/**
 * Artwork we ship ourselves, by the IPFS CID a token's metadata names.
 *
 * SoDEX Treasure Box has 71,000-odd boxes and four pictures — one per level —
 * each a ~1.4 MB PNG on a public gateway. Its cards went through `/api/still`,
 * and a still the CDN has not got costs a gateway fetch and a resize: measured
 * 2026-09-30, 4.2-5.7 s per picture, and every deploy empties that cache, so
 * the first visitor after each push waited that long for every box on the
 * market. These are the same four pictures, re-encoded from SoDEX's originals
 * to 512px WebP (19-31 KB) and served with the site, so a box costs nothing
 * but its metadata.
 *
 * Keyed by CID rather than collection, so it only ever replaces the exact
 * picture the token names — a fifth level, or a changed image, falls through
 * to the token's own artwork untouched.
 */
const BUNDLED_ARTWORK: Record<string, string> = {
  /**
   * Cybereator, sealed — every token's picture until its holder reveals it
   * (from 10 November 2026). The 6.58 MB GIF on IPFS, replaced by our 331 KB
   * animated WebP of the same artwork. A revealed piece names another CID and
   * falls through to its own artwork.
   */
  bafybeiexxwgg46ucafzx4fpesmobil45cwrspb34pefegnpzz5qux762p4: "/boxes/cybereator.webp",

  /*
    Treasure Box. SoDEX upgraded the artwork on 2026-12-11 (sodex.com/blind-box)
    while the tokens still name the old CIDs, so the -v3 files are the new
    boxes from that page, trimmed and fitted into the same 300px square on a 512px transparent canvas,
    so each box sits centred at a similar size inside a card (owner,
    2026-12-11: the first cut filled the card and Common ran under its tag).
  */
  /** Treasure Box, Common — sobox/0. */
  bafybeibltyk5zokqdookfnccsfcoebl3qzp4gkx45bhtgrllm2t23kp67u: "/boxes/sobox/common-v3.webp",
  /** Uncommon — sobox/1. */
  bafybeif3cbqz2l5amcqk7yw4irrw2sjx6pwioxpcgu2cnjsaadadocvefa: "/boxes/sobox/uncommon-v3.webp",
  /** Rare — sobox/2. */
  bafybeih7427beihagqyxfnxwugn6p7gyxiekstpaps4qcsjaeumbuosc2u: "/boxes/sobox/rare-v3.webp",
  /** SuperRare — sobox/3. */
  bafybeihqcahgiep6s2ech2imswhn2azwylilhq2cvuvuzquyhs5xccrvmu: "/boxes/sobox/superrare-v3.webp",

  /*
    Wickborn (2026-10-09) — the five minted animations, from our own CDN.
    Shown moving from the first frame rather than as a still that later turns
    into an animation built by /api/still: the owner wanted these always
    moving, and served once and cached for a year (next.config.ts).

    Lossless animated WebP since 2026-12-09, converted from the minted GIFs
    (which were served here byte for byte until then): every pixel of every
    frame checked identical, the same 72 frames, timing and loop, and 13-16%
    smaller, 12.2 MB to 10.5 MB for the five. The GIFs still sit beside them in
    /art/wickborn, unused.

    MP4 would be ~87% smaller (The Dealer: 1.1 MB to 0.16 MB), but a video is
    not an <img>, and six components draw these through one.
  */
  QmXFQmpCF9UwhVx3QxP1E5xBD2Np3ktJEQfTwLvWm4GUh7: "/art/wickborn/the-dealer.webp",
  QmTkyK6WUPSZUL2ejqFoKMzdAP93mqp2pybUXKJztMwAZM: "/art/wickborn/margin-call.webp",
  QmQ4NbyjgsjPCU8fZeYiYLxws3rcj1tW9Hs55Qb44gXQZK: "/art/wickborn/jade-ledger.webp",
  QmRDuLqGZUobVkNV2GBW1G7wWdYdVSAmsfvrqK74ikoMJE: "/art/wickborn/golden-cross.webp",
  QmUFdDAYnxA9fE9G7B4hyPzEyY7VRHJrbhrREqnZaceCiM: "/art/wickborn/ghost-liquidity.webp",

  /*
    ValueChain Genesis (2026-10-28) — the four tier pictures every design now
    points at (metadata/out/genesis-graffiti-art.json), 1024px WebP from the
    same 2048px masters. Keyed by the new CIDs, so they take effect only once
    the collection's baseURI moves to the graffiti manifest.
  */
  QmVUT5x5seeiqaPQkK3Lry5x6ZcaAGne6yvD1eCEy85NLH: "/art/genesis/legendary.webp",
  QmbWK5oMLerWU6NXHe8gY2xr1GnogsXzBXAMYaYx9Ldpwa: "/art/genesis/epic.webp",
  QmdTQJHftjq9mfUsEnGETQCVDogzn5j2sEo2C9VQVc7Gz2: "/art/genesis/rare.webp",
  QmWcFGdTP1aNLTjrM2BwN92FH4ujcyMFpx13sxcT5nwvAm: "/art/genesis/common.webp",
};

/**
 * The same four pictures, by the metadata URI a box's `tokenURI` returns.
 *
 * A Treasure Box's `tokenURI` is its level's document — every Common box
 * answers `…/sobox/0` — so the URI alone says which picture it is. Matching it
 * here puts the box on the card as soon as the chain has answered, without
 * waiting ~1.5 s for SoDEX's host to serve a document that only repeats it.
 */
const BUNDLED_BY_URI: Record<string, string> = {
  "https://mainnet-gw.sodex.dev/api/v1/nft/token/sobox/0": "/boxes/sobox/common-v3.webp",
  "https://mainnet-gw.sodex.dev/api/v1/nft/token/sobox/1": "/boxes/sobox/uncommon-v3.webp",
  "https://mainnet-gw.sodex.dev/api/v1/nft/token/sobox/2": "/boxes/sobox/rare-v3.webp",
  "https://mainnet-gw.sodex.dev/api/v1/nft/token/sobox/3": "/boxes/sobox/superrare-v3.webp",
};

/**
 * The same pictures by full image URL, for artwork that is not on IPFS.
 *
 * Cybereator's sealed GIF moved to its team's own storage with the switch to
 * cybereator.com metadata (2026-11-10): the same file, a new address. Without
 * this every sealed piece would have loaded the 6.6 MB original.
 */
const BUNDLED_BY_IMAGE: Record<string, string> = {
  [CYBEREATOR_UNOPENED_GIF]: "/boxes/cybereator.webp",
  [CYBEREATOR_UNOPENED_GIF_ORIGIN]: "/boxes/cybereator.webp",
};

/**
 * Our own copy of this exact picture, if we ship one.
 *
 * Accepts the image however the metadata or a gateway spelled it —
 * `ipfs://<cid>` or `https://<gateway>/ipfs/<cid>` — and matches the bare CID
 * only, never a path inside it. Before the document has arrived, the token's
 * metadata URI can answer on its own (`BUNDLED_BY_URI`).
 */
export function bundledArtworkFor(image: string | undefined, uri?: string): string | undefined {
  if (image !== undefined) {
    const exact = BUNDLED_BY_IMAGE[image.trim()];
    if (exact !== undefined) return exact;
    const cid =
      /^ipfs:\/\/(?:ipfs\/)?([a-z0-9]+)\/?$/i.exec(image)?.[1] ??
      /\/ipfs\/([a-z0-9]+)\/?(?:[?#].*)?$/i.exec(image)?.[1];
    return cid === undefined ? undefined : BUNDLED_ARTWORK[cid];
  }
  return uri === undefined ? undefined : BUNDLED_BY_URI[uri.trim()];
}

/**
 * The smaller picture a list should show, where the artist publishes one.
 *
 * A revealed Cybereator is a 2048×2048 PNG; its team publishes a 512×512 WebP
 * of each and asked that cards, grids and lists use it. The token page keeps
 * the full picture.
 */
export function thumbnailFor(image: string | undefined): string | undefined {
  return cybereatorThumb(image);
}

/**
 * An artist's image address, from the fastest place that serves those exact bytes.
 *
 * Cybereator's art sits on one storage bucket in Tokyo, measured at 2-10 s per
 * image from Africa, and its metadata still names that bucket. Its team put a
 * Cloudflare CDN in front of it (2026-11-10), serving every path unchanged, so
 * those addresses are rewritten to the CDN. Our own cache (`/api/img`) did
 * this job before the CDN existed; it is no longer used for them.
 * Any other address is returned unchanged.
 */
export function cachedArtwork(image: string | undefined): string | undefined {
  if (image === undefined) return undefined;
  try {
    if (new URL(image).hostname !== CYBEREATOR_ORIGIN_HOST) return image;
  } catch {
    return image;
  }
  return cybereatorCdn(image);
}
