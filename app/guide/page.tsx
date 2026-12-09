import type { Metadata } from "next";
import Link from "next/link";
import { GUIDE_STEPS } from "@/config/guide";
import { GuideArt } from "@/components/GuideArt";
import { GuideHowTo, GuideNav, GuideText } from "@/components/GuideHowTo";
import { deployment } from "@/config/contracts";
import { pageMeta } from "@/lib/pageMeta";
import "@/styles/guide.css";

/**
 * The guide, in full.
 *
 * A page rather than only a dialog, and deliberately. A dialog can be opened
 * once and never again; a page can be linked in a reply to somebody who is
 * stuck, read on a second device, indexed, and kept open in a tab beside the
 * thing it describes. The welcome panel is the short version of this, built
 * from the same `GUIDE_STEPS` and the same drawings, so the two cannot drift.
 *
 * Every step leads with its picture. Most of what confuses a newcomer here is
 * mechanism — what an allowance is, why a wrapped token exists, what an
 * approval buys — and mechanism is a thing you see in one glance and read in
 * three paragraphs.
 *
 * A server component with no hooks and no wallet: it is words and drawings
 * about how the site works, none of which depend on who is reading. That keeps
 * the whole page out of the client bundle, except the words themselves: the
 * visitor's language is known only in the browser, so each string is a small
 * `GuideText` leaf (lib/i18n.tsx).
 */

export const metadata: Metadata = pageMeta({
  /* Bare, because the root layout's template appends "· ValueMint" — spelling
     it out here produced "Getting started — ValueMint · ValueMint". Through
     `pageMeta` so a shared link previews as the guide, not as the home page. */
  title: "Getting started",
  description:
    "How to get SOSO onto ValueChain from SoDEX, then buy, offer on and sell NFTs: the " +
    "network, SOSO and WSOSO, and the one-time approval before a first sale.",
  path: "/guide",
});

export default function GuidePage() {
  return (
    <section className="page section guide">
      <div className="head">
        <div>
          <p className="eyebrow">
            <GuideText text="Getting started" />
          </p>
          <h2>
            <GuideText text="How ValueMint works" />
          </h2>
        </div>
        <Link className="head-link" href="/market">
          <GuideText text="Go to the listings" /> &rarr;
        </Link>
      </div>

      <p className="guide-intro">
        <GuideText text="What to know before you buy or sell anything here, starting with how to get SOSO into your wallet. None of it takes long." />
      </p>

      {/* Short enough to skim, and every step is a link you can send someone. */}
      <GuideNav className="guide-toc" label="The steps">
        {GUIDE_STEPS.map((s, i) => (
          <a key={s.id} href={`#${s.id}`}>
            <span aria-hidden="true">{i + 1}</span>
            <GuideText text={s.title} />
          </a>
        ))}
      </GuideNav>

      <ol className="guide-steps">
        {GUIDE_STEPS.map((s, i) => (
          <li key={s.id} id={s.id}>
            {/* The drawing first in the source as well as on the page: on a
                narrow screen it stacks above the words, which is the reading
                order this is written for. */}
            <div className="guide-art">
              <GuideArt id={s.id} />
            </div>

            <div className="guide-step">
              <p className="guide-n">
                <GuideText text="Step {n}" vars={{ n: i + 1 }} />
              </p>
              <h3>
                <GuideText text={s.title} />
              </h3>
              <p className="guide-lead">
                <GuideText text={s.body} />
              </p>
              {s.howTo === undefined ? null : <GuideHowTo actions={s.howTo} />}
              {s.more === undefined ? null : (
                <p className="guide-more">
                  <GuideText text={s.more} />
                </p>
              )}
              {s.clip === undefined ? null : (
                <video
                  className="guide-clip"
                  preload="none"
                  poster={s.clip.poster}
                  src={s.clip.src}
                  aria-label={s.clip.alt}
                  muted
                  loop
                  playsInline
                  controls
                />
              )}
            </div>
          </li>
        ))}
      </ol>

      {/* Where to go next, and nothing else. The summary that used to sit here
          restated four things the reader had just been told, immediately after
          telling them. */}
      <GuideNav className="guide-end" label="Where to go next">
        <Link href="/market">
          <GuideText text="Listings" />
        </Link>
        <Link href="/collections">
          <GuideText text="Collections" />
        </Link>
        <Link href="/stats">
          <GuideText text="Stats" />
        </Link>
        <Link href="/activity">
          <GuideText text="Activity" />
        </Link>
        <a href={deployment.explorer} target="_blank" rel="noreferrer noopener">
          <GuideText text="Block explorer" />
        </a>
      </GuideNav>
    </section>
  );
}
