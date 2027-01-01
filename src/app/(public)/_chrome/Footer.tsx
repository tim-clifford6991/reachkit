// BUILD §3, §4.2 — the public footer, a daisyUI footer.
// src/app/(public)/_chrome/Footer.tsx
//
// Board `PubLanding` v36: brand, then Product · Learn · Legal · Contact — two across on a phone,
// four from `sm`, and beside the brand from `lg` — then one wrapping line with the rights and, on a
// report and Privacy, the removal address as a mail link, so a site's owner can find the way out.
// **The column titles are not headings**. They were level-six headings, which land two or three
// levels under whatever `<h1>` the page above carries — `heading-order`, on all eight public routes
// — and they were never headings to begin with: each `<nav>` already carries the same sentence as
// its `aria-label`, so each was a second, lower-ranked copy of a name the landmark already had. A
// `<div>` keeps daisyUI's `footer-title` and every pixel it draws, and takes the duplicate out of
// the document outline.
import type React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { copy } from "@/lib/presentation/copy";
import { Brand } from "@/app/_brand/Brand";
import { priced } from "../_library/priced";
import { readOwnArticles } from "./own-articles";
import { OnPaths } from "./HeaderArm";

/** Every footer link is a 44px target in the board's muted ink (board PubLanding v36). */
const LINK = "link link-hover inline-flex min-h-11 items-center text-base-content/70 hover:text-primary";

const LEGAL: readonly { href: string; key: "legal.privacy.title" | "legal.terms.title" | "legal.imprint.title" }[] = [
  { href: "/privacy", key: "legal.privacy.title" },
  { href: "/terms", key: "legal.terms.title" },
  { href: "/imprint", key: "legal.imprint.title" },
];

const LEARN: readonly { href: string; key: "chrome.nav.scans" | "chrome.nav.compare" | "chrome.nav.tools" | "chrome.nav.teardowns" | "chrome.nav.statistics" }[] = [
  { href: "/scans", key: "chrome.nav.scans" },
  { href: "/compare", key: "chrome.nav.compare" },
  { href: "/tools", key: "chrome.nav.tools" },
  { href: "/teardowns", key: "chrome.nav.teardowns" },
  { href: "/ai-search-statistics", key: "chrome.nav.statistics" },
];

/** How many articles the footer names: full rows at two and at three across. */
const ARTICLES_SHOWN = 18;

/** The articles ReachKit publishes on its own content host, their index first,
 *  as plain links Google follows from every public page. Streamed, so no public page waits on the read. */
async function Articles(): Promise<React.JSX.Element | null> {
  const own = await readOwnArticles();
  if (own === null) return null;
  return (
    <nav aria-label={copy("chrome.nav.articles")} className="col-span-full w-full sm:grid-cols-2 lg:grid-cols-3">
      <a href={own.index} className={`${LINK} col-span-full font-semibold`}>
        {copy("chrome.nav.articles")}
      </a>
      {own.articles.slice(0, ARTICLES_SHOWN).map((article) => (
        <a key={article.url} href={article.url} className={`${LINK} min-w-0 wrap-anywhere`}>
          {priced(article.title)}
        </a>
      ))}
    </nav>
  );
}

/** The way out of a subscription. It is the billing screen's own cancel: signed out, the app asks for sign-in first. */
export const CANCEL_HREF = "/app/settings/account";

/** Where the removal line is drawn: a report, which a site's owner may want taken down, and Privacy. */
const REMOVAL_AT = ["/scan/", "/privacy"] as const;

/** Not a character any sentence holds, so the split is the slot's own boundary. */
const SENTINEL = "\u0000";

export function Footer(): React.JSX.Element {
  const address = copy("removal.address");
  const [before = "", after = ""] = copy("chrome.footer.opt-out", { address: SENTINEL }).split(SENTINEL);
  return (
    <footer className="border-t border-base-300 bg-base-100" data-testid="public-footer">
      <div className="footer mx-auto max-w-6xl grid-cols-2 px-4 pt-10 pb-8 text-sm sm:grid-cols-4 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
        <aside className="col-span-2 sm:col-span-4 lg:col-span-1">
          <Brand href="/" name={copy("chrome.wordmark")} />
        </aside>

        <nav aria-label={copy("chrome.footer.product")}>
          <div className="footer-title opacity-70">{copy("chrome.footer.product")}</div>
          {/* The board's Product column opens with the free scan itself — the one thing on this site
              a stranger came for, and the only column entry that was missing. Its word is the header
              CTA's own key, not a second spelling of it. */}
          <Link href="/" className={LINK}>
            {copy("flow.site.button")}
          </Link>
          <Link href="/how-it-works" className={LINK}>
            {copy("chrome.nav.works")}
          </Link>
          <Link href="/website-setup" className={LINK}>
            {copy("website.eyebrow")}
          </Link>
          <Link href="/pricing" className={LINK}>
            {copy("chrome.nav.pricing")}
          </Link>
          <Link href="/about" className={LINK}>
            {copy("chrome.nav.about")}
          </Link>
          <Link href="/signin" className={LINK}>
            {copy("chrome.nav.signin")}
          </Link>
        </nav>

        {/* The pages earlier versions published and Google still ranks, linked from every public
            page so they are crawled. */}
        <nav aria-label={copy("chrome.footer.learn")}>
          <div className="footer-title opacity-70">{copy("chrome.footer.learn")}</div>
          {LEARN.map((link) => (
            <Link key={link.href} href={link.href} className={LINK}>
              {copy(link.key)}
            </Link>
          ))}
        </nav>

        <nav aria-label={copy("chrome.footer.legal")}>
          <div className="footer-title opacity-70">{copy("chrome.footer.legal")}</div>
          {LEGAL.map((link) => (
            <Link key={link.href} href={link.href} className={LINK}>
              {copy(link.key)}
            </Link>
          ))}
          <Link href={CANCEL_HREF} prefetch={true} className={LINK}>
            {copy("chrome.footer.cancel")}
          </Link>
        </nav>

        <nav aria-label={copy("chrome.footer.contact")}>
          <div className="footer-title opacity-70">{copy("chrome.footer.contact")}</div>
          <a href={`mailto:${copy("chrome.footer.contact.address")}`} className={LINK}>
            {copy("chrome.footer.contact.address")}
          </a>
        </nav>

        <Suspense fallback={null}>
          <Articles />
        </Suspense>
      </div>
      <p className="border-base-300 text-base-content/70 mx-auto flex max-w-6xl flex-wrap items-center border-t px-4 py-3 text-sm">
        <span className="whitespace-pre-wrap">{copy("chrome.footer.rights")}</span>
        <OnPaths at={REMOVAL_AT}>
          <span className="whitespace-pre-wrap">{` · ${before}`}</span>
          <a href={`mailto:${address}`} className={LINK}>
            {address}
          </a>
          <span>{after}</span>
        </OnPaths>
      </p>
    </footer>
  );
}
