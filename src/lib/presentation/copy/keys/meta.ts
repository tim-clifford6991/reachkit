// BUILD §2.5 · §3 — what a public route says about itself in its own <head>.
// Each document title, description and share line is a sentence the product
// speaks (ARCHITECTURE rule 8), so it is a key here and not a literal in a
// `metadata` export, which the string-literal sweep would not catch.
//
// **The site name is not a key of this partition.** `chrome.wordmark`
// already carries "ReachKit" for the public header, and `og:site_name` and
// the manifest's `name` are the same word on the same product.
import type { CopyPartition } from "../registry.ts";

export const META_COPY = Object.freeze({
  /* ── The two screens a stranger arrives at ────────────────────────── */
  "meta.landing.title": "Get Found and Mentioned by AI · ReachKit",
  /** Spent twice: the landing's `<meta name="description">` and the web
   *  manifest's `description`, which describe the same product to two
    *  readers. Read from one key rather than written twice. */
  "meta.landing.description": "Your first page is free, with no account. We write your pages and put them live, up to {weekPages} a week.",
  "meta.pricing.title": "Pricing · {price} a month · ReachKit",
  "meta.pricing.description": "Up to {weekPages} new pages a week, live on your own web address. Edit or stop any page, and cancel any time.",

  /* ── The three legal pages ────────────────────────────────────────────
     Their on-screen headings are `legal.*.title` and are approved as
     written ("Privacy", "Terms", "Imprint"). A document title is a
     different sentence: it is read out of context, in a tab strip and in a
     search result, where the heading alone says nothing about whose
     privacy notice it is. Its own key rather than composed from the
     heading and the wordmark — composing one would be this file writing
     copy. */
  "meta.privacy.title": "Privacy · ReachKit",
  "meta.privacy.description": "How ReachKit handles personal data: what we store for a free page, what your email is used for, who processes it, and how to ask for a report’s removal.",
  "meta.terms.title": "Terms · ReachKit",
  "meta.terms.description": "The terms for using ReachKit: the free page, the monthly subscription, cancellation, and what ReachKit publishes for you.",
  "meta.imprint.title": "Imprint · ReachKit",
  "meta.imprint.description": "Who operates ReachKit: the legal entity, its address, and how to reach it.",
  "meta.dpa.title": "Data processing agreement · ReachKit",
  "meta.dpa.description": "Visitor data on the pages ReachKit hosts for you: the clauses, safeguards and sub-processors.",

  /* ── The four addresses no crawler may index ──────────────────────────
     A `noindex` page still has a browser tab, and its link is still pasted
     into a chat window that unfurls it — the copied address is
     exactly that. So a title and a description are needed here for the
     same reason they are needed above. The robots directive is a separate
     promise, carried by `_seo/routes.ts` and, for the two token paths, by
     `next.config.ts`'s header half. */
  "meta.signin.title": "Sign in · ReachKit",
  "meta.signin.description": "Enter the email you paid with and ReachKit sends you a sign-in link. No password.",
  /** The report's two carry `{domain}`: the address is per-domain, and a
   *  shared report link that unfurled as the same sentence for every domain
   *  would be the one place the product tells its reader nothing. The slot
   *  is declared so that the owner's sentence has to spend it. */
  /** `/scans` — indexed, unlike the reports it lists (SPEC §2 Gallery lists every report). */
  "meta.scans.title": "Visibility Reports · ReachKit",
  "meta.scans.description": "See how easily buyers find each business, on Google and in AI answers. Compare their Visibility Scores.",
  // The two pages that say how the product works and who builds it.
  "meta.how.title": "How It Works · ReachKit",
  "meta.how.description": "We learn your business and see who buyers find. We write your pages and put them live every week.",
  "meta.about.title": "About · ReachKit",
  "meta.about.description": "Your buyers ask AI who to choose. We write the pages that answer them.",
  "meta.website.title": "We’ll Set Up Your Website · ReachKit",
  "meta.website.description": "No website? We build your homepage on your own web address and write new pages every week.",
  // The pages Google still ranks from earlier versions. An article's own title and description are its data; the two slots below carry them.
  "meta.compare.title": "ReachKit vs {count} SEO and AI Tools",
  "meta.compare.description": "Tools show you the work, we do it. See what each does well, and which to pick.",
  "meta.teardowns.title": "Homepage Reviews · ReachKit",
  "meta.teardowns.description": "How real products present themselves to buyers on Google and in AI answers, read from the outside, dated and revised.",
  "meta.tools.title": "Free SEO Tools · ReachKit",
  "meta.tools.description": "Free SEO tools with no account: preview how a page looks in Google and when shared, and check the tags search engines read on any page.",
  "meta.tools.meta.title": "Google Search Preview · ReachKit",
  "meta.tools.meta.description": "Free, no account: see how a page looks in a Google result and when shared on X, LinkedIn or Slack, and which title, description and share tags are missing.",
  "meta.tools.onpage.title": "Free On-Page SEO Check · ReachKit",
  "meta.tools.onpage.description": "Free, no account: check one page’s title, meta description, main heading, canonical, indexing, structured data, share tags, phone layout and image text.",
  "meta.tools.faq.title": "FAQ Generator for Your Website · ReachKit",
  "meta.tools.faq.description": "Get the questions your buyers ask, answered in your website’s own words. Free, with no account: see which ones your pages leave open.",
  "meta.tools.says.title": "What Does ChatGPT Say About My Business? · ReachKit",
  "meta.tools.says.description": "Enter your business and town, and read what ChatGPT answers when a buyer asks about you. Free, with no account and no email.",
  "meta.tools.listed.title": "Website Not Showing on Google? · ReachKit",
  "meta.tools.listed.description": "Enter your website and see if something stops Google from reading or listing it. Steps for WordPress, Wix, Squarespace and Shopify.",
  "meta.tools.readable.title": "Can ChatGPT Read My Website? · ReachKit",
  "meta.tools.readable.description": "See what a text reader finds: what you sell, where, prices, hours and contact. Free, no account: see if your rules let ChatGPT in.",
  "meta.article.title": "{title} · ReachKit",
  "meta.article.description": "{description}",
  "meta.report.title": "{domain} · Visibility Score · ReachKit",
  "meta.report.description": "How easily do buyers find {domain} on Google and in AI answers? See who they find instead.",
  "meta.veto.title": "Stop this page · ReachKit",
  "meta.veto.description": "A page ReachKit wrote for your site is waiting to publish. Stop it here in one step, or do nothing and it goes live as planned.",
  "meta.unsubscribe.title": "Unsubscribed · ReachKit",
  "meta.unsubscribe.description": "This link switches off one ReachKit mail. Sign-in and account mail still arrive.",
  "meta.pause.title": "Publishing paused · ReachKit",
  "meta.pause.description": "This link pauses every page ReachKit would publish for your site until you turn publishing on again.",
  "meta.optout.title": "Unsubscribed · ReachKit",
  "meta.optout.description": "This link stops every follow-up email from ReachKit to your address. The page you asked for stays yours.",
  // Next reads no `metadata` from a `not-found.tsx`, so the screen renders this one itself.
  "meta.notfound.title": "Page not found · ReachKit",

  /* The share pictures: what a screen reader says of each picture. */
  "meta.og.alt": "ReachKit: {headline}",
  "meta.report.og.alt": "ReachKit report for {domain}",

  /* ── The signed-in screens ─────────────────────────────────────
     Every `(account)` route had **no `<title>` at all** — axe's
     `document-title`, a serious finding on eight routes, because nothing
     under `src/app/(account)/` exported `metadata` and the root layout
     declared no default. These are the eight titles, in the shape the
     static public rows already use ("<Screen> — ReachKit").

     They carry a title and nothing else. A public row owes a search result two sentences, an Open
     Graph block and a canonical address; a signed-in screen is behind a session and is nobody's
     search result, so a description here would be a sentence written for a reader that does not
     exist. A person holding twenty tabs can tell which screen they are on.

     Each word is the one the product already says on the screen itself —
     `shell.nav.overview`, `overview.tile.short.pages`, `overview.tab.rivals`,
     `shell.nav.week`, `shell.nav.settings`. They
     are spelled out rather than composed from those keys because a `<title>`
     is a sentence in its own right and this partition's whole point is that
     the sentence a reader sees is the string written here (rule 8). The
     wordmark is still `chrome.wordmark`'s where it stands alone — the
     `(account)` layout's fallback reads that key, not a copy of it. */
  "meta.app.overview.title": "Overview · ReachKit",
  "meta.app.pages.title": "Pages · ReachKit",
  "meta.app.rivals.title": "Competitors · ReachKit",
  "meta.app.plan.title": "This week · ReachKit",
  "meta.app.draft.title": "Your page · ReachKit",
  // The page editor's tab says which page. The title is the draft's own —
  // model-written, and reaching a browser tab through a slot in a written
  // sentence, never as a sentence of ours. The key above stays the floor: a
  // draft with no title yet, and an id that resolves to nothing, read it.
  "meta.app.draft.title.page": "{title} · ReachKit",
  "meta.app.business.title": "Your Business · ReachKit",
  "meta.app.settings.title": "Settings · ReachKit",
  "meta.app.setup.title": "Setup · ReachKit",
  // The DNS step after setup is its own address, so it says which screen it is
  // rather than falling back to the account layout's floor.
  "meta.app.setup.connect.title": "Connect your website · ReachKit",

  /* Settings' two sibling tabs name themselves inside Settings, with the word the bar says: two
     screens may not announce the same thing (`tests/app/seo/account-title.test.ts`). */
  "meta.app.settings.pages.title": "Pages · Settings · ReachKit",
  "meta.app.settings.account.title": "Account · Settings · ReachKit",
  // The owner's walk with one test customer.
  "meta.app.walk.title": "Test customer · ReachKit",
  // The owner's free pages for contacts.
  "meta.app.free-pages.title": "Free pages to send · ReachKit",
  // The account's view of the checks it fixes.
  "meta.app.issues.title": "Site Fixes · ReachKit",
}) satisfies CopyPartition;
