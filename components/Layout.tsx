"use client";

import { canCreate } from "@/config/creators";
import { useAccount } from "wagmi";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useVerifiedContracts } from "@/hooks/useVerifiedContracts";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Wallet } from "./Wallet";
import { ThemeToggle } from "./ThemeToggle";
import { LanguageMenu } from "./LanguageMenu";
import { LocaleSync, useT } from "@/lib/i18n";
import { FocusLine } from "./FocusLine";
import { Search } from "./Search";
import { SodexLogo } from "./SodexLogo";
import { GuideWelcome } from "./GuideWelcome";
import { NavIcon, type NavIconName } from "./NavIcon";
import { NavProgress } from "./NavProgress";
import { SiteNotice } from "./SiteNotice";
import { SUPPORT_EMAIL } from "@/config/contact";
import { deployment } from "@/config/contracts";
import { SEAPORT } from "@/config/seaport";
import "./Layout.css";

/**
 * The navigation. One flat list, in one order, used by both the desktop header
 * and the phone drawer.
 *
 * The drawer briefly grouped these under headings. It was dropped: the captions
 * were a second thing to read before reaching the thing you came for, and with
 * nine short labels the list is quicker to scan without them.
 *
 * `mark` puts the SoDEX symbol beside a label. Only Trenches carries one: that
 * page is entirely about their leaderboard, and a symbol anywhere else would
 * read as SoDEX branding the marketplace itself.
 */
interface NavItem {
  to: string;
  label: string;
  /** Beside the label in the phone menu. The desktop bar is words only. */
  icon: NavIconName;
  /** Match the path exactly. Only "/" needs it; everything else prefix-matches. */
  end?: boolean;
  /** Show the SoDEX symbol beside the label. */
  mark?: boolean;
  /** One line under the label, in a group's menu only. */
  note?: string;
  /** In a group's menu: a picture beside the label (local files only). */
  thumb?: "trenches" | "kols";
  /** In a group's menu: a small tag after the label, e.g. "Free". */
  tag?: string;
}

/**
 * Pages that share one slot in the bar and open from it.
 *
 * Added 2026-10-21 to keep the bar short. Trenches and KOLs are the two pages
 * about people rather than the market, so they fold under Community;
 * everything you trade with stays one click away.
 */
interface NavGroup {
  label: string;
  items: NavItem[];
}

type NavEntry = NavItem | NavGroup;

const isGroup = (entry: NavEntry): entry is NavGroup => "items" in entry;

const NAV: NavEntry[] = [
  { to: "/", label: "Explore", icon: "explore", end: true },
  /**
   * Second, ahead of Mint and Collections.
   *
   * This is a marketplace, and the market is the thing most people arrive
   * wanting. It sat fourth, behind two pages about making and listing
   * collections, which is the order the site was built in rather than the
   * order anybody reads it in.
   */
  { to: "/market", label: "Market", icon: "market" },
  { to: "/mint", label: "Mint", icon: "mint" },
  { to: "/collections", label: "Collections", icon: "collections" },
  {
    label: "Community",
    items: [
      { to: "/trenches", label: "Trenches", icon: "trenches", mark: true, note: "Free NFTs for SoDEX traders", thumb: "trenches", tag: "Free" },
      { to: "/kols", label: "SoDEX KOLs", icon: "kols", note: "Portraits of the SoDEX KOLs", thumb: "kols" },
    ],
  },
  { to: "/portfolio", label: "Portfolio", icon: "portfolio" },
  /* /manage is not here, deliberately (2026-10-24): the page still works for
     anybody who types the address, and creating a collection still links to
     it, but it is not one of the places the site sends a visitor. */
];

