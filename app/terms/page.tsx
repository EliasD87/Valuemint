import Link from "next/link";
import { SUPPORT_EMAIL } from "@/config/contact";
import { pageMeta } from "@/lib/pageMeta";
import { FEE_BPS } from "@/lib/seaport";
import "@/styles/legal.css";

/**
 * The terms of use (2026-12-09).
 *
 * Plain language on purpose: most of what goes wrong for people on an NFT
 * marketplace is a misunderstanding of what the site is (an interface, not a
 * custodian), what a signature does (it is final) and what a purchase buys
 * (a token, not the copyright). Those are said early and without hedging.
 *
 * Facts here that come from the code and must move with it:
 *   - the fee: FEE_BPS in lib/seaport.ts, read directly so it cannot drift;
 *   - royalties: off since 2026-09-16, see CLAUDE.md. If the royalty zone is
 *     ever switched on, the "Creator royalties" line has to change with it;
 *   - offers are WSOSO only, and the order shapes are lib/seaport.ts's.
 *
 * Deliberately absent, because they are the owner's decisions and not facts
 * in the code: the operator's legal name, and a governing law and jurisdiction.
 * See the note in the hand-over.
 */

export const metadata = pageMeta({
  title: "Terms of use",
  description:
    "The rules for using ValueMint: what the marketplace is and is not, fees, what you buy when you buy an NFT, what creators agree to, and the risks.",
  path: "/terms",
});

const UPDATED = "25 December 2026";

/** 250 basis points → "2.5%". */
const FEE_PERCENT = `${Number(FEE_BPS) / 100}%`;

