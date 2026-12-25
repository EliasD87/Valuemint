"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { LOCALES, setLocale, useLocale, useT } from "@/lib/i18n";
import "./LanguageMenu.css";

/**
 * The globe: pick a language from a list.
 *
 * It was a button that flipped between Chinese and English, which stops working
 * at a third language. Every name is written in its own language, because the
 * person looking for it may not read the one the page is in.
 *
 * `drawer` is the phone menu's version: the current language is spelled out
 * beside the globe, and the list opens upwards from the foot of the drawer.
 */
export function LanguageMenu({ drawer = false }: { drawer?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const now = LOCALES.find((l) => l.id === locale)!;

  /* A press anywhere else closes it, as the wallet menu does. */
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);

  const close = () => {
    setOpen(false);
    root.current?.querySelector<HTMLElement>(".lang-button")?.focus({ preventScroll: true });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      /* Only this menu, not the drawer it sits in. */
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      close();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <div
      className={drawer ? "lang is-drawer" : "lang"}
      ref={root}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (open && e.relatedTarget !== null && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className="lang-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${t("Language")}: ${now.name}`}
        title={t("Language")}
        onClick={() => setOpen((v) => !v)}
      >
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M3.3 12h17.4M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z" />
        </svg>
        {drawer ? <span lang={now.tag}>{now.name}</span> : null}
      </button>

      {open ? (
        <div className="lang-menu" role="menu" id={id} aria-label={t("Language")}>
          {LOCALES.map((l) => (
            <button
              key={l.id}
              type="button"
              role="menuitemradio"
              aria-checked={l.id === locale}
              className="lang-item"
              lang={l.tag}
              onClick={() => {
                setLocale(l.id);
                close();
              }}
            >
              {l.name}
              {l.id === locale ? (
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
