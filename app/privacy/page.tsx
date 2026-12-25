import Link from "next/link";
import { SUPPORT_EMAIL } from "@/config/contact";
import { pageMeta } from "@/lib/pageMeta";
import "@/styles/legal.css";

/**
 * The privacy policy (2026-12-09).
 *
 * Written from what the code actually does, not from a template: every
 * service named here is one the site calls, and every item in "what we
 * collect" has a route or a component behind it. When a feature starts
 * sending something new anywhere, this page is part of that change.
 *
 * The sources, for whoever updates it:
 *   - hosting, logs and page views: Vercel, `<Analytics />` in app/layout.tsx
 *   - rate limiting by IP: lib/rateLimit.ts (Upstash, keys expire with the window)
 *   - applications: /api/kol-apply and /api/creator-apply → Supabase
 *   - the order book and activity index: Supabase (supabase/schema.sql)
 *   - uploads: /api/pin → Filebase, public and permanent
 *   - Trenches eligibility: /api/eligibility → SoDEX
 *   - wallet relay: the WalletConnect connector in config/wagmi.ts
 *   - support email: the inbox in config/contact.ts, held by our email provider
 *   - device storage: grep for localStorage / sessionStorage / browserCache
 *
 * Our infrastructure vendors are never named on the page (owner, 2026-12-09):
 * Vercel and Upstash are "our servers", Supabase is "our database", Filebase
 * is the storage for creators' artwork, and all four appear together in the
 * list of who handles data as "our hosting providers". Services a visitor
 * deals with directly (WalletConnect, ValueChain, SoDEX) stay named.
 *
 * English only, deliberately: a legal text should not be machine-translated,
 * and the site's Chinese dictionary is hand-written string by string.
 *
 * Creators never see the words IPFS or CID (see CLAUDE.md), so uploads are
 * described as public, decentralised storage.
 */

export const metadata = pageMeta({
  title: "Privacy policy",
  description:
    "What ValueMint collects, why, who else handles it, and what you can ask us to do. No accounts, no cookies, no advertising trackers.",
  path: "/privacy",
});

const UPDATED = "25 December 2026";

