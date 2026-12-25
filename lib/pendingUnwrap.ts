/**
 * An unwrap that has been sent and has not landed yet.
 *
 * Kept outside React because it outlives the thing that started it. The dialog
 * closes the moment the wallet confirms, and the wrapped balance used to drop
 * to nothing a while before the SOSO turned up beside it, which reads as money
 * going missing (owner, 2026-12-25). So the amount stays on screen, marked as
 * on its way, until the balances have actually been read again and changed.
 */

export interface PendingUnwrap {
  address: string;
  /** WSOSO held when it was sent: what to keep showing until it settles. */
  held: bigint;
  state: "working" | "failed";
}

let current: PendingUnwrap | undefined;
const listeners = new Set<() => void>();

function set(next: PendingUnwrap | undefined) {
  current = next;
  for (const listener of listeners) listener();
}

export function pendingUnwrap(): PendingUnwrap | undefined {
  return current;
}

export function subscribePendingUnwrap(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reads after the receipt, in case the node that answers is a block behind. */
const TRIES = 10;
const TRY_EVERY_MS = 1_500;
/** Long enough to read "Didn't go through". */
const FAILED_FOR_MS = 8_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function followUnwrap({
  address,
  held,
  landed,
  readHeld,
  refresh,
  pause = sleep,
}: {
  address: string;
  held: bigint;
  /** Resolves once mined: true if it worked, false if it reverted. */
  landed: () => Promise<boolean>;
  /** WSOSO held now, straight from the chain. */
  readHeld: () => Promise<bigint>;
  /** Re-reads every balance on the page. */
  refresh: () => Promise<unknown>;
  pause?: (ms: number) => Promise<void>;
}): Promise<void> {
  const mine: PendingUnwrap = { address, held, state: "working" };
  set(mine);

  let ok: boolean;
  try {
    ok = await landed();
  } catch {
    /* No answer either way. Stop saying "on its way" and show what is held. */
    await refresh().catch(() => undefined);
    if (current === mine) set(undefined);
    return;
  }

  if (!ok) {
    const failed: PendingUnwrap = { ...mine, state: "failed" };
    if (current !== mine) return;
    set(failed);
    await pause(FAILED_FOR_MS);
    if (current === failed) set(undefined);
    return;
  }

  for (let i = 0; i < TRIES; i++) {
    const now = await readHeld().catch(() => held);
    if (now !== held) break;
    await pause(TRY_EVERY_MS);
  }
  await refresh().catch(() => undefined);
  if (current === mine) set(undefined);
}