export default function TermsPage() {
  return (
    <section className="page section legal">
      <header className="legal-head">
        <p className="eyebrow">Legal</p>
        <h1>Terms of use</h1>
        <p className="legal-updated">Last updated {UPDATED}</p>
      </header>

      <div className="legal-body">
        <p className="legal-lede">
          These terms apply whenever you use ValueMint at valuemint.store (&ldquo;ValueMint&rdquo;,
          &ldquo;we&rdquo;, &ldquo;us&rdquo;). By using the site you agree to them. If you
          don&rsquo;t agree, please don&rsquo;t use it. How we handle data is covered separately
          in the <Link href="/privacy">privacy policy</Link>.
        </p>

        <h2>1. What ValueMint is</h2>
        <ul>
          <li>
            A website for creating, minting, buying and selling NFTs on ValueChain. Trades settle
            through Seaport 1.6, an open-source exchange contract that we did not write and do not
            control, used exactly as published.
          </li>
          <li>
            <strong>Non-custodial.</strong> We never hold your NFTs, SOSO or WSOSO. They stay in
            your own wallet, and nothing moves unless you sign it.
          </li>
          <li>
            We are not a broker, exchange, bank, custodian or adviser. Nothing on the site is
            financial, investment, legal or tax advice.
          </li>
        </ul>

        <h2>2. Who can use it</h2>
        <p>
          You must be at least 18 (or the age of majority where you live), not be named on a
          sanctions list or live somewhere that is sanctioned, and be allowed to use crypto assets
          and NFTs under the laws that apply to you. Following those laws is your responsibility.
        </p>

        <h2>3. Your wallet</h2>
        <p>
          You alone are responsible for your wallet, its private keys and its recovery phrase. We
          cannot recover a lost key, undo a transaction or move anything on your behalf. Read
          every request in your wallet before you sign it. We will never ask for your recovery
          phrase; anyone who does is not us.
        </p>

        <h2>4. Buying, selling and offers</h2>
        <ul>
          <li>Sellers and bidders set their own prices. Check a listing before you buy.</li>
          <li>
            <strong>Transactions are final.</strong> Once confirmed on the blockchain they cannot
            be cancelled, reversed or refunded, by us or anyone else.
          </li>
          <li>
            Offers are made in WSOSO (wrapped SOSO) and need a one-time spending approval. An
            offer can be accepted at any time until it expires or you cancel it.
          </li>
          <li>Network fees (gas) are paid in SOSO and go to the network, not to us.</li>
          <li>
            <strong>Marketplace fee:</strong> {FEE_PERCENT} of each sale, taken from what the
            seller receives and shown before anyone signs. If we change it, the change applies to
            new orders only; an order you have already signed keeps the fee written into it.
          </li>
          <li>
            <strong>Creator royalties:</strong> ValueMint does not currently pay creator royalties
            on resales.
          </li>
        </ul>

        <h2>5. What you get when you buy an NFT</h2>
        <p>
          You get ownership of the token on the blockchain. Unless the collection&rsquo;s creator
          says otherwise, that does not include the copyright or any other rights in the artwork,
          which stay with whoever holds them. Any rights that come with a collection are set by
          its creator, not by ValueMint.
        </p>

        <h2>6. Creating collections</h2>
        <ul>
          <li>Creating collections may be limited to approved wallets.</li>
          <li>
            You must own, or have permission to use, everything you upload: artwork, names,
            logos and trademarks.
          </li>
          <li>
            You give ValueMint a worldwide, non-exclusive, royalty-free licence to show, copy and
            promote your collection&rsquo;s artwork and details on the site and on our social
            channels.
          </li>
          <li>
            Uploaded artwork is stored publicly and permanently, and a collection contract cannot
            be deleted once deployed. We can hide a collection from the site, but we cannot remove
            it from the blockchain.
          </li>
          <li>You are responsible for anything you promise the people who buy from you.</li>
        </ul>

        <h2>7. What is not allowed</h2>
        <ul>
          <li>Uploading or trading anything that infringes someone else&rsquo;s rights.</li>
          <li>Illegal content, content that sexualises minors, and harassment or hate.</li>
          <li>Pretending to be another person, project or brand.</li>
          <li>Wash trading, fake bids, or any other attempt to mislead people about price or demand.</li>
          <li>
            Phishing, malware, exploiting bugs, or overloading, scraping or attacking the site.
          </li>
          <li>Money laundering, evading sanctions, or financing anything illegal.</li>
        </ul>

        <h2>8. What we can do</h2>
        <p>
          We can hide or delist any collection, item or address from the site, and limit access
          to features, at our discretion: for example for infringement, scams, illegal content or
          legal reasons. This only affects the site. NFTs stay in their owners&rsquo; wallets and
          can still be moved or traded elsewhere. We may also change, pause or stop any part of
          the site.
        </p>

        <h2>9. Reporting infringement</h2>
        <p>
          If something on ValueMint uses your work without permission, email{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>{" "}
          with a link to it, what it copies, and how we can confirm the work is yours. We review
          every report and may hide the item while we do.
        </p>

        <h2>10. Giveaways, draws and rewards</h2>
        <p>
          Programmes such as KOL rewards, the Trenches, Treasure Box draws and holder giveaways
          follow the rules published with them. They may change or end, and decisions about them
          are ours. Some run with or for partners such as SoDEX and ValueChain, whose own rules
          may also apply.
        </p>

        <h2>11. Other services</h2>
        <p>
          The site relies on services we do not run: ValueChain and its nodes and explorer, your
          wallet, WalletConnect, SoDEX, and the storage that holds each collection&rsquo;s
          artwork. Their own terms apply, and we are not responsible for their outages, errors or
          decisions.
        </p>

        <h2>12. Risks</h2>
        <ul>
          <li>Crypto assets and NFTs can lose some or all of their value, quickly.</li>
          <li>An NFT may be hard or impossible to sell.</li>
          <li>
            Smart contracts can contain bugs. A blockchain can stall, fork or become congested,
            and a transaction can fail and still cost gas.
          </li>
          <li>Artwork held by third parties can become unavailable.</li>
          <li>Laws and regulations about crypto assets can change.</li>
        </ul>

        <h2>13. No warranty</h2>
        <p>
          The site is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without
          warranties of any kind. Prices, floors, rarity, statistics and other information shown
          may be delayed or wrong; the blockchain is the record.
        </p>

        <h2>14. Limitation of liability</h2>
        <p>
          As far as the law allows, ValueMint is not liable for indirect or consequential losses,
          lost profits, or lost or stolen tokens or NFTs. Our total liability to you for any claim
          is limited to the marketplace fees you paid us in the twelve months before the claim.
          Nothing in these terms limits liability that cannot be limited by law.
        </p>

        <h2>15. Your responsibility to us</h2>
        <p>
          If a claim is made against ValueMint because of something you uploaded or because you
          broke these terms, you agree to cover the resulting costs.
        </p>

        <h2>16. Changes</h2>
        <p>
          We may update these terms. The date at the top changes when we do, and using the site
          after that means you accept the new version.
        </p>

        <h2>17. Contact</h2>
        <p>
          Questions about these terms go to{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>, or to{" "}
          <a href="https://x.com/valuemintNFT" target="_blank" rel="noreferrer noopener">
            @valuemintNFT on X
          </a>
          .
        </p>
      </div>
    </section>
  );
}
