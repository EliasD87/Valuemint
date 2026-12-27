"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { firstFrame } from "@/lib/smallArt";

/**
 * One of our own pictures. If it is an animation, its first frame shows at once
 * and the animation takes over when the page has finished loading and the
 * picture is on screen.
 *
 * The home page's three animations are 865 KB. Loaded with everything else they
 * competed with the page's own scripts, and with whatever page was pressed next.
 */
export function LateMotion({ src, alt = "", ...rest }: Omit<ComponentProps<"img">, "src" | "ref"> & { src: string }) {
  const still = firstFrame(src);
  const image = useRef<HTMLImageElement>(null);
  const [moving, setMoving] = useState<string>();

  useEffect(() => {
    const el = image.current;
    if (el === null || still === undefined || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let gone = false;
    let watcher: IntersectionObserver | undefined;

    const watch = () => {
      watcher = new IntersectionObserver((seen) => {
        if (!seen.some((s) => s.isIntersecting)) return;
        watcher?.disconnect();
        const next = new Image();
        next.src = src;
        /* Swapped once decoded, so the frame never blanks. A failure keeps the still. */
        next.decode().then(() => gone || setMoving(src), () => undefined);
      });
      watcher.observe(el);
    };

    if (document.readyState === "complete") watch();
    else window.addEventListener("load", watch, { once: true });
    return () => {
      gone = true;
      watcher?.disconnect();
      window.removeEventListener("load", watch);
    };
  }, [src, still]);

  // eslint-disable-next-line @next/next/no-img-element
  return <img {...rest} ref={image} src={moving === src || still === undefined ? src : still} alt={alt} />;
}
