"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useT } from "@/lib/i18n";
import { HEADER_PAGES, outlineFor, type Outline } from "@/lib/pageOutline";
import "./NavProgress.css";

/**
 * A thin bar along the top of the window while a page is on its way, and the
 * new page's outline under it.
 *
 * Next prefetches every link it can see, and a prefetched page opens at once.
 * But prefetching waits until the current page has settled, and on a slow
 * connection that takes a while: measured 2026-09-30 from the owner's own
 * connection (~170 ms to Vercel's Cape Town edge), a click on Trenches or
 * Market in the first seconds after landing waited 2.3-3.7 s for the page's
 * data and code, and nothing on screen moved in the meantime. The same click
 * once the prefetch had landed took 232 ms. The wait reads as the site not
 * responding, which is worse than the wait itself.
 *
 * So a click on any link to another page starts the bar at once. Nothing
 * intercepts or changes the navigation; the bar only watches for it.
 *
 * - A navigation that finishes within `SHOW_AFTER_MS` (a prefetched page)
 *   never shows the bar at all, so fast pages do not flicker.
 * - The outline covers the old page from the same moment (2026-12-27). Next
 *   keeps the old page up until the new one is ready, so on a slow line a press
 *   on Market left the page sitting there with a thin bar above it: 6.8 s at
 *   1.6 Mbps. The outline needs nothing from the network. It lies over the page
 *   rather than replacing it, so Back still returns to the same scroll position.
 * - It finishes when the path changes. The bar used to stop at 15 s with the old
 *   page still up, which read as the site giving up; now it says the line is
 *   slow at `SLOW_MS` and only stands down at `GIVE_UP_MS`, in case the
 *   navigation never happens.
 * - Portalled to `<body>`: the header has `backdrop-filter`, which makes it
 *   the containing block for anything `position: fixed` inside it.
 */
const SHOW_AFTER_MS = 120;
const SLOW_MS = 10_000;
const GIVE_UP_MS = 60_000;
const FADE_MS = 400;

/** After the page's own links have joined Next's queue, so these land in front of them. */
const PREPARE_AFTER_MS = 400;

type Phase = "idle" | "waiting" | "running" | "done";

/** The page being left, and the shape of the one coming. */
interface Leaving {
  from: string;
  outline: Outline;
}

export function NavProgress() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const [leaving, setLeaving] = useState<Leaving>();
  const [slow, setSlow] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [mounted, setMounted] = useState(false);
  /** The phase as of now, for timers and effects that must not wait on a render. */
  const current = useRef<Phase>("idle");
  const timers = useRef<number[]>([]);

  const go = (next: Phase) => {
    current.current = next;
    setPhase(next);
  };
  const clearTimers = () => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
  };

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const timer = window.setTimeout(() => HEADER_PAGES.forEach((page) => router.prefetch(page)), PREPARE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [router]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target !== "" && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      // A button inside a link does its own thing and goes nowhere.
      const button = (event.target as Element).closest("button");
      if (button !== null && anchor.contains(button)) return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      clearTimers();
      setSlow(false);
      // Same page, or only a #fragment: nothing is going to load, and it calls
      // off anything that was.
      if (url.pathname === window.location.pathname) {
        setLeaving(undefined);
        return go("idle");
      }

      setLeaving({ from: window.location.pathname, outline: outlineFor(url.pathname) });
      go("waiting");
      timers.current.push(
        window.setTimeout(() => {
          if (current.current === "waiting") go("running");
        }, SHOW_AFTER_MS),
        window.setTimeout(() => setSlow(true), SLOW_MS),
        window.setTimeout(() => go("idle"), GIVE_UP_MS),
      );
    }

    // Capture, so this sees the click before <Link> handles it.
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTimers();
    };
  }, []);

  /** Arrived. A bar that never showed stays hidden; a showing one completes and fades. */
  useEffect(() => {
    clearTimers();
    if (current.current === "running") {
      go("done");
      timers.current.push(window.setTimeout(() => go("idle"), FADE_MS));
    } else if (current.current !== "idle") {
      go("idle");
    }
  }, [pathname]);

  if (!mounted || phase === "idle" || phase === "waiting") return null;

  return createPortal(
    <>
      <div className={`nav-progress is-${phase}`} aria-hidden="true">
        <div className="nav-progress-bar" />
      </div>
      {/* Tied to the path it left, so it goes in the same frame the new page appears. */}
      {phase === "running" && leaving?.from === pathname ? (
        <div className="page-outline" role="status" aria-label={t("Loading the page")}>
          <div className="page" aria-hidden="true">
            {leaving.outline === "cards" ? (
              <>
                <div className="po-row">
                  {Array.from({ length: 5 }, (_, i) => (
                    <i key={i} className="skeleton po-pill" />
                  ))}
                </div>
                <div className="po-grid">
                  {Array.from({ length: 10 }, (_, i) => (
                    <div key={i} className="po-card">
                      <i className="skeleton po-art" />
                      <i className="skeleton po-line" />
                      <i className="skeleton po-line is-short" />
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <i className="skeleton po-title" />
                <i className="skeleton po-line" />
                <i className="skeleton po-panel" />
              </>
            )}
          </div>
          {slow ? <p className="po-slow">{t("Still loading. Your connection looks slow right now.")}</p> : null}
        </div>
      ) : null}
    </>,
    document.body,
  );
}
