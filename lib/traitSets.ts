import "server-only";
import { unstable_cache } from "next/cache";
import { createPublicClient, fallback, http, keccak256, numberToHex, parseAbi, toBytes, type Address } from "viem";
import { RPC_HTTP, valuechain } from "@/config/chain";
import { criteriaTree, type CriteriaTree } from "@/lib/criteria";
import { isFilterable } from "@/lib/traitRoles";
import { tokenDocument, tokenIdsOf } from "@/lib/tokenDocument";
import { isTransientRpcError, withRpcRetry } from "@/lib/rpcRetry";
import { CYBEREATOR } from "@/lib/cybereator";
import { readOpenings } from "@/lib/cybereatorOpenings";
import { agreedOpenings, cybereatorGroups, galleryLevel, parseGallery, type GalleryPiece } from "@/lib/cybereatorSets";

/**
 * The token sets trait offers are made over: for one collection, every piece
 * with each trait value, and the Merkle tree of each set.
 *
 * **What a set may contain decides what a buyer can end up holding.** A trait
 * offer's root is fixed when it is made, and Seaport lets exactly the tokens in
 * the tree be sold into it — a buyer bidding on "Level: Uncommon" must never be
 * sold a Common. So a token is in a set only when its document was composed and
 * carries exactly that trait value. A token whose document could not be read is
 * left OUT: an offer may cover fewer pieces than it could have, never a piece
 * it should not.
 *
 * **Two sources, both deterministic** — the same set must come out every time,
 * or nobody viewing an offer could recognise its root:
 *
 * - Collections whose metadata this site composes (`tokenIdsOf`): every
 *   collection created here, The Trenches, the KOLs, Trade Buddies. Traits are
 *   computed from a pinned manifest or from config.
 * - Collections whose trait is stored ON CHAIN (`LEVEL_SOURCES`): SoDEX's
 *   Treasure Box keeps each box's Level in the contract, written once at mint
 *   and never changed. Read from the chain, not from SoDEX's metadata host,
 *   which answers 501 and on 2026-09-25 had every Level empty.
 *
 * - Cybereator (`cybereatorSetsOf`): the chain says which pieces are opened
 *   and in what order, cybereator.com's gallery says what each opened piece
 *   is. A revealed piece is final by the team's own rule, and a sealed one is
 *   never in a set (lib/cybereatorSets.ts).
 *
 * Anything else gets no trait offers: a set built from a host that can change
 * its answer is a guess.
 */

export interface TraitSet {
  traitType: string;
  value: string;
  tree: CriteriaTree;
  /** On a growing collection, the highest token id the set covers (see `saltWithBound`). */
  bound?: bigint;
}

export interface TraitSets {
  sets: TraitSet[];
  /** On a growing collection, the bound the current sets were built at. */
  bound?: bigint;
}

const client = createPublicClient({
  chain: valuechain,
  transport: fallback(
    RPC_HTTP.map((url) => http(url, { timeout: 10_000 })),
    { rank: false },
  ),
});

const ABI = parseAbi([
  "function baseURI() view returns (string)",
  "function tokenURI(uint256) view returns (string)",
]);

