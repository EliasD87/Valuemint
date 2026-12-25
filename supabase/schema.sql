-- ValueMint index — schema
--
-- Everything here is a CACHE OF PUBLIC CHAIN STATE. Not one row is a source of
-- truth, and nothing in this database can cost anyone a token:
--
--   * Orders on ValueMint are validated ON CHAIN with an empty signature, so
--     the full parameters are already public in OrderValidated. There is no
--     private order data here to leak or lose.
--   * The site never sends a price from here to a wallet. It re-derives the
--     total from the parameters it is about to submit, and Seaport re-checks
--     that against its own storage.
--
-- So the worst a corrupted row can do is show a listing that is already gone.
-- The transaction then reverts and the visitor is out gas, not a token.
--
-- If this database is ever wrong, the fix is to REPLAY it, never to patch a
-- row by hand. Truncating these tables costs nothing but a re-read.

-- ---------------------------------------------------------------------------
-- How far the reader has got
-- ---------------------------------------------------------------------------

-- One row per log stream, holding the last block committed.
--
-- The watermark is only ever advanced to head - CONFIRMATIONS, matching
-- lib/logScan.ts. Two endpoints in a fallback transport can be a block apart,
-- so a watermark taken from the head can skip logs PERMANENTLY, because
-- nothing ever re-reads a committed range. Six blocks of lag is the price of
-- never doing that.
create table if not exists index_cursor (
  name        text primary key,
  last_block  bigint      not null,
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- The order book
-- ---------------------------------------------------------------------------

-- Every order the chain has announced, live or not.
--
-- Keyed by Seaport's own hash rather than by transaction, because validate()
-- is idempotent: the same order announced twice is one order. block_number
-- holds the LATEST validation, which is what makes the counter rule below mean
-- what it says. A maker who voids everything and then re-validates is live
-- again, and keeping the first block would have hidden that order forever.
create table if not exists orders (
  order_hash    text        primary key,
  offerer       text        not null,
  -- 'listing' offers an NFT for currency; 'offer' is the other direction.
  side          text        not null check (side in ('listing', 'offer')),
  collection    text        not null,
  -- Null for a criteria order, which names a set rather than one token.
  token_id      numeric(78, 0),
  -- Seaport's criteria field: 0 means any token in the collection, non-zero is
  -- a Merkle root. Carried raw, because a root is not self-describing.
  criteria      numeric(78, 0),
  -- The full consideration in wei. numeric(78,0) because a uint256 does not
  -- fit in any float, and every read of it casts to text for the same reason.
  price_wei     numeric(78, 0) not null,
  -- Zero address means native SOSO; anything else is an ERC-20 (WSOSO).
  currency      text        not null,
  start_time    bigint      not null,
  end_time      bigint      not null,
  -- The parameters exactly as the event carried them. Filling needs every
  -- field back, because Seaport addresses an order by a hash over all of them.
  params        jsonb       not null,
  block_number  bigint      not null,
  status        text        not null default 'open'
                check (status in ('open', 'filled', 'cancelled')),
  first_seen    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- What /market and every collection page ask for: open listings in a
-- collection, cheapest first.
create index if not exists orders_book
  on orders (collection, side, status, price_wei);

-- What /portfolio and /manage ask for: everything one address has standing.
create index if not exists orders_offerer
  on orders (offerer, status);

-- Who has voided everything they had standing, and from which block.
--
-- incrementCounter does not touch any individual order's status. It changes
-- the hash future fulfilments compute, so a standing order becomes unreachable
-- while still reporting itself validated. Re-deriving every hash would cost a
-- call per order; this costs one log stream for all of them.
create table if not exists counters (
  offerer             text   primary key,
  voided_after_block  bigint not null
);

-- ---------------------------------------------------------------------------
-- History
-- ---------------------------------------------------------------------------

-- Every Seaport event, as the chain emitted it.
--
-- Separate from `orders` because the two answer different questions. `orders`
-- is the live book and keeps one row per order, overwritten as it changes.
-- This is the log: it never changes, a row is never updated, and the same order
-- appears as many times as it was announced, sold or cancelled.
--
-- `args` holds the event's own arguments verbatim, with every uint256 as a
-- string. Deliberately raw rather than pre-digested into "a sale of token 7 for
-- 12 SOSO", because deciding what a fulfilment *means* is a security control,
-- not a formatting step: `readFulfilment` refuses settlement currencies it does
-- not recognise, and an ungated one lets a wash trade in a worthless token show
-- as "last sale 1,000,000" to everyone pricing the piece. That rule stays in
-- one place, on the client, where `readOrder` lives too.
create table if not exists events (
  -- A log is identified by where it happened, and cannot happen twice there.
  -- That is what makes re-reading a block range free.
  tx_hash       text   not null,
  log_index     int    not null,
  kind          text   not null check (kind in ('fulfilled', 'validated', 'cancelled')),
  -- Present on all three today; nullable so a future event without one fits.
  order_hash    text,
  block_number  bigint not null,
  args          jsonb  not null,
  primary key (tx_hash, log_index)
);

-- Columns to narrow by, alongside the raw args.
--
-- These are FILTER KEYS, not claims. What a row says — the price, who bought,
-- which piece — is still decided on the client by `readOrder` and
-- `readFulfilment` reading `args`, which is why those are stored raw. A wrong
-- value in one of these columns can put a row on the wrong page or hide it; it
-- cannot change what the row asserts, and the gate still drops a row whose
-- settlement currency this marketplace does not recognise.
--
-- They exist because the alternative measured badly. Without them the whole
-- history had to be sent to every visitor and narrowed in the browser: 221
-- events was 24.5 KB compressed and rising, and at the 2,000-row cap it would
-- have been about 220 KB — on every collection page, every token page, and
-- every card that wanted a last-sale figure.
alter table events add column if not exists collection text;
alter table events add column if not exists token_id   numeric(78, 0);
alter table events add column if not exists maker      text;
alter table events add column if not exists taker      text;

-- Newest first is the only order history is ever read in.
create index if not exists events_recent
  on events (block_number desc, log_index desc);

-- What a collection page and a token page ask for.
create index if not exists events_by_collection
  on events (collection, block_number desc, log_index desc);

-- What /portfolio asks for: everything one address was a party to, either side.
create index if not exists events_by_maker on events (maker, block_number desc);
create index if not exists events_by_taker on events (taker, block_number desc);

-- ---------------------------------------------------------------------------
-- What the app reads
-- ---------------------------------------------------------------------------

-- The three ways an order retires, applied in one place.
--
-- Numeric, for aggregation only. Nothing reads this directly: a uint256 sent
-- as a JSON number loses precision above 2^53, and 1 SOSO is 1e18 wei, so
-- every public view below casts to text instead.
create or replace view live_orders as
  select o.*
  from orders o
  left join counters c on c.offerer = o.offerer
  where o.status = 'open'
    and (o.end_time = 0 or o.end_time > extract(epoch from now()))
    and (c.voided_after_block is null or o.block_number >= c.voided_after_block);

-- Live orders, numbered within each wallet, newest first.
--
-- /api/index/orders sorts by maker_rank and keeps 2,000: every wallet's newest
-- order comes before anybody's second, so a flood of junk orders from one
-- wallet cannot push out the real ones. lib/orderFeed.ts reads it, and
-- lib/orderBook.ts applies the same rule on the chain-scan path.
create or replace view fair_live_orders as
  select l.order_hash, l.params, l.block_number,
         row_number() over (
           partition by l.offerer
           order by l.block_number desc, l.order_hash
         ) as maker_rank
  from live_orders l;

-- Live listings, safe to serialise.
--
-- Two price columns, and the reason is a bug this schema already shipped once.
--
-- price_wei is text because a uint256 sent as a JSON number loses precision.
-- But text sorts LEXICOGRAPHICALLY, so "order by price_wei.asc" put
-- "10000000000000000000" (10 SOSO) ahead of "9000000000000000000" (9 SOSO) and
-- dropped the genuine floor out of the cheapest-first page altogether. It does
-- not look like a bug from outside: the rows are real, the order is confident,
-- and the cheapest one is simply missing.
--
-- price_sort is a float and exists for ORDER BY and nothing else. It is lossy
-- past the 17th digit, which cannot reorder two prices anyone would notice, and
-- it must never be displayed — the exact figure is price_wei.
create or replace view listings_public as
  select
    order_hash,
    offerer,
    collection,
    token_id::text   as token_id,
    criteria::text   as criteria,
    price_wei::text  as price_wei,
    currency,
    start_time,
    end_time,
    block_number,
    params,
    price_wei::double precision as price_sort
  from live_orders
  where side = 'listing';

-- Live bids, safe to serialise. Same two price columns, same reason.
create or replace view offers_public as
  select
    order_hash,
    offerer,
    collection,
    token_id::text   as token_id,
    criteria::text   as criteria,
    price_wei::text  as price_wei,
    currency,
    start_time,
    end_time,
    block_number,
    params,
    price_wei::double precision as price_sort
  from live_orders
  where side = 'offer';

-- Listed count and floor per collection.
--
-- The floor is the minimum over live listings only. An expired or voided order
-- quoting 0.1 SOSO would otherwise set a floor nobody can buy at.
create or replace view collection_floors as
  select
    collection,
    count(*)::int        as listed,
    min(price_wei)::text as floor_wei
  from live_orders
  where side = 'listing'
  group by collection;

-- ---------------------------------------------------------------------------
-- Floor history
-- ---------------------------------------------------------------------------

-- What the floor was, hour by hour.
--
-- The ONLY figure on this site that cannot be recovered from the chain.
--
-- Everything else here is a cache: truncate it and a replay rebuilds it exactly.
-- A floor is different. It is the minimum over the orders that were live AT A
-- MOMENT, and "live" depends on fills, cancellations, expiries and counter
-- increments — the last of which leaves no per-order trace at all. Reconstructing
-- yesterday's floor from today's logs gets a number that is close and quietly
-- wrong, and it is wrong in one direction: a stale cheap listing that nothing
-- records as dead drags the reconstructed floor down, so every change computed
-- against it reads more positive than the truth.
--
-- A price signal biased in a known direction is worse than no price signal. So
-- this is recorded forward rather than derived backward, and the cell that shows
-- it stays empty until there is genuinely a day of history behind it.
--
-- BUCKETED TO THE HOUR, and that is what makes it affordable. The sync runs
-- every 30 seconds; keyed on a timestamp it would write 2,880 rows per
-- collection per day. Keyed on the hour it upserts the same row 120 times and
-- leaves 24 rows a day — about 200 across every collection on the chain, which
-- is nothing, and still far finer than a figure labelled "1d" needs.
create table if not exists floor_history (
  collection  text        not null,
  -- The hour this belongs to, floored. Part of the key: that is the whole
  -- mechanism that collapses 120 writes an hour into one row.
  bucket      timestamptz not null,
  -- Nullable, deliberately. A collection with nothing listed has NO floor, and
  -- that is a real state rather than a zero — zero is a price somebody could
  -- have asked. A change into or out of it is undefined, not infinite.
  floor_wei   numeric(78, 0),
  listed      int         not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (collection, bucket)
);

-- What a collection page asks for: this collection's recent buckets.
create index if not exists floor_history_recent
  on floor_history (collection, bucket desc);

-- Safe to serialise. price as text for the same reason every other view does
-- it: a uint256 sent as a JSON number loses precision above 2^53.
create or replace view floor_history_public as
  select
    collection,
    bucket,
    floor_wei::text as floor_wei,
    listed
  from floor_history;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

-- Nobody reaches this database from a browser.
--
-- Supabase grants select on everything in public to the anon and authenticated
-- roles by default, which would put the whole schema one anon key away from
-- the internet. The site does not want that: reads go through Next route
-- handlers holding the service key, so the edge can cache them and the schema
-- stays private.
--
-- RLS with no policies closes the tables. The revokes close the views, which
-- RLS does not cover: a view runs as its owner, so an ungranted view is the
-- only thing stopping it reading straight past the tables' RLS.
alter table index_cursor enable row level security;
alter table orders       enable row level security;
alter table counters     enable row level security;
alter table events       enable row level security;
alter table floor_history enable row level security;

revoke all on index_cursor, orders, counters, events, floor_history
  from anon, authenticated;
revoke all on live_orders, fair_live_orders, listings_public, offers_public, collection_floors,
  floor_history_public
  from anon, authenticated;

-- And for anything added later, so this cannot be forgotten once.
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- ---------------------------------------------------------------------------
-- KOL applications
-- ---------------------------------------------------------------------------

-- People asking to join the KOL collection, from the "Apply to join" pop-up on
-- /kols via /api/kol-apply. Unlike everything above, this is NOT a cache of
-- chain state: it is the only copy, so do not truncate it with the index.
--
-- One row per wallet (lowercase); applying again from the same wallet updates
-- the handle. `signature` is the wallet's signature over the message in
-- lib/kolApply.ts, kept so the claim "this wallet asked" can be re-checked.
-- `status` is for the owner's review: new, accepted, declined.
create table if not exists kol_applications (
  wallet      text primary key,
  x_handle    text not null,
  signed_at   timestamptz not null,
  signature   text not null,
  status      text not null default 'new',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table kol_applications enable row level security;
revoke all on kol_applications from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Creator applications
-- ---------------------------------------------------------------------------

-- People asking to create collections, from the form on /create via
-- /api/creator-apply. Like kol_applications, this is the only copy: do not
-- truncate it with the index.
--
-- One row per wallet (lowercase); applying again from the same wallet updates
-- the row. `signature` is the wallet's signature over the message in
-- lib/creatorApply.ts. `status` is for the owner's review: new, accepted,
-- declined. Accepting someone also means adding their wallet to
-- config/creators.ts; the status column alone grants nothing.
create table if not exists creator_applications (
  wallet           text primary key,
  x_handle         text not null,
  collection_name  text not null,
  about            text not null,
  link             text,
  signed_at        timestamptz not null,
  signature        text not null,
  status           text not null default 'new',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table creator_applications enable row level security;
revoke all on creator_applications from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Cybereator openings
-- ---------------------------------------------------------------------------

-- Every Cybereator opened, from the opener contract's `Opened` logs, kept
-- current by the 30-second sync (lib/cybereatorIndex.ts) with its own row in
-- index_cursor ('cybereator-opened'). The site reads this instead of the
-- chain's history (2026-12-15: the chain read took 18 s). A cache of chain
-- state like the order book: safe to truncate together with its cursor row,
-- and the next runs refill it.
create table if not exists cybereator_openings (
  token_id    text primary key,
  open_index  integer     not null,
  updated_at  timestamptz not null default now()
);

alter table cybereator_openings enable row level security;
revoke all on cybereator_openings from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Token owners
-- ---------------------------------------------------------------------------

-- The current owner of every SoDEX Blind Box and Cybereator: the recipient of
-- each token's latest Transfer, kept by the 30-second sync
-- (lib/ownershipIndex.ts, cursor 'token-owners'). The portfolio reads it via
-- /api/holdings instead of walking each collection's history in the browser
-- (2026-12-16: ~3,800 requests at the node's new 1,000-block cap). A cache of
-- chain state: safe to truncate with its cursor row, the next runs refill it.
-- The page still confirms every id with ownerOf, so a stale row can never show
-- a piece the wallet does not hold.
create table if not exists token_owners (
  collection  text        not null,
  token_id    text        not null,
  owner       text        not null,
  block       bigint      not null,
  updated_at  timestamptz not null default now(),
  primary key (collection, token_id)
);

create index if not exists token_owners_owner on token_owners (owner, collection);

alter table token_owners enable row level security;
revoke all on token_owners from anon, authenticated;

-- Writes to token_owners go through this, never a plain upsert (2026-12-16).
-- A row keeps its owner when the incoming one comes from an older block, so
-- the order writes arrive in cannot matter: during the first fill, overlapping
-- runs let an older step overwrite a newer one and undid ~15,700 burns.
-- Called by lib/ownershipIndex.ts as POST /rest/v1/rpc/upsert_token_owners
-- with {"payload": [{collection, token_id, owner, block}, ...]}.
create or replace function upsert_token_owners(payload jsonb)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into token_owners (collection, token_id, owner, block, updated_at)
  select r->>'collection', r->>'token_id', r->>'owner', (r->>'block')::bigint, now()
  from jsonb_array_elements(payload) as r
  on conflict (collection, token_id) do update
    set owner = excluded.owner, block = excluded.block, updated_at = excluded.updated_at
    where token_owners.block <= excluded.block;
$$;

revoke all on function upsert_token_owners(jsonb) from public, anon, authenticated;
grant execute on function upsert_token_owners(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Mints
-- ---------------------------------------------------------------------------

-- Every mint on ValueMint's own collections (factory collections and the ones
-- named in config/known.ts, minus Blind Box and Cybereator, which mint on
-- SoDEX), kept by the 30-second sync (lib/mintsIndex.ts), one cursor per
-- collection ('mints:<address>'). /api/stats/minters reads it instead of
-- walking every collection's history, which stopped finishing on 2026-12-16.
-- A mint never changes, so plain upserts are safe. A cache of chain state:
-- safe to truncate with its cursor rows, the next runs refill it.
create table if not exists mints (
  collection  text        not null,
  token_id    text        not null,
  minter      text        not null,
  block       bigint      not null,
  updated_at  timestamptz not null default now(),
  primary key (collection, token_id)
);

create index if not exists mints_collection on mints (collection);

alter table mints enable row level security;
revoke all on mints from anon, authenticated;
