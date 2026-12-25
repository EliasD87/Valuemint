import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/still/route";
import { sharp } from "./safeSharp";
import { isRaster } from "./sniffImage";

/** An SVG must never reach the server's SVG parser (GHSA-wq5f-xc86-pv6w). */
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';

describe("SVG", () => {
  it.each([
    ["plain", Buffer.from(SVG)],
    ["with a declaration and comment", Buffer.from(`<?xml version="1.0"?><!-- x -->${SVG}`)],
    ["UTF-16", Buffer.from("\ufeff" + SVG, "utf16le")],
  ])("is neither passed on nor decoded: %s", async (_name, bytes) => {
    expect(isRaster(bytes)).toBe(false);
    await expect(sharp(bytes).webp().toBuffer()).rejects.toThrow();
  });
});

describe("pictures", () => {
  it.each(["png", "jpeg", "webp", "gif", "avif"] as const)("still work: %s", async (format) => {
    const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: "red" } })
      .toFormat(format)
      .toBuffer();
    expect(isRaster(bytes)).toBe(true);
    const out = await sharp(bytes, { page: 0, pages: 1 }).resize({ width: 8 }).webp().toBuffer();
    expect((await sharp(out).metadata()).width).toBe(8);
  });
});

describe("/api/still", () => {
  afterEach(() => vi.unstubAllGlobals());

  const src = "https://ipfs.io/ipfs/QmTest";
  const ask = (body: Uint8Array | string, type: string) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body as BodyInit, { headers: { "content-type": type } })));
    return GET(new Request(`https://www.valuemint.store/api/still?url=${encodeURIComponent(src)}&size=256`));
  };

  it("leaves an SVG to the browser, whatever the gateway calls it", async () => {
    for (const type of ["image/svg+xml", "image/png"]) {
      const res = await ask(SVG, type);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(src);
    }
  });

  it("still makes a thumbnail of a picture", async () => {
    const png = await sharp({ create: { width: 600, height: 600, channels: 3, background: "red" } }).png().toBuffer();
    const res = await ask(new Uint8Array(png), "image/png");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
  });
});
