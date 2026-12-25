import { JA_SHELL } from "@/lib/ja/shell";
import { JA_EXPLORE } from "@/lib/ja/explore";
import { JA_TOKEN } from "@/lib/ja/token";
import { JA_PORTFOLIO } from "@/lib/ja/portfolio";
import { JA_STATS } from "@/lib/ja/stats";
import { JA_COMMUNITY } from "@/lib/ja/community";

/**
 * Japanese, keyed by the English the code renders (lib/i18n.tsx), with one file
 * per area under lib/ja/. `lib/i18n.test.ts` keeps the keys and
 * placeholders the same in every language.
 *
 * - Never translated: collection and token names, trait types and values
 *   (so rarities too: Common, Rare, Legendary), SOSO,
 *   WSOSO, ValueMint, ValueChain, SoDEX, Seaport, wallet names, numbers.
 * - No em dashes (the owner's rule for copy).
 * - Polite です/ます in sentences, short nouns on buttons and labels.
 * - Terms: listing 出品 · buy 購入 · offer オファー · floor フロア価格 · mint ミント
 *   collection コレクション · wallet ウォレット · approve 承認
 */
export const JA: Record<string, string> = {
  ...JA_SHELL,
  ...JA_EXPLORE,
  ...JA_TOKEN,
  ...JA_PORTFOLIO,
  ...JA_STATS,
  ...JA_COMMUNITY,
};