export function Layout({ children }: { children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  /*
    Create is for everyone: approved creators (config/creators.ts) get the
    wizard there, everyone else the application form (owner, 2026-11-27).
    Manage only for approved creators.

    A creator's two pages fold under More so the bar ends at Portfolio (owner,
    2026-12-25). Everybody else has only Create, and it stays a plain link: a
    menu holding one row is a click for nothing and saves no room.
  */
  const { address: viewer } = useAccount();
  const creator: NavItem[] = [
    { to: "/create", label: "Create", icon: "create" },
    ...(canCreate(viewer) ? [{ to: "/manage", label: "Manage", icon: "manage" } as const] : []),
  ];
  const nav: NavEntry[] = [...NAV, ...(creator.length > 1 ? [{ label: "More", items: creator }] : creator)];
  /* Flat on a phone, with no headings (owner, 2026-08-30 and 2026-10-24). What
     you trade with comes first, so Portfolio sits above the Community pages. */
  const rows: NavItem[] = [
    ...NAV.filter((entry): entry is NavItem => !isGroup(entry)),
    ...NAV.filter(isGroup).flatMap((group) => group.items),
    ...creator,
  ];
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  /** A swipe back towards the edge it came from, followed by the finger. */
  const swipe = useRef<{ x: number; y: number; at: number; dx: number; on: boolean } | null>(null);
  const endSwipe = (mayClose: boolean) => {
    const s = swipe.current;
    swipe.current = null;
    if (s === null || !s.on || panel.current === null) return;
    /* Handing back to the stylesheet lets its transition finish the slide from here. */
    panel.current.style.transform = "";
    panel.current.style.transition = "";
    const flicked = s.dx / Math.max(1, performance.now() - s.at) < -0.4;
    if (mayClose && (flicked || s.dx < -panel.current.offsetWidth / 3)) setMenuOpen(false);
  };

  const isActive = (item: NavItem) =>
    item.end === true ? pathname === item.to : pathname.startsWith(item.to);

  // Navigating is the commonest way to leave the drawer, and it does not
  // unmount on a route change, so it has to close itself.
  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (!menuOpen) return;

    const close = () => {
      setMenuOpen(false);
      menuButton.current?.focus();
    };

    /**
     * The drawer covers the page, so focus has to be held inside it. Without
     * this, tabbing walks straight out into the page underneath — which is
     * still there, still focusable, and now invisible behind the scrim.
     */
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close();
      if (e.key !== "Tab" || panel.current === null) return;

      const focusable = panel.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) return;
      const here = document.activeElement;

      if (e.shiftKey && (here === first || here === panel.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && here === last) {
        e.preventDefault();
        first.focus();
      }
    };

    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) === true || menuButton.current?.contains(t) === true) return;
      setMenuOpen(false);
    };

    /* A window that grows past the drawer (a phone turned, a wallet's side panel
       shut) hides it by stylesheet, and the scroll lock below would outlive it. */
    const wide = window.matchMedia("(min-width: 961px)");
    const onWide = () => wide.matches && setMenuOpen(false);
    wide.addEventListener("change", onWide);

    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);

    // The page scrolls behind the drawer otherwise, which reads as the menu
    // sliding away on its own.
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    // Move focus in, so a keyboard or screen reader lands where the drawer is
    // rather than continuing from the button behind it.
    panel.current?.querySelector<HTMLElement>("a[href], button")?.focus();

    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      wide.removeEventListener("change", onWide);
      document.body.style.overflow = overflow;
    };
  }, [menuOpen]);

  return (
    <>
      <NavProgress />
      <LocaleSync />
      <a className="skip" href="#main">
        {t("Skip to content")}
      </a>

      <SiteNotice />

      <header className="header">
        <div className="header-inner page">
          {/* On the left, because the menu opens from the left: the close button
              lands under the finger that opened it. */}
          <button
            ref={menuButton}
            type="button"
            className="menu-button"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            aria-label={menuOpen ? t("Close menu") : t("Open menu")}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span className="menu-bars" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </button>
          <Link href="/" className="brand" aria-label={t("ValueMint, home")}>
            <span className="brand-mark" aria-hidden="true">
              <Mark />
            </span>
            <BrandName />
          </Link>

          <nav className="nav" aria-label={t("Primary")}>
            {nav.map((entry) =>
              isGroup(entry) ? (
                <NavMenu key={entry.label} group={entry} isActive={isActive} />
              ) : (
                <Link
                  key={entry.to}
                  href={entry.to}
                  className={`nav-link${isActive(entry) ? " is-active" : ""}`}
                  aria-current={isActive(entry) ? "page" : undefined}
                >
                  {entry.mark === true ? <SodexLogo variant="mark" className="nav-mark" /> : null}
                  {t(entry.label)}
                </Link>
              ),
            )}
          </nav>

          <div className="header-actions">
            {/* Below 960 the language and theme switches move into the menu. */}
            <Search />
            <LanguageMenu />
            <ThemeToggle />
            <Wallet />
          </div>
        </div>
      </header>

      {/**
       * The drawer, and the whole of the phone navigation.
       *
       * A sibling of the header rather than a child: it is full height and
       * fixed, and nesting it inside a sticky, bordered bar meant fighting that
       * bar's own box for every pixel of it.
       *
       * Always rendered, so it can animate and so its links keep a stable place
       * in the accessibility tree. `inert` is what takes them out of the tab
       * order while it is shut — which also makes the focus trap above safe,
       * since there is nothing to trap until it opens.
       */}
      <div
        id="mobile-nav"
        className="drawer"
        ref={panel}
        inert={!menuOpen}
        aria-hidden={!menuOpen}
        data-open={menuOpen ? "" : undefined}
        /* Every link closes it, the current page's too: that one changes no
           path, so waiting for the route left the menu sitting open. */
        onClick={(e) => {
          if ((e.target as Element).closest("a") !== null) setMenuOpen(false);
        }}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (touch !== undefined && e.touches.length === 1) {
            swipe.current = { x: touch.clientX, y: touch.clientY, at: performance.now(), dx: 0, on: false };
          }
        }}
        onTouchMove={(e) => {
          const s = swipe.current;
          const touch = e.touches[0];
          if (s === null || touch === undefined || panel.current === null) return;
          s.dx = Math.min(0, touch.clientX - s.x);
          const dy = Math.abs(touch.clientY - s.y);
          /* The first few pixels decide: down the list, or back to the edge. */
          if (!s.on) {
            if (dy > 8 && dy > -s.dx) swipe.current = null;
            if (s.dx > -8 || dy > -s.dx) return;
            s.on = true;
            panel.current.style.transition = "none";
          }
          panel.current.style.transform = `translateX(${s.dx}px)`;
        }}
        onTouchEnd={() => endSwipe(true)}
        onTouchCancel={() => endSwipe(false)}
      >
        <div className="drawer-head">
          <button
            type="button"
            className="drawer-close"
            aria-label={t("Close menu")}
            onClick={() => {
              setMenuOpen(false);
              menuButton.current?.focus();
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <Link href="/" className="brand" aria-label={t("ValueMint, home")}>
            <span className="brand-mark" aria-hidden="true">
              <Mark />
            </span>
            <BrandName />
          </Link>
        </div>

        <nav className="drawer-nav" aria-label={t("Primary")}>
          {rows.map((item) => (
            <DrawerLink key={item.to} item={item} active={isActive(item)} />
          ))}
        </nav>

        <div className="drawer-foot">
          <ThemeToggle pair />
          <LanguageMenu drawer />
        </div>
      </div>

      <div
        className="menu-scrim"
        data-open={menuOpen ? "" : undefined}
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
      />

      <ContractIdentityBanner />

      <main id="main">{children}</main>

      {/* Opens the guide once, on a first visit, a moment after the page has
          painted. Mounted here rather than per-page because a newcomer can
          land anywhere. */}
      <GuideWelcome />

      <footer
        className="footer"
        /*
          Two property writes and nothing else — no rAF loop, no state, no
          render. `--fm-x`/`--fm-y` are registered in `Layout.css`, so the
          browser interpolates them and the ease there does the gliding.
          Putting the pointer in React state would re-render the whole footer
          on every frame of a mouse movement.
        */
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) return;
          const style = event.currentTarget.style;
          style.setProperty("--fm-x", `${((event.clientX - box.left) / box.width) * 100}%`);
          style.setProperty("--fm-y", `${((event.clientY - box.top) / box.height) * 100}%`);
        }}
      >
        {/* Atmospheric, so it is out of the accessibility tree and takes no
            pointer events; the footer above is what listens. */}
        <div className="footer-mesh" aria-hidden="true" />

        <div className="footer-inner">
          <div className="footer-lead">
            {/* The mark and the name together, the way the header carries them.
                The disc alone said nothing to anybody who had not already
                learned it. */}
            <div className="footer-brand">
              <span className="brand-mark" aria-hidden="true">
                <Mark />
              </span>
              <span className="footer-name">ValueMint</span>
            </div>
            <FocusLine
              className="footer-statement"
              text={t("The marketplace for everything minted on ValueChain.")}
            />
            <p className="footer-help">
              {t("Need help?")} <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </p>
          </div>

          {/*
            Three links in one row, no headings (2026-10-24). The columns
            repeated the header's own navigation — Explore, Collections,
            Listings — and listed chain plumbing (the chain id, the factory,
            the explorer's front page) that a visitor never comes to the
            footer for. A nav landmark rather than a heading names the row.
          */}
          <nav className="footer-col footer-links" aria-label={t("More")}>
            <ul>
              <li>
                <Link href="/stats">{t("Stats")}</Link>
              </li>
              {/* The way back in. The pill that offers this is dismissed for
                  good on the first click, so without a standing link the guide
                  would be unreachable to anyone who closed it. */}
              <li>
                <Link href="/guide">{t("Getting started")}</Link>
              </li>
              <li>
                <a
                  href={`${deployment.explorer}/address/${SEAPORT}`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {t("Marketplace contract")}
                </a>
              </li>
              {/* The legal pages (2026-12-09). In the footer's one row rather
                  than a second line of small print: two more links fit, and a
                  separate legal strip would be the busiest thing in it. */}
              <li>
                <Link href="/privacy">{t("Privacy")}</Link>
              </li>
              <li>
                <Link href="/terms">{t("Terms")}</Link>
              </li>
            </ul>
          </nav>
        </div>

        <div className="footer-base">
          <span>{t("Built on SoSoValue’s Layer 1.")}</span>
          <a
            className="footer-social"
            href="https://x.com/valuemintNFT"
            target="_blank"
            rel="noreferrer noopener"
            aria-label={t("ValueMint on X, @valuemintNFT")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23Zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64Z"
              />
            </svg>
            @valuemintNFT
          </a>
          <span className="mono">{t("Gas settles in SOSO")}</span>
        </div>
      </footer>
    </>
  );
}

