import { describe, expect, it } from "vitest";
import { localeFrom, LOCALES } from "@/lib/i18n";
import { JA } from "@/lib/i18n.ja";
import { PT } from "@/lib/i18n.pt";
import { ZH } from "@/lib/i18n.zh";

const LANGUAGES = { zh: ZH, ja: JA, pt: PT };
const keys = Object.keys(ZH);
const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe("the dictionaries", () => {
  it.each(Object.entries(LANGUAGES))("%s has every text the others have", (_, words) => {
    expect(keys.filter((k) => !(k in words))).toEqual([]);
    expect(Object.keys(words).filter((k) => !(k in ZH))).toEqual([]);
  });

  /* A lost placeholder shows a sentence without its number, or shows "{count}". */
  it.each(Object.entries(LANGUAGES))("%s keeps every placeholder", (_, words) => {
    const wrong = Object.entries(words).filter(
      ([key, text]) => JSON.stringify([...new Set(holes(key))]) !== JSON.stringify([...new Set(holes(text))]),
    );
    expect(wrong).toEqual([]);
  });

  it.each(Object.entries(LANGUAGES))("%s has no empty text and no em dash", (_, words) => {
    expect(Object.entries(words).filter(([, text]) => text.trim() === "" || text.includes("—"))).toEqual([]);
  });

  /* Traits are the collection's own words, so rarities stay in English (owner, 2026-12-25). */
  it.each(Object.entries(LANGUAGES))("%s does not translate a rarity", (_, words) => {
    const rarities = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "SuperRare", "Super Rare"];
    expect(rarities.filter((r) => r in words)).toEqual([]);
  });
});

describe("the language a visitor starts in", () => {
  it("is the first of ours their browser lists", () => {
    expect(localeFrom(["ja-JP", "en"])).toBe("ja");
    expect(localeFrom(["de-DE", "pt-BR", "en"])).toBe("pt");
    expect(localeFrom(["pt-PT"])).toBe("pt");
    expect(localeFrom(["zh-TW"])).toBe("zh");
  });

  it("is English for someone who lists it above Japanese or Portuguese", () => {
    expect(localeFrom(["en-US", "am", "ja"])).toBe("en");
    expect(localeFrom(["en-US", "pt-BR"])).toBe("en");
  });

  it("is Chinese wherever Chinese is listed after English", () => {
    expect(localeFrom(["en-US", "zh-CN"])).toBe("zh");
    expect(localeFrom(["en-US", "ja", "zh-CN"])).toBe("zh");
  });

  it("is English when none of them is ours", () => {
    expect(localeFrom(["de-DE", "fr"])).toBe("en");
    expect(localeFrom([])).toBe("en");
    expect(localeFrom([undefined])).toBe("en");
  });

  it("names each language in its own words", () => {
    expect(LOCALES.map((l) => l.name)).toEqual(["English", "简体中文", "日本語", "Português"]);
  });
});
