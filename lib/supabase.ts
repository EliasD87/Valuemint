import "server-only";

/**
 * The index's database, over plain HTTP.
 *
 * Supabase is PostgREST in front of Postgres, and PostgREST is an ordinary REST
 * API. The whole surface this project needs is three verbs — upsert rows, read
 * rows, patch rows — so `@supabase/supabase-js` would be a dependency bought
 * for URL building. It would also buy nothing at the edge: no browser code
 * talks to Supabase, by design, so the client bundle never sees either.
 *
 * `server-only` is not decoration here. `SUPABASE_SERVICE_KEY` bypasses row
 * level security and can write every table; compiled into a client bundle it
 * would hand the database to anyone who opens devtools.
 *
 * ---
 *
 * **Nothing here is a source of truth.** Every row is a cache of public chain
 * state, and `configured()` returning false is a supported state, not an
 * error — the site then reads the chain directly, exactly as it did before this
 * file existed. That fallback is what makes the index safe to switch off, and
 * it is why no caller may treat a missing config as fatal.
 */

export interface SupabaseConfig {
  url: string;
  key: string;
}

/**
 * The project this build talks to, or `undefined` when there isn't one.
 *
 * Read per call rather than at module scope. At module scope the value is
 * frozen into whatever the build had, which on Vercel means a variable added
 * after the last deploy is invisible until someone redeploys — a failure that
 * looks like a broken index rather than a missing setting.
 */
export function supabaseConfig(): SupabaseConfig | undefined {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_KEY?.trim();
  if (url === undefined || url === "" || key === undefined || key === "") return undefined;
  return { url: normaliseUrl(url), key };
}

/**
 * The project's origin, whichever of Supabase's several labels it was copied from.
 *
 * The dashboard calls this the Project URL in one place and "API URL — RESTful
 * endpoint" in another, and the second is sometimes shown with `/rest/v1`
 * already on it. Pasting that produces `/rest/v1/rest/v1/orders`, which
 * PostgREST answers with `PGRST125: Invalid path specified in request URL` — a
 * 404 that reads as "the table is missing" and sends you looking at the schema.
 *
 * Cheaper to accept both than to make anyone diagnose that once.
 */
function normaliseUrl(raw: string): string {
  return raw.replace(/\/+$/, "").replace(/\/rest\/v1$/i, "").replace(/\/+$/, "");
}

/** Is there an index to read at all? Callers fall back to the chain when not. */
export function indexConfigured(): boolean {
  return supabaseConfig() !== undefined;
}

/**
 * How long any one request may take.
 *
 * A serverless invocation that hangs on a database costs the whole request, and
 * the page behind it has a perfectly good chain path to fall back to. Failing
 * in eight seconds is better than succeeding in thirty.
 */
const TIMEOUT_MS = 8_000;

/**
 * PostgREST's error body carries the failing SQL, which can quote a row.
 *
 * That is genuinely useful in a log and has no business in an HTTP response, so
 * the message is kept deliberately short and the detail is left to the server
 * console. The key is never in either: it travels in a header, and headers are
 * not echoed here.
 */
export class SupabaseError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(`supabase ${status}`);
    this.name = "SupabaseError";
  }
}

async function request(
  config: SupabaseConfig,
  path: string,
  init: RequestInit & { prefer?: string },
): Promise<Response> {
  const { prefer, ...rest } = init;

  const headers: Record<string, string> = {
    apikey: config.key,
    authorization: `Bearer ${config.key}`,
    "content-type": "application/json",
    /* Compressed on the wire: the order book is ~900 KB of JSON and ~80 KB
       gzipped, and Supabase bills egress by what it sends. */
    "accept-encoding": "gzip",
  };
  if (prefer !== undefined) headers["prefer"] = prefer;

  const response = await fetch(`${config.url}/rest/v1/${path}`, {
    ...rest,
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    /**
     * No `cache` option, deliberately (2026-10-18).
     *
     * This used to say `cache: "no-store"`, and that one word made the home
     * page dynamic: Next refuses to prerender a route that makes a no-store
     * fetch, so `revalidate` in app/page.tsx was silently ignored and every
     * visit re-ran exploreSummary — every sale ever made, read from Supabase
     * per page view. That was the bulk of the egress that pushed the project
     * past the free plan, and a server render per visit besides.
     *
     * Without it, Next's default applies: nothing is put in the fetch cache,
     * the API routes stay fresh because they are `force-dynamic`, and the home
     * page is rebuilt on its `revalidate` schedule as intended.
     */
  });

  if (!response.ok) {
    throw new SupabaseError(response.status, (await response.text()).slice(0, 500));
  }
  return response;
}

/**
 * Write rows, replacing any that collide on `onConflict`.
 *
 * Idempotent by construction, which is the property the whole indexer rests
 * on: every sync re-reads the last few blocks it already committed, so the same
 * log is written more than once by design. Without merge-duplicates that would
 * be a primary key violation on every single run.
 *
 * Chunked because PostgREST takes the whole body into memory and a full replay
 * can carry thousands of rows.
 */