/**
 * A group in the desktop bar: a button that opens its pages under it.
 *
 * A disclosure — a button with `aria-expanded` over a list of plain links —
 * not an ARIA menu. These are page links, and a menu role would take the arrow
 * keys and promise a keyboard model that links do not have.
 *
 * A mouse opens it by hovering and it closes a beat after the pointer leaves,
 * so crossing the gap to the panel does not shut it. A click still toggles,
 * which is the whole interface for keyboard and touch — except that a click
 * while hovering only ever opens, or the hover would open it and the click
 * that followed would close it again.
 */
function NavMenu({ group, isActive }: { group: NavGroup; isActive: (item: NavItem) => boolean }) {
  const t = useT();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hovering = useRef(false);
  const closing = useRef<number | undefined>(undefined);
  const id = useId();

  const current = group.items.some(isActive);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const outside = (t: EventTarget | null) => root.current !== null && !root.current.contains(t as Node);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const onPointer = (e: PointerEvent) => outside(e.target) && setOpen(false);
    // Tabbing past the last link leaves the group, and the panel should go with it.
    const onFocus = (e: FocusEvent) => outside(e.target) && setOpen(false);

    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(closing.current), []);

  return (
    <div
      className="nav-group"
      ref={root}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        hovering.current = true;
        window.clearTimeout(closing.current);
        setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        hovering.current = false;
        closing.current = window.setTimeout(() => setOpen(false), 180);
      }}
    >
      <button
        ref={button}
        type="button"
        className={`nav-link nav-group-button${current ? " is-active" : ""}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => (hovering.current ? true : !v))}
      >
        {t(group.label)}
        <Chevron />
      </button>

      {open ? (
        /* Labels alone want a small list; pictures and notes want the wide one. */
        <div
          className={`nav-menu${group.items.every((i) => i.note === undefined && i.thumb === undefined) ? " is-plain" : ""}`}
          id={id}
        >
          {group.items.map((item) => (
            <Link
              key={item.to}
              href={item.to}
              className={`nav-menu-link${item.thumb !== undefined ? " has-thumb" : ""}${isActive(item) ? " is-active" : ""}`}
              aria-current={isActive(item) ? "page" : undefined}
            >
              {item.thumb !== undefined ? <MenuThumb kind={item.thumb} /> : null}
              <span className="nav-menu-text">
                <span className="nav-menu-label">
                  {item.mark === true ? <SodexLogo variant="mark" className="nav-mark" /> : null}
                  {t(item.label)}
                  {item.tag === undefined ? null : <span className="nav-menu-tag">{t(item.tag)}</span>}
                </span>
                {item.note === undefined ? null : <span className="nav-menu-note">{t(item.note)}</span>}
              </span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function DrawerLink({ item, active }: { item: NavItem; active: boolean }) {
  const t = useT();
  return (
    <Link
      href={item.to}
      className={`drawer-link${active ? " is-active" : ""}`}
      aria-current={active ? "page" : undefined}
    >
      <NavIcon name={item.icon} />
      <span>{t(item.label)}</span>
      {item.mark === true ? <SodexLogo variant="mark" className="nav-mark" /> : null}
    </Link>
  );
}

/**
 * The picture beside a menu row. Local files, so opening the menu costs no
 * request to a gateway: Halo's card art for Trenches, and three
 * KOL portraits fanned for the KOLs.
 */
function MenuThumb({ kind }: { kind: "trenches" | "kols" }) {
  if (kind === "trenches") {
    return (
      <span className="nav-thumb" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/heroes/trenches-thumb.webp" alt="" />
      </span>
    );
  }
  return (
    <span className="nav-thumb nav-thumb-stack" aria-hidden="true">
      {/*
        Three with colour and a face in the middle: the rest are mostly white ground at this size.
        96px copies in /kols/nav (2026-12-20): the menu shows them at about 37px, and the
        640px roster portraits it used to load came to 195 KB for three dots.
      */}
      {["07", "09", "20"].map((n) => (
        <span key={n} className="nav-av">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/kols/nav/${n}.webp`} alt="" />
        </span>
      ))}
    </span>
  );
}

