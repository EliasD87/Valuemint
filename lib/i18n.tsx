"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

/**
 * English, Simplified Chinese, Japanese and Brazilian Portuguese.
 *
 * The English text in the code is the key: `t("Make offer")` returns
 * "出价" when the visitor reads Chinese and "Make offer" otherwise. So a string
 * nobody has translated yet simply shows in English — the site is never
 * broken while a translation is only partly done, and the code still reads
 * as the page it draws.
 *
 * The choice is the visitor's: a saved one if they made it, otherwise the first
 * of our languages their browser lists (see `localeFrom`). It lives on
 * their device (localStorage), so URLs, server rendering and the edge cache are
 * unchanged — the server always renders English and the page switches as it
 * hydrates.
 *
 * Each dictionary is its own file, fetched only by people who read it
 * (2026-12-25). Chinese used to ship to everybody, and with three languages
 * every English visitor would have downloaded about 200 KB of text they never
 * see. A language becomes the current one once its words have arrived, so a
 * page is never drawn half in one and half in another.
 */

export type Locale = "en" | "zh" | "ja" | "pt";

/** In menu order. `name` is always in its own language, so its readers can find it. */
export const LOCALES: ReadonlyArray<{ id: Locale; name: string; tag: string }> = [
  { id: "en", name: "English", tag: "en" },
  { id: "zh", name: "简体中文", tag: "zh-CN" },
  { id: "ja", name: "日本語", tag: "ja" },
  { id: "pt", name: "Português", tag: "pt-BR" },
];

type Dictionary = Record<string, string>;

const LOADERS: Record<Exclude<Locale, "en">, () => Promise<Dictionary>> = {
  zh: () => import("@/lib/i18n.zh").then((m) => m.ZH),
  ja: () => import("@/lib/i18n.ja").then((m) => m.JA),
  pt: () => import("@/lib/i18n.pt").then((m) => m.PT),
};

const STORAGE_KEY = "valuemint:locale";
const listeners = new Set<() => void>();
const dictionaries: Partial<Record<Locale, Dictionary>> = { en: {} };
/** What the page is drawn in. */
let current: Locale = "en";
/** What was asked for last; the one to switch to when its words arrive. */
let wanted: Locale | undefined;

const isLocale = (value: unknown): value is Locale => LOCALES.some((l) => l.id === value);

/**
 * The first of our languages in a browser's list, else English.
 *
 * Someone who lists English above Japanese or Portuguese gets English. Chinese
 * counts wherever it is listed, as it has since 2026-11-10: many Chinese
 * readers run an English browser with Chinese second.
 */
export function localeFrom(languages: readonly unknown[]): Locale {
  let english = false;
  for (const language of languages) {
    const base = typeof language === "string" ? language.toLowerCase().split("-")[0] : undefined;
    if (base === "en") english = true;
    else if (isLocale(base) && (!english || base === "zh")) return base;
  }
  return "en";
}

function detect(): Locale {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    /* Storage can be off: fall back to the browser's languages. */
  }
  return localeFrom(navigator.languages?.length ? navigator.languages : [navigator.language]);
}

/** Switch once the words are here. A failed download leaves the page as it was. */
function show(next: Locale): void {
  wanted = next;
  const ready = () => {
    if (wanted !== next || current === next) return;
    current = next;
    for (const listener of listeners) listener();
  };
  if (next === "en" || dictionaries[next] !== undefined) return ready();
  LOADERS[next]().then(
    (words) => {
      dictionaries[next] = words;
      ready();
    },
    () => {
      if (wanted === next) wanted = undefined;
    },
  );
}

/* Before React has started, so the words are usually here by the time it has. */
if (typeof window !== "undefined") show(detect());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setLocale(next: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* Not saved; still switched for this visit. */
  }
  show(next);
}

/** The visitor's language. English on the server and in the first render, then theirs. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, () => current, () => "en");
}

/** The current language as a tag for `Intl`, so dates read in the page's language. */
export function useLocaleTag(): string {
  return localeTag(useLocale());
}

export function localeTag(locale: Locale): string {
  return LOCALES.find((l) => l.id === locale)?.tag ?? "en";
}

/**
 * The same outside a component, for dates drawn after the page has loaded.
 * English keeps the reader's own flavour of it (26 Sep or Sep 26).
 */
export function currentTag(): string {
  if (current !== "en" || typeof navigator === "undefined") return localeTag(current);
  return navigator.language?.toLowerCase().startsWith("en") ? navigator.language : "en";
}

/** `{name}` placeholders, filled from `vars`. */
function fill(text: string, vars?: Record<string, string | number>): string {
  if (vars === undefined) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** Translate outside a component, for a locale already known. */
export function translate(locale: Locale, text: string, vars?: Record<string, string | number>): string {
  return fill(dictionaries[locale]?.[text] ?? text, vars);
}

/** `t("Make offer")`, or `t("{count} listed", { count: 4 })`. */
export function useT(): (text: string, vars?: Record<string, string | number>) => string {
  const locale = useLocale();
  return useCallback((text: string, vars?: Record<string, string | number>) => translate(locale, text, vars), [locale]);
}

/** Keeps `<html lang>` right for screen readers and fonts. Mounted once. */
export function LocaleSync() {
  const tag = useLocaleTag();
  useEffect(() => {
    document.documentElement.lang = tag;
  }, [tag]);
  return null;
}
