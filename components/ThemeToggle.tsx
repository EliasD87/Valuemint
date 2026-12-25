"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";

/**
 * Light / dark switch.
 *
 * Two states, not three. **Light is the default**, for everyone, regardless of
 * what their operating system is set to - the site has a look, and that look is
 * the light one. Dark is available and sticky, but it is something a viewer
 * opts into rather than something their laptop decides for them.
 *
 * That is a deliberate reversal. This used to follow `prefers-color-scheme`
 * when nothing was stored, which meant most visitors on a dark OS never saw the
 * design as it was drawn. The paired media queries in tokens.css, global.css
 * and hero.css were removed with it; only `:root[data-theme="dark"]` remains,
 * so dark now applies exactly when someone asked for it.
 *
 * The initial paint is handled by the inline script in layout.tsx, not here.
 * This component only reports what was already resolved and changes it on
 * click, so it must render the same markup on the server and on first client
 * paint - hence `mounted`, which the label waits for. The icon does not wait:
 * both are rendered and the stylesheet shows the one for the live palette.
 */

const KEY = "valuemint-theme";

type Choice = "light" | "dark";

function stored(): Choice | undefined {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : undefined;
  } catch {
    // Private browsing, or storage disabled. Light is the default anyway, so
    // there is nothing to recover from and nothing worth surfacing.
    return undefined;
  }
}

/** `pair` draws both choices with the live one filled, for the phone menu, where there is room to say so. */
export function ThemeToggle({ pair = false }: { pair?: boolean }) {
  const t = useT();
  const [theme, setTheme] = useState<Choice>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(stored() ?? "light");
    setMounted(true);

    /**
     * Keep the page on the stored theme, whatever happens to <html>.
     *
     * The inline script stamps `data-theme` before first paint, but React owns
     * <html>: when hydration fails somewhere below — a restored wallet
     * connection rendering differently on the client is the usual cause —
     * React re-renders from the root, and React 19 clears the attributes of
     * the <html> it takes back. The page went light under a toggle that still
     * read dark (reported 2026-09-26). Put it back whenever it goes missing.
     */
    const root = document.documentElement;
    const keep = () => {
      const want = stored();
      if (want !== undefined && root.dataset.theme !== want) root.dataset.theme = want;
    };
    keep();
    const watch = new MutationObserver(keep);
    watch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);

  const toggle = () => {
    const next: Choice = theme === "dark" ? "light" : "dark";
    const root = document.documentElement;

    const apply = () => {
      root.dataset.theme = next;
    };

    /*
     * Cross-fade as two pictures, not as every element.
     *
     * The fade used to be a colour transition switched onto `*` for the
     * length of the switch. That is one animation per element per property:
     * measured on /stats, one click started 5,508 of them, and the main
     * thread was blocked for 1,130ms before the first frame — the lag people
     * felt. The palette flip itself costs about 60ms.
     *
     * A view transition snapshots the page before and after and fades the two
     * images on the compositor, so the cost is the one flip however large the
     * page. Where the API is missing, or motion is reduced, the palette simply
     * switches — instant beats a stutter.
     */
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const withTransition = document as Document & {
      startViewTransition?: (update: () => void) => unknown;
    };
    if (!reduced && typeof withTransition.startViewTransition === "function") {
      withTransition.startViewTransition(apply);
    } else {
      apply();
    }

    setTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // The page still changes; it just will not be remembered.
    }
  };

  const isDark = mounted && theme === "dark";

  return (
    <button
      type="button"
      className={pair ? "pair theme-pair" : "theme-toggle"}
      onClick={toggle}
      aria-label={isDark ? t("Switch to light theme") : t("Switch to dark theme")}
      title={isDark ? t("Light") : t("Dark")}
    >
      {pair ? (
        <>
          <span>
            <Sun />
          </span>
          <span>
            <Moon />
          </span>
        </>
      ) : (
        <>
          <Sun />
          <Moon />
        </>
      )}
    </button>
  );
}

function Sun() {
  return (
    <svg className="theme-sun" aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.4v2.1M12 19.5v2.1M4.2 4.2l1.5 1.5M18.3 18.3l1.5 1.5M2.4 12h2.1M19.5 12h2.1M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5" />
    </svg>
  );
}

function Moon() {
  return (
    <svg className="theme-moon" aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.5 14.3A8.6 8.6 0 0 1 9.7 3.5a8.6 8.6 0 1 0 10.8 10.8Z" />
    </svg>
  );
}
