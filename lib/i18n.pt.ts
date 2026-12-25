import { PT_SHELL } from "@/lib/pt/shell";
import { PT_EXPLORE } from "@/lib/pt/explore";
import { PT_TOKEN } from "@/lib/pt/token";
import { PT_PORTFOLIO } from "@/lib/pt/portfolio";
import { PT_STATS } from "@/lib/pt/stats";
import { PT_COMMUNITY } from "@/lib/pt/community";

/**
 * Brazilian Portuguese, keyed by the English the code renders (lib/i18n.tsx), with one file
 * per area under lib/pt/. `lib/i18n.test.ts` keeps the keys and
 * placeholders the same in every language.
 *
 * - Never translated: collection and token names, trait types and values
 *   (so rarities too: Common, Rare, Legendary), SOSO,
 *   WSOSO, ValueMint, ValueChain, SoDEX, Seaport, wallet names, numbers.
 * - No em dashes (the owner's rule for copy).
 * - Brazilian Portuguese, "você", sentence case, understood in Portugal too.
 * - Terms: listing anúncio · buy comprar · offer oferta · floor preço mínimo ·
 *   mint mintar · collection coleção · wallet carteira · approve autorizar
 */
export const PT: Record<string, string> = {
  ...PT_SHELL,
  ...PT_EXPLORE,
  ...PT_TOKEN,
  ...PT_PORTFOLIO,
  ...PT_STATS,
  ...PT_COMMUNITY,
};
