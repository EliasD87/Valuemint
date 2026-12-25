"use client";

import type { PendingUnwrap } from "@/lib/pendingUnwrap";
import { useT } from "@/lib/i18n";
import "./TxResult.css";
import "./UnwrapDialog.css";

/** Beside a WSOSO figure while its SOSO is on the way. */
export function UnwrapProgress({ pending }: { pending: PendingUnwrap }) {
  const t = useT();
  return (
    <span className="uw-progress" role="status">
      {pending.state === "failed" ? (
        t("Didn't go through")
      ) : (
        <>
          <span className="txr-spin" aria-hidden="true" />
          {t("Unwrapping…")}
        </>
      )}
    </span>
  );
}
