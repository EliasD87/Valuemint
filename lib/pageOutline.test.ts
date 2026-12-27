import { describe, expect, it } from "vitest";
import { HEADER_PAGES, outlineFor } from "@/lib/pageOutline";

describe("the outline shown while a page is on its way", () => {
  it.each(["/market", "/market/", "/collections", "/mint", "/portfolio", "/collection/0xabc", "/address/0xabc"])(
    "%s is a wall of cards",
    (path) => expect(outlineFor(path)).toBe("cards"),
  );

  it.each(["/", "/stats", "/trenches", "/token/0xabc/12", "/guide"])("%s is a page", (path) =>
    expect(outlineFor(path)).toBe("page"),
  );

  /* The last one asked for goes first, so Market must be last in the list. */
  it("asks for Market last, so it is prepared first", () => expect(HEADER_PAGES.at(-1)).toBe("/market"));
});