/** `https://www.valuemint.store/api/metadata/<key>/…` → key. */
const OURS = /^https:\/\/(?:www\.)?valuemint\.store\/api\/metadata\/([^/?#]+)\/?/;

/**
 * Which of this site's metadata sources a contract points at, or undefined.
 *
 * `baseURI()` first — the factory's collections and The Trenches have it —
 * then `tokenURI(1)` for older contracts that do not (ValueChain Genesis).
 */
export async function metadataKeyOf(collection: Address): Promise<string | undefined> {
  /*
    A revert is an answer (no such function, nothing minted) and means "not one
    of ours". A node failure is not: it used to be swallowed the same way, and
    the collection was then cached as having no traits for ten minutes (and
    five more at the CDN), so its trait offers quietly vanished during an RPC
    hiccup. Now it is retried, and if it keeps failing the route answers 503,
    which nothing caches.
  */
  const read = async (fn: "baseURI" | "tokenURI") => {
    try {
      return await withRpcRetry(
        async () =>
          (await client.readContract({
            address: collection,
            abi: ABI,
            functionName: fn,
            args: fn === "tokenURI" ? [1n] : [],
          } as never)) as string,
      );
    } catch (err) {
      if (isTransientRpcError(err)) throw err;
      return undefined;
    }
  };
  for (const fn of ["baseURI", "tokenURI"] as const) {
    const uri = await read(fn);
    const key = uri === undefined ? undefined : OURS.exec(uri)?.[1];
    if (key !== undefined) return key;
  }
  return undefined;
}

const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; sets: TraitSet[] | undefined }>();

/**
 * Every trait set for a collection, or undefined where trait offers are not
 * supported.
 *
 * `bound` asks for a growing collection's sets as they were at that token id —
 * how an offer made earlier is recognised after more pieces were minted. It is
 * ignored for collections that do not grow, and a bound past what has been
 * minted gets nothing: an unminted id reads as level 0, and a set that counted
 * it as Common would be a claim about a box that does not exist yet.
 */
export async function traitSetsOf(collection: Address, bound?: bigint): Promise<TraitSets | undefined> {
  if (collection.toLowerCase() === CYBEREATOR) return cybereatorSetsOf(bound);
  const source = LEVEL_SOURCES[collection.toLowerCase()];
  if (source !== undefined) return levelSetsOf(collection, source, bound);

  const k = collection.toLowerCase();
  const hit = cache.get(k);
  if (hit !== undefined && Date.now() - hit.at < TTL_MS) return hit.sets === undefined ? undefined : { sets: hit.sets };

  const sets = await build(collection);
  cache.set(k, { at: Date.now(), sets });
  return sets === undefined ? undefined : { sets };
}

// ------------------------------------------------------------ on-chain levels

interface LevelSource {
  traitType: string;
  /** Index = the level the contract stores; value = the metadata's own spelling. */
  values: readonly string[];
}

/**
 * SoDEX Treasure Box: `enum BoxLevel { Common, Uncommon, Rare, SuperRare }`,
 * two bits per box in `packedBoxLevels(id >> 7)`. `_setLevel` is called only
 * from `_mintBoxes` and `_executeMerge`, each time on a freshly minted id, so a
 * box's level never changes; merging burns the inputs and mints a new box.
 * The spellings match SoDEX's metadata ("SuperRare", one word), so an offer
 * reads the same as the trait filter beside it.
 *
 * The contract is upgradeable by SoDEX. An upgrade that rewrote levels would
 * change the rebuilt sets and older offers would stop being recognised, and
 * `mintedUpTo` refuses outright if the storage it reads stops adding up.
 */
const LEVEL_SOURCES: Record<string, LevelSource> = {
  "0x371c4f7f68be3e558b89cc1f0fb113851c76e750": {
    traitType: "Level",
    values: ["Common", "Uncommon", "Rare", "SuperRare"],
  },
};

const LEVEL_ABI = parseAbi([
  "function packedBoxLevels(uint256 wordIndex) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
]);

/** ERC721A (upgradeable) keeps `_currentIndex` and `_burnCounter` in its first two words here. */
const ERC721A_SLOT = BigInt(keccak256(toBytes("ERC721A.contracts.storage.ERC721A")));

/**
 * The highest id minted so far. The contract exposes no `nextTokenId`, so it
 * is read from ERC721A's storage — and checked: `_currentIndex - _burnCounter
 * - 1` must equal `totalSupply()`, or the layout is not what this assumes and
 * nothing is built.
 */
async function mintedUpTo(collection: Address, blockNumber: bigint): Promise<bigint> {
  const [index, burned, supply] = await Promise.all([
    client.getStorageAt({ address: collection, slot: numberToHex(ERC721A_SLOT, { size: 32 }), blockNumber }),
    client.getStorageAt({ address: collection, slot: numberToHex(ERC721A_SLOT + 1n, { size: 32 }), blockNumber }),
    client.readContract({ address: collection, abi: LEVEL_ABI, functionName: "totalSupply", blockNumber }),
  ]);
  const next = BigInt(index ?? "0x0");
  if (next === 0n || next - BigInt(burned ?? "0x0") - 1n !== supply) {
    throw new Error("Level storage no longer matches ERC721A; refusing to build level sets.");
  }
  return next - 1n;
}

/**
 * The block every read of one build is pinned to (2026-10-13).
 *
 * Reads used to go to "latest", and `rpc.valuechain.xyz` spreads them over
 * several nodes. Two things went wrong, both in production logs:
 *   - "latest" sometimes reached nodes that had the newest block's header but
 *     not yet its state: "missing trie node … is not available" (-32014).
 *   - the three reads in `mintedUpTo` landed on nodes at different heights, so
 *     `_currentIndex - _burnCounter - 1` and `totalSupply()` came from different
 *     moments of a collection that mints all day, disagreed, and the build
 *     refused ("Level storage no longer matches ERC721A").
 * A few blocks back, every node has the state, and one block number makes the
 * three reads one moment. Each retry steps a little further back.
 */
const BEHIND = 3n;

async function pinnedBlock(attempt: number): Promise<bigint> {
  const head = await client.getBlockNumber({ cacheTime: 0 });
  return head - BEHIND - BigInt(attempt) * 2n;
}

/** Packed level words that are complete — every id in them minted — never change. */
const settledWords = new Map<string, bigint>();

/**
 * Settled words kept in the server cache that outlives deploys, 64 at a time
 * (8,192 boxes). `settledWords` above lives in one instance's memory, so a
 * cold instance read every word again: ~1,650 words for the Blind Box and the
 * filter took ~10 s uncached (2026-12-16). A group is only cached once every
 * id in it is minted, because only then can none of its levels change.
 */
const WORD_GROUP = 64;

function settledGroup(collection: Address, group: number, blockNumber: bigint): Promise<string[]> {
  return unstable_cache(
    async () => {
      const words = await withRpcRetry(() =>
        client.multicall({
          contracts: Array.from({ length: WORD_GROUP }, (_, i) => ({
            address: collection,
            abi: LEVEL_ABI,
            functionName: "packedBoxLevels" as const,
            args: [BigInt(group * WORD_GROUP + i)] as const,
          })),
          allowFailure: false,
          batchSize: 8192,
          blockNumber,
        }),
      );
      return (words as bigint[]).map((w) => w.toString());
    },
    ["box-level-words", collection.toLowerCase(), String(group)],
    { revalidate: false },
  )();
}

async function levelWords(collection: Address, bound: bigint, minted: bigint, blockNumber: bigint): Promise<bigint[]> {
  const last = Number(bound >> 7n);
  const key = (w: number) => `${collection.toLowerCase()}:${w}`;

  /* Whole settled groups this instance has not seen: from the shared cache, a few at a time. */
  const groups: number[] = [];
  for (let g = 0; (g + 1) * WORD_GROUP - 1 <= last; g++) {
    const lastIdOfGroup = BigInt((g + 1) * WORD_GROUP) * 128n - 1n;
    if (lastIdOfGroup > minted) break;
    if (!settledWords.has(key(g * WORD_GROUP)) || !settledWords.has(key((g + 1) * WORD_GROUP - 1))) groups.push(g);
  }
  for (let i = 0; i < groups.length; i += 6) {
    await Promise.all(
      groups.slice(i, i + 6).map(async (g) => {
        const words = await settledGroup(collection, g, blockNumber);
        words.forEach((w, j) => settledWords.set(key(g * WORD_GROUP + j), BigInt(w)));
      }),
    );
  }

  const missing: number[] = [];
  for (let w = 0; w <= last; w++) if (!settledWords.has(key(w))) missing.push(w);

  const read =
    missing.length === 0
      ? []
      : /*
          At the block `minted` was read at, never an earlier one: before a box
          is minted its level reads as 0, and a set that counted an unminted id
          as Common would let a Common offer be filled with whatever box later
          took that id. A retry asks the same block again, of whichever node
          answers next.
        */
        await withRpcRetry(() =>
          client.multicall({
            contracts: missing.map((w) => ({
              address: collection,
              abi: LEVEL_ABI,
              functionName: "packedBoxLevels" as const,
              args: [BigInt(w)] as const,
            })),
            allowFailure: false,
            batchSize: 8192,
            blockNumber,
          }),
        );

  const fresh = new Map<number, bigint>();
  missing.forEach((w, i) => {
    const word = read[i] as bigint;
    fresh.set(w, word);
    if (BigInt(w) * 128n + 127n <= minted) settledWords.set(key(w), word);
  });
  return Array.from({ length: last + 1 }, (_, w) => fresh.get(w) ?? settledWords.get(key(w))!);
}

/** The bound the current sets are built at, and the block it was read at; re-read every TTL. */
const currentBound = new Map<string, { at: number; bound: bigint; block: bigint }>();

/** After a failed refresh, how soon to try again while serving what was already built. */
const RETRY_AFTER_FAILURE_MS = 30_000;

/** Sets at a given bound never change, so they are kept — only a few, they are large. */
const atBound = new Map<string, Promise<TraitSet[]>>();
const AT_BOUND_KEPT = 6;

async function levelSetsOf(collection: Address, source: LevelSource, bound?: bigint): Promise<TraitSets> {
  const c = collection.toLowerCase();
  let now = currentBound.get(c);
  if (now === undefined || Date.now() - now.at >= TTL_MS) {
    try {
      now = await withRpcRetry(async (attempt) => {
        const block = await pinnedBlock(attempt);
        return { at: Date.now(), bound: await mintedUpTo(collection, block), block };
      });
      currentBound.set(c, now);
    } catch (err) {
      /*
        The sets already built were right a few minutes ago, and a box's level
        never changes, so keep answering with them and try again shortly. Only
        a cold instance, with nothing built yet, has to fail.
      */
      if (now === undefined) throw err;
      console.warn("[criteria] refresh failed, serving the last sets", err instanceof Error ? err.message : err);
      now = { ...now, at: Date.now() - TTL_MS + RETRY_AFTER_FAILURE_MS };
      currentBound.set(c, now);
    }
  }

  const target = bound ?? now.bound;
  if (target < 1n || target > now.bound) return { sets: [], bound: now.bound };

  const k = `${c}:${target}`;
  let pending = atBound.get(k);
  if (pending === undefined) {
    pending = buildLevels(collection, source, target, now.bound, now.block);
    atBound.set(k, pending);
    pending.catch(() => atBound.delete(k));
    while (atBound.size > AT_BOUND_KEPT) atBound.delete(atBound.keys().next().value!);
  }
  return { sets: await pending, bound: now.bound };
}

async function buildLevels(
  collection: Address,
  source: LevelSource,
  bound: bigint,
  minted: bigint,
  blockNumber: bigint,
): Promise<TraitSet[]> {
  const words = await levelWords(collection, bound, minted, blockNumber);
  const groups: bigint[][] = source.values.map(() => []);
  /* Token ids start at 1. Burned boxes stay in: a burned id can never be
     transferred again or minted twice, so it can never fill an offer. */
  for (let id = 1n; id <= bound; id++) {
    const level = Number((words[Number(id >> 7n)]! >> ((id & 127n) * 2n)) & 3n);
    groups[level]?.push(id);
  }
  return source.values.flatMap((value, i) =>
    groups[i]!.length === 0 ? [] : [{ traitType: source.traitType, value, tree: criteriaTree(groups[i]!), bound }],
  );
}

async function build(collection: Address): Promise<TraitSet[] | undefined> {
  const key = await metadataKeyOf(collection);
  if (key === undefined) return undefined;
  const ids = await tokenIdsOf(key);
  if (ids === undefined || ids.length === 0) return undefined;

  const groups = new Map<string, { traitType: string; value: string; ids: bigint[] }>();
  for (const id of ids) {
    const result = await tokenDocument(key, id);
    if (!result.ok) continue;
    const attributes = (result.document as { attributes?: unknown }).attributes;
    if (!Array.isArray(attributes)) continue;

    for (const a of attributes as Array<{ trait_type?: unknown; value?: unknown }>) {
      if (typeof a.trait_type !== "string" || !isFilterable(a.trait_type)) continue;
      if (a.value === undefined || a.value === null || String(a.value) === "") continue;
      const value = String(a.value);
      const g = `${a.trait_type}\u0000${value}`;
      const group = groups.get(g) ?? { traitType: a.trait_type, value, ids: [] };
      group.ids.push(BigInt(id));
      groups.set(g, group);
    }
  }

  return [...groups.values()]
    .map((g) => ({ traitType: g.traitType, value: g.value, tree: criteriaTree(g.ids) }))
    .sort((a, b) => a.traitType.localeCompare(b.traitType) || a.value.localeCompare(b.value));
}

// ----------------------------------------------------------------- Cybereator

const GALLERY = "https://cybereator.com/api/gallery";

/** Openings arrive all day; re-read often, and keep serving the last answer if a read fails. */
const CYBEREATOR_TTL_MS = 60_000;

let cybereatorNow: { at: number; agreed: GalleryPiece[] } | undefined;
const cybereatorAt = new Map<number, TraitSet[]>();

async function readGallery(): Promise<GalleryPiece[]> {
  const res = await fetch(GALLERY, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Cybereator gallery answered ${res.status}`);
  return parseGallery(await res.json());
}

/**
 * Cybereator's sets. The bound is a count of openings, not a token id: a set
 * at bound B holds the pieces opened first to B-th (see lib/cybereatorSets.ts).
 */
async function cybereatorSetsOf(bound?: bigint): Promise<TraitSets> {
  if (cybereatorNow === undefined || Date.now() - cybereatorNow.at >= CYBEREATOR_TTL_MS) {
    try {
      const [openings, gallery] = await Promise.all([
        withRpcRetry(async (attempt) => readOpenings(client as never, await pinnedBlock(attempt))),
        readGallery(),
      ]);
      const agreed = agreedOpenings(openings, gallery);
      /* Openings only ever add up; a shorter answer is a lagging node or a gallery mid-update. */
      cybereatorNow =
        cybereatorNow === undefined || agreed.length >= cybereatorNow.agreed.length
          ? { at: Date.now(), agreed }
          : { ...cybereatorNow, at: Date.now() };
    } catch (err) {
      /* What was built stays right: a revealed piece never changes. Only a cold instance has to fail. */
      if (cybereatorNow === undefined) throw err;
      console.warn("[criteria] Cybereator refresh failed, serving the last sets", err instanceof Error ? err.message : err);
      cybereatorNow = { ...cybereatorNow, at: Date.now() - CYBEREATOR_TTL_MS + RETRY_AFTER_FAILURE_MS };
    }
  }

  const current = cybereatorNow.agreed.length;
  const target = bound === undefined ? current : Number(bound);
  if (target < 1 || target > current) return { sets: [], bound: BigInt(current) };

  let sets = cybereatorAt.get(target);
  if (sets === undefined) {
    const b = BigInt(target);
    sets = cybereatorGroups(cybereatorNow.agreed, target).map((g) => ({
      traitType: g.traitType,
      value: g.value,
      tree: criteriaTree(g.ids),
      bound: b,
    }));
    cybereatorAt.set(target, sets);
    while (cybereatorAt.size > AT_BOUND_KEPT) cybereatorAt.delete(cybereatorAt.keys().next().value!);
  }
  return { sets, bound: BigInt(current) };
}

/**
 * Every opened Cybereator's rarity, by token id: what the collection page
 * filters on (2026-11-13). The same agreed openings the offer sets come from,
 * so a filter and an offer can never disagree about what is an Epic. A piece
 * cybereator.com does not class (a one-of-one) is simply absent.
 */
export async function cybereatorRarities(): Promise<{ bound: number; rarity: Record<string, string> }> {
  await cybereatorSetsOf();
  const agreed = cybereatorNow?.agreed ?? [];
  const rarity: Record<string, string> = {};
  for (const p of agreed) {
    const level = galleryLevel(p);
    if (level !== undefined) rarity[p.id.toString()] = level;
  }
  return { bound: agreed.length, rarity };
}