export default function PrivacyPage() {
  return (
    <section className="page section legal">
      <header className="legal-head">
        <p className="eyebrow">Legal</p>
        <h1>Privacy policy</h1>
        <p className="legal-updated">Last updated {UPDATED}</p>
      </header>

      <div className="legal-body">
        <p className="legal-lede">
          ValueMint is a marketplace for NFTs on ValueChain. It is built to need very little about
          you: there are no accounts, no passwords and no cookies. This page says what it does
          collect, why, who else handles it, and what you can ask us to do.
        </p>

        <h2>The short version</h2>
        <ul>
          <li>No accounts, no cookies, no advertising trackers, and we never sell data.</li>
          <li>
            Your wallet address and everything you do on chain are public because that is how a
            blockchain works, not because of anything we publish.
          </li>
          <li>
            The only details about you that we store are the ones you send us, in an application
            form or an email.
          </li>
          <li>Visits are counted without cookies and without your wallet address.</li>
        </ul>

        <h2>What we collect, and why</h2>

        <h3>When you visit</h3>
        <p>
          Like every website, our servers receive your IP address, your browser&rsquo;s user
          agent and the pages you request, so they can deliver the site and keep it secure. We
          count page views without cookies, without following you across other sites and without
          recording any wallet address.
        </p>
        <p>
          To stop abuse, a few actions (uploading artwork and sending an application) are counted
          against your IP address for a short period, usually an hour. Those counters are held in
          temporary storage on our servers and deleted automatically when the period ends.
        </p>
        <p>
          Some artwork loads straight from the storage service or website its creator chose. Like
          any site you load an image from, that service sees your IP address.
        </p>

        <h3>When you connect a wallet</h3>
        <p>
          The site reads your public wallet address so it can show what you hold and ask you to
          sign. We never receive your private keys or recovery phrase, and we will never ask for
          them. To show your holdings, listings and offers, the site looks your address up on
          ValueChain&rsquo;s public nodes and block explorer.
        </p>
        <p>
          If you connect through WalletConnect, its relay service (run by Reown) carries messages
          between this site and your wallet app.
        </p>

        <h3>When you list, make an offer or trade</h3>
        <p>
          A listing or an offer is an order you sign with your wallet. We keep a copy of signed
          orders in our database so that others can see and fill them. An order
          contains your wallet address, the item, the price and when it expires. Orders are
          public by design, and completed trades are recorded permanently on the blockchain.
        </p>

        <h3>When you apply</h3>
        <p>
          If you apply to join the KOL programme or to create collections, we store your wallet
          address, the X handle you give us, the time and your wallet&rsquo;s signature. A creator
          application also includes your collection&rsquo;s name, its description and any link
          you add. We use these only to review your application. They are stored in our
          database.
        </p>

        <h3>When you email us</h3>
        <p>
          If you write to our support address, we receive your email address and whatever you put
          in the message. We use them only to answer you and sort out the problem.
        </p>

        <h3>When you create a collection</h3>
        <p>
          Artwork and collection details you upload are published to public, decentralised
          storage and referenced from the blockchain. Once published they are
          public and permanent, and we cannot delete them. Please don&rsquo;t upload anything
          personal.
        </p>

        <h3>Trenches and giveaways</h3>
        <p>
          To check whether a wallet can claim a Trenches NFT, our server looks up that
          wallet&rsquo;s trading figures on SoDEX. Draw entries and winners are worked out from
          public data on the blockchain.
        </p>

        <h3>On your device</h3>
        <p>
          The site keeps a few things in your browser&rsquo;s own storage: your theme and
          language, which tips you have closed, an application you haven&rsquo;t sent yet, your
          wallet connection, and cached artwork details so pages load faster. These are not
          cookies and they are not sent to us. You can clear them at any time in your
          browser&rsquo;s settings.
        </p>

        <h2>What we don&rsquo;t do</h2>
        <ul>
          <li>We don&rsquo;t sell or rent data to anyone.</li>
          <li>We don&rsquo;t show ads or use advertising or cross-site trackers.</li>
          <li>
            We don&rsquo;t ask for your name, email address, phone number or ID to use the site.
          </li>
        </ul>

        <h2>Who else handles data</h2>
        <p>These services process data for the site, each under its own privacy policy:</p>
        <ul>
          <li>
            <strong>Our hosting providers</strong>: running our servers, our database (the order
            book, the activity history and applications), our support inbox and the storage that
            holds the artwork creators upload
          </li>
          <li>
            <strong>Reown (WalletConnect)</strong>: connecting wallet apps, only if you connect
            that way
          </li>
          <li>
            <strong>ValueChain</strong>: the public nodes and block explorer the site reads from
          </li>
          <li>
            <strong>SoDEX</strong>: trading figures used for Trenches eligibility
          </li>
        </ul>
        <p>
          Several of these services process data in the United States, so your data may be
          handled outside the country you live in.
        </p>

        <h2>How long we keep it</h2>
        <ul>
          <li>Abuse counters: deleted automatically when their period ends.</li>
          <li>
            Applications: until we have reviewed them and for as long as the programme they are
            for is running, or sooner if you ask us to delete yours.
          </li>
          <li>
            Support emails: for as long as we need them to help you, or sooner if you ask us to
            delete them.
          </li>
          <li>
            Orders: while they can still be filled, and afterwards as part of the
            marketplace&rsquo;s trading history.
          </li>
          <li>Server logs: for a short period, then deleted automatically.</li>
          <li>
            Anything on the blockchain or in public storage: permanently. Nobody, including us,
            can change or remove it.
          </li>
        </ul>

        <h2>Your choices and rights</h2>
        <p>
          You can browse the whole site without connecting a wallet. You can clear what the site
          keeps on your device at any time. You can ask us for a copy of what we hold about you,
          or to correct or delete it; in practice that means an application or an email, if you
          sent one.
          We cannot change or delete anything recorded on the blockchain or in public storage.
        </p>
        <p>
          Depending on where you live (for example under the GDPR in the European Union or the
          United Kingdom), you may have further rights, including the right to complain to your
          local data protection authority.
        </p>

        <h2>Children</h2>
        <p>ValueMint is not meant for anyone under 18, and we do not knowingly collect their data.</p>

        <h2>Changes</h2>
        <p>
          When this policy changes, the date at the top changes with it. If a change matters, we
          will also say so on the site or on X.
        </p>

        <h2>Contact</h2>
        <p>
          For questions or requests about your data, email{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>, or
          message{" "}
          <a href="https://x.com/valuemintNFT" target="_blank" rel="noreferrer noopener">
            @valuemintNFT on X
          </a>
          . The rules for using the site are in the <Link href="/terms">terms of use</Link>.
        </p>
      </div>
    </section>
  );
}