function Chevron() {
  return (
    <svg className="nav-chevron" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m7 10 5 5 5-5" />
    </svg>
  );
}

/**
 * The wordmark, one span per letter.
 *
 * Split so the strike can travel through it — each letter is given its index
 * as `--i` and leans on that for its delay, which is the whole of the ripple.
 * There is no JavaScript in the animation; the only thing this does is hand CSS
 * an ordinal.
 *
 * `aria-hidden` because the link already carries `aria-label={t("ValueMint, home")}`,
 * so the accessible name is right either way — and without it some screen
 * readers announce a per-letter split one letter at a time. Selecting and
 * copying the text still works: the characters are really there.
 */
function BrandName() {
  return (
    <span className="brand-name" aria-hidden="true">
      {"ValueMint".split("").map((ch, i) => (
        <span key={i} className="brand-letter" style={{ ["--i" as string]: i }}>
          {ch}
        </span>
      ))}
    </span>
  );
}

/**
 * The ValueMint mark: a struck disc bearing a V.
 *
 * A coin from a mint, which is what the name says. It replaced a generic
 * hexagon that had nothing to do with either the name or the letter.
 *
 * One path, drawn with `evenodd`, so the V is a hole rather than a second
 * colour - the disc takes `currentColor` and whatever sits behind shows
 * through the letter. That is what lets the same mark work on the page in
 * either theme, with no per-context fills.
 */
function Mark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        fill="currentColor"
        d="M16 0a16 16 0 1 1 0 32 16 16 0 0 1 0-32ZM9 9.5 14.1 22h3.8L23 9.5h-3.5L16 18.1 12.5 9.5H9Z"
      />
    </svg>
  );
}

/**
 * Says so, loudly, when the chain disagrees with this build about the two
 * addresses everything is approved to.
 *
 * Deliberately silent while loading and silent on an unreachable node: an
 * unanswered question is not a failed one, and a banner that cries wolf during
 * every RPC hiccup gets ignored on the day it matters. It appears only when the
 * chain has actually answered and the answer was wrong.
 */
function ContractIdentityBanner() {
  const t = useT();
  const { mismatch, problems } = useVerifiedContracts();
  if (!mismatch) return null;

  return (
    <div className="identity-alarm" role="alert">
      <strong>{t("Stop. This site is not talking to the contracts it should be.")}</strong>
      <ul>
        {problems.map((p) => (
          <li key={p}>{t(p)}</li>
        ))}
      </ul>
      <p>
        {t(
          "Do not approve anything and do not send a transaction. Approving would grant blanket rights over your collection to whatever contract this is.",
        )}
      </p>
    </div>
  );
}