export async function upsert<T extends object>(
  table: string,
  rows: readonly T[],
  onConflict: string,
): Promise<number> {
  const config = supabaseConfig();
  if (config === undefined) return 0;

  const CHUNK = 500;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK);
    if (slice.length === 0) continue;
    await request(config, `${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
      method: "POST",
      body: JSON.stringify(slice),
      /** `return=minimal` so a 5,000-row replay does not echo 5,000 rows back. */
      prefer: "resolution=merge-duplicates,return=minimal",
    });
  }
  return rows.length;
}

/** A row the database refused on its content, and what it said. */
export interface Quarantined {
  row: string;
  reason: string;
}

/**
 * Is this refusal about the rows themselves?
 *
 * Decided by Postgres's own error class, not the HTTP status: 22 is a value it
 * cannot hold, 23 a broken constraint, and 413 means too much in one request.
 * PostgREST also answers 400 for a column missing from the schema, and reading
 * that as "a bad row" would skip every row and move the cursor past them.
 */
const isRowFault = (err: unknown): err is SupabaseError =>
  err instanceof SupabaseError && (err.status === 413 || /"code"\s*:\s*"2[23][0-9A-Z]{3}"/.test(err.detail));

/**
 * `upsert`, except that one row the database refuses cannot sink the rest.
 *
 * The index is written from chain events anyone can author. Written plainly,
 * one unstorable row failed the whole batch before the cursor moved, and every
 * later sync met it again, so indexing stopped for good.
 *
 * On a row fault the batch is halved and each half retried, down to the
 * offending rows, which are returned rather than written. Anything else (an
 * outage, a timeout, a bad key) is thrown as before, so the cursor never moves
 * past work that was not done. Rewriting a half that already landed is
 * harmless: this is an upsert.
 */
export async function upsertIsolating<T extends object>(
  table: string,
  rows: readonly T[],
  onConflict: string,
  label: (row: T) => string,
): Promise<Quarantined[]> {
  if (rows.length === 0) return [];
  try {
    await upsert(table, rows, onConflict);
    return [];
  } catch (err) {
    if (!isRowFault(err)) throw err;
    if (rows.length === 1) return [{ row: label(rows[0]!), reason: err.detail.slice(0, 200) }];

    const mid = Math.ceil(rows.length / 2);
    return [
      ...(await upsertIsolating(table, rows.slice(0, mid), onConflict, label)),
      ...(await upsertIsolating(table, rows.slice(mid), onConflict, label)),
    ];
  }
}

/**
 * Read rows. `query` is a PostgREST query string, e.g.
 * `listings_public?collection=eq.0x…&order=price_wei.asc&limit=60`.
 */
export async function select<T>(query: string): Promise<T[]> {
  const config = supabaseConfig();
  if (config === undefined) return [];
  const response = await request(config, query, { method: "GET" });
  return (await response.json()) as T[];
}

/**
 * Read rows, all of them, however many there are.
 *
 * PostgREST caps a response at a number the server chooses — 1,000 on Supabase
 * — and it does so **silently**, whatever `limit` asks for. A query for 20,000
 * returns 1,000 and looks exactly like a collection that has 1,000 rows.
 *
 * That is not a theoretical hazard; it had already broken the document warmer,
 * which asked which URLs were cached, was told about the first thousand, and
 * re-fetched the rest on every run forever. It would have gone on to truncate
 * the order book and the history feed the moment either passed a thousand rows,
 * and nothing would have said so — the market would simply have stopped showing
 * the oldest orders.
 *
 * So anything that can exceed a page reads through here, and pages until a
 * short one comes back.
 */
export async function selectAll<T>(query: string, pageSize = 1000, max = 100_000): Promise<T[]> {
  const out: T[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const join = query.includes("?") ? "&" : "?";
    const page = await select<T>(`${query}${join}limit=${pageSize}&offset=${offset}`);
    out.push(...page);

    /** A short page is the end. A full one might not be. */
    if (page.length < pageSize) return out;

    /**
     * Enough. `max` is for a caller that keeps only the newest N anyway, and a
     * bound, so a mistake upstream cannot turn into an unbounded read.
     */
    if (out.length >= max) return out;
  }
}

/** Change matching rows. `query` carries the filter; there is no unfiltered form on purpose. */
export async function patch(
  query: string,
  body: Record<string, unknown>,
): Promise<void> {
  const config = supabaseConfig();
  if (config === undefined) return;
  await request(config, query, {
    method: "PATCH",
    body: JSON.stringify(body),
    prefer: "return=minimal",
  });
}

/**
 * Call a database function (`POST /rest/v1/rpc/<name>`), for writes plain
 * upserts cannot express, such as "only if newer" (token_owners, 2026-12-16).
 * A no-op without a configured project, like every other write here.
 */
export async function rpc(name: string, args: Record<string, unknown>): Promise<void> {
  const config = supabaseConfig();
  if (config === undefined) return;
  await request(config, `rpc/${name}`, { method: "POST", body: JSON.stringify(args), prefer: "return=minimal" });
}
