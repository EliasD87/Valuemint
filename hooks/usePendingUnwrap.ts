"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useConfig } from "wagmi";
import { readContract, waitForTransactionReceipt } from "wagmi/actions";
import { deployment } from "@/config/contracts";
import { WsosoAbi } from "@/config/wsoso";
import { followUnwrap, pendingUnwrap, subscribePendingUnwrap, type PendingUnwrap } from "@/lib/pendingUnwrap";

/** The unwrap on its way for `address`, if there is one. */
export function usePendingUnwrap(address: string | undefined): PendingUnwrap | undefined {
  const pending = useSyncExternalStore(subscribePendingUnwrap, pendingUnwrap, () => undefined);
  return pending !== undefined && pending.address.toLowerCase() === address?.toLowerCase() ? pending : undefined;
}

/** Native balances, and every read of the WSOSO contract. */
function isBalance(queryKey: readonly unknown[]): boolean {
  const [name, args] = queryKey as [unknown, { address?: string } | undefined];
  return (
    name === "balance" ||
    (name === "readContract" && args?.address?.toLowerCase() === deployment.wsoso.toLowerCase())
  );
}

/** Follow a sent unwrap to its end. Keeps going after the caller unmounts. */
export function useFollowUnwrap() {
  const config = useConfig();
  const queries = useQueryClient();
  return useCallback(
    ({ hash, address, held }: { hash: `0x${string}`; address: `0x${string}`; held: bigint }) =>
      void followUnwrap({
        address,
        held,
        landed: async () =>
          (await waitForTransactionReceipt(config, { hash, timeout: 10 * 60_000 })).status === "success",
        readHeld: () =>
          readContract(config, {
            address: deployment.wsoso,
            abi: WsosoAbi,
            functionName: "balanceOf",
            args: [address],
          }) as Promise<bigint>,
        refresh: () => queries.refetchQueries({ predicate: (q) => isBalance(q.queryKey) }),
      }),
    [config, queries],
  );
}
