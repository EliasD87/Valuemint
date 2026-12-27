"use client";

import { SITE_NOTICE } from "@/config/notice";
import { useT } from "@/lib/i18n";
import "./SiteNotice.css";

/** One line for the whole site, switched in config/notice.ts. */
export function SiteNotice() {
  const t = useT();
  if (SITE_NOTICE === null) return null;
  return (
    <div className="site-notice" role="status">
      {t(SITE_NOTICE)}
    </div>
  );
}
